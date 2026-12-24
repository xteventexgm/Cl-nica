import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApprovalType,
  BatchStatus,
  EncounterStatus,
  MovementType,
  Prisma,
  ReplenishmentStatus,
  ReplenishmentTrigger,
  RoleCode,
  WithdrawalOrigin,
  WithdrawalStatus,
} from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { RedisService } from '../../common/redis.service';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import { enqueueOutboxEvent } from '../../messaging/outbox.helper';
import {
  evaluateRuleR2BatchEligibility,
  isChoiceFefoCompliant,
} from '../erp/fefo.engine';
import { IdentityService } from '../identity/identity.service';
import { assertWithdrawalTransition } from './withdrawal-state.machine';
import {
  CloseWithdrawalDto,
  CreateWithdrawalDto,
  LinkEncounterDto,
  RejectWithdrawalDto,
} from './withdrawals.dto';

interface LockedBatchRow {
  id: string;
  branch_id: string;
  cabinet_id: string;
  product_id: string;
  batch_number: string;
  expires_at: Date;
  quantity_available: number;
  unit_cost_usd: string;
  status: BatchStatus;
}

@Injectable()
export class WithdrawalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly identityService: IdentityService,
  ) {}

  async list(user: AuthUser, branchId?: string, status?: WithdrawalStatus) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.withdrawal.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        cabinet: { select: { id: true, code: true, name: true } },
        encounter: {
          select: {
            id: true,
            code: true,
            status: true,
            patient: { select: { id: true, fullName: true } },
          },
        },
        requestedBy: { select: { id: true, fullName: true, role: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true } },
            batch: { select: { id: true, batchNumber: true, expiresAt: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async getById(id: string, user: AuthUser) {
    const w = await this.prisma.withdrawal.findUniqueOrThrow({
      where: { id },
      include: {
        branch: true,
        cabinet: true,
        encounter: { include: { patient: true } },
        requestedBy: { select: { id: true, fullName: true, role: true } },
        specialist: { select: { id: true, fullName: true, role: true } },
        items: { include: { product: true, batch: true } },
        invoices: true,
        compensations: true,
      },
    });
    assertBranchAccess(user, w.branchId);
    return w;
  }

  /**
   * Crea un retiro controlado con:
   * - Idempotencia estricta por cabecera Idempotency-Key (Caso complejidad §9.2)
   * - Bloqueo pesimista SELECT ... FOR UPDATE (Caso complejidad §9.1: 50 vs 10 sin stock negativo)
   * - Regla R2 (bloqueo de lotes vencidos o en cuarentena con evento BatchBlockedExpired)
   * - Regla R1 (retiro sin expediente activo crea aprobación y evento WithdrawalWithoutEncounter)
   */
  async create(
    dto: CreateWithdrawalDto,
    idempotencyKey: string | undefined,
    user: AuthUser,
    traceId?: string,
  ) {
    assertBranchAccess(user, dto.branchId);

    if (!idempotencyKey || idempotencyKey.trim().length < 6) {
      throw new BadRequestException({
        code: 'MISSING_IDEMPOTENCY_KEY',
        message: 'La cabecera Idempotency-Key (mínimo 6 caracteres) es obligatoria para crear retiros.',
      });
    }

    const endpoint = 'POST /api/v1/withdrawals';
    const requestHash = createHash('sha256').update(JSON.stringify(dto)).digest('hex');

    // 1. Verificar idempotencia persistida en PostgreSQL
    const existingKey = await this.prisma.idempotencyKey.findUnique({
      where: {
        key_endpoint_actorId: {
          key: idempotencyKey,
          endpoint,
          actorId: user.id,
        },
      },
    });

    if (existingKey) {
      if (existingKey.requestHash !== requestHash) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
          message: 'La misma Idempotency-Key fue usada previamente con un payload distinto.',
        });
      }
      return {
        ...(existingKey.responseBody as Record<string, unknown>),
        idempotentReplay: true,
      };
    }

    // 2. Candado Redis corto para evitar carrera en dos reintentos simultáneos con la misma clave
    const lockKey = `idem:withdrawals:${user.id}:${idempotencyKey}`;
    const lockAcquired = await this.redis.setNx(lockKey, requestHash, 15);
    if (!lockAcquired) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message: 'Ya existe una solicitud en curso con la misma Idempotency-Key.',
      });
    }

    const escalationMin = await this.identityService.getNumberSetting(
      'APPROVAL_ESCALATION_MINUTES',
      15,
    );

    let r2BlockedInfo: {
      batchId: string;
      batchNumber: string;
      branchId: string;
      reason: string;
    } | null = null;

    try {
      // Ordenar items por batchId para prevenir deadlocks cuando varios retiros compiten por múltiples lotes
      const sortedItems = [...dto.items].sort((a, b) => a.batchId.localeCompare(b.batchId));

      const result = await this.prisma.$transaction(
        async (tx) => {
          // Validar gabinete y expediente (si se envía)
          const cabinet = await tx.cabinet.findUniqueOrThrow({ where: { id: dto.cabinetId } });
          if (cabinet.branchId !== dto.branchId) {
            throw new BadRequestException({
              code: 'CABINET_BRANCH_MISMATCH',
              message: 'El gabinete no pertenece a la sede indicada.',
            });
          }
          if (cabinet.isLocked) {
            throw new ConflictException({
              code: 'CABINET_LOCKED',
              message: 'El gabinete se encuentra bloqueado remotamente.',
            });
          }

          let specialistId = dto.specialistId ?? null;
          let initialStatus: WithdrawalStatus = WithdrawalStatus.PENDIENTE_EXPEDIENTE;

          if (dto.encounterId) {
            const encounter = await tx.encounter.findUnique({ where: { id: dto.encounterId } });
            if (!encounter || encounter.branchId !== dto.branchId) {
              throw new BadRequestException({
                code: 'ENCOUNTER_NOT_FOUND_IN_BRANCH',
                message: 'Expediente no encontrado en la sede autorizada.',
              });
            }
            if (encounter.status !== EncounterStatus.ACTIVO) {
              throw new UnprocessableEntityException({
                code: 'ENCOUNTER_NOT_ACTIVE',
                message: 'Un retiro solo puede vincularse a un expediente en estado ACTIVO.',
              });
            }
            initialStatus = WithdrawalStatus.VINCULADO;
            specialistId = specialistId ?? encounter.attendingDoctorId;
          }

          const preparedItems: Array<{
            batchId: string;
            productId: string;
            quantityRequested: number;
            unitCostUsd: number;
            unitPriceUsd: number;
            suggestedBatchId: string | null;
            fefoCompliant: boolean;
            newBalance: number;
          }> = [];

          const now = new Date();
          const affectedProductIds = new Set<string>();

          for (const item of sortedItems) {
            // Bloqueo pesimista a nivel de fila en PostgreSQL 18
            const lockedRows = await tx.$queryRaw<LockedBatchRow[]>`
              SELECT id, branch_id, cabinet_id, product_id, batch_number, expires_at,
                     quantity_available, unit_cost_usd, status
              FROM inventory_batches
              WHERE id = ${item.batchId}
              FOR UPDATE
            `;

            const batch = lockedRows[0];
            if (!batch || batch.branch_id !== dto.branchId) {
              throw new BadRequestException({
                code: 'BATCH_NOT_FOUND',
                message: `Lote ${item.batchId} no encontrado en la sede indicada.`,
              });
            }

            // Regla R2: bloquear lotes vencidos o en cuarentena; agotados retornan 409 INSUFFICIENT_STOCK
            const r2 = evaluateRuleR2BatchEligibility(
              { status: batch.status, expiresAt: new Date(batch.expires_at) },
              now,
            );
            if (!r2.eligible) {
              if (r2.reason === 'BATCH_DEPLETED') {
                throw new ConflictException({
                  code: 'INSUFFICIENT_STOCK',
                  message: `Stock insuficiente en lote ${batch.batch_number} (lote agotado).`,
                });
              }
              r2BlockedInfo = {
                batchId: batch.id,
                batchNumber: batch.batch_number,
                branchId: batch.branch_id,
                reason: r2.reason!,
              };
              throw new UnprocessableEntityException({
                code: r2.reason,
                message: `Regla R2: el lote ${batch.batch_number} no puede dispensarse (${r2.reason}).`,
              });
            }

            if (batch.quantity_available < item.quantity) {
              throw new ConflictException({
                code: 'INSUFFICIENT_STOCK',
                message: `Stock insuficiente en lote ${batch.batch_number} (disponible: ${batch.quantity_available}, solicitado: ${item.quantity}).`,
              });
            }

            // Evaluar cumplimiento FEFO contra lotes disponibles del producto en la sede
            const siblingBatches = await tx.inventoryBatch.findMany({
              where: {
                productId: batch.product_id,
                branchId: dto.branchId,
                status: BatchStatus.DISPONIBLE,
                quantityAvailable: { gt: 0 },
              },
              select: {
                id: true,
                batchNumber: true,
                expiresAt: true,
                quantityAvailable: true,
                status: true,
              },
            });

            const fefoCheck = isChoiceFefoCompliant(batch.id, siblingBatches, now);
            const product = await tx.product.findUniqueOrThrow({
              where: { id: batch.product_id },
            });

            const newBalance = batch.quantity_available - item.quantity;
            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: {
                quantityAvailable: newBalance,
                status: newBalance === 0 ? BatchStatus.AGOTADO : BatchStatus.DISPONIBLE,
              },
            });

            affectedProductIds.add(batch.product_id);
            preparedItems.push({
              batchId: batch.id,
              productId: batch.product_id,
              quantityRequested: item.quantity,
              unitCostUsd: Number(batch.unit_cost_usd),
              unitPriceUsd: Number(product.unitPriceUsd),
              suggestedBatchId: fefoCheck.suggestedBatchId,
              fefoCompliant: fefoCheck.compliant,
              newBalance,
            });
          }

          const allFefoCompliant = preparedItems.every((i) => i.fefoCompliant);
          const code = `RET-${Date.now()}-${randomUUID().slice(0, 6).toUpperCase()}`;

          const withdrawal = await tx.withdrawal.create({
            data: {
              code,
              branchId: dto.branchId,
              cabinetId: dto.cabinetId,
              encounterId: dto.encounterId,
              requestedById: user.id,
              specialistId,
              origin: dto.origin ?? WithdrawalOrigin.WEB,
              status: initialStatus,
              fefoCompliant: allFefoCompliant,
              idempotencyKey,
              notes: dto.notes,
              items: {
                create: preparedItems.map((i) => ({
                  batchId: i.batchId,
                  productId: i.productId,
                  quantityRequested: i.quantityRequested,
                  quantityUsed: i.quantityRequested,
                  quantityReturned: 0,
                  unitCostUsd: i.unitCostUsd,
                  unitPriceUsd: i.unitPriceUsd,
                  suggestedBatchId: i.suggestedBatchId,
                  fefoCompliant: i.fefoCompliant,
                })),
              },
            },
            include: { items: true },
          });

          // Movimientos de inventario inmutables
          for (const item of preparedItems) {
            await tx.inventoryMovement.create({
              data: {
                branchId: dto.branchId,
                cabinetId: dto.cabinetId,
                batchId: item.batchId,
                productId: item.productId,
                type: MovementType.RETIRO,
                quantityDelta: -item.quantityRequested,
                balanceAfter: item.newBalance,
                unitCostUsd: item.unitCostUsd,
                referenceType: 'Withdrawal',
                referenceId: withdrawal.id,
                actorId: user.id,
                notes: `Retiro ${code}`,
              },
            });
          }

          // Evaluar stock mínimo para disparar reposición SCM automática
          for (const productId of affectedProductIds) {
            await this.checkAndCreateReplenishmentAlert(tx, dto.branchId, productId, withdrawal.id);
          }

          let approvalRequestId: string | null = null;

          // Regla R1: Retiro sin expediente activo → crea aprobación + evento WithdrawalWithoutEncounter
          if (initialStatus === WithdrawalStatus.PENDIENTE_EXPEDIENTE) {
            const escalateAt = new Date(Date.now() + escalationMin * 60 * 1000);
            const approval = await tx.approvalRequest.create({
              data: {
                branchId: dto.branchId,
                type: ApprovalType.WITHDRAWAL_NO_ENCOUNTER,
                resourceType: 'Withdrawal',
                resourceId: withdrawal.id,
                requestedById: user.id,
                assignedRole: RoleCode.FARMACIA,
                reason: `Regla R1: Retiro ${code} registrado sin expediente clínico activo`,
                escalateAt,
              },
            });
            approvalRequestId = approval.id;

            await tx.approvalHistory.create({
              data: {
                approvalRequestId: approval.id,
                action: 'CREATED_R1',
                actorId: user.id,
                notes: 'Generado automáticamente por Regla R1',
              },
            });

            await enqueueOutboxEvent(tx, {
              aggregateType: 'Withdrawal',
              aggregateId: withdrawal.id,
              eventType: 'WithdrawalWithoutEncounter',
              routingKey: 'withdrawal.without_encounter',
              traceId,
              payload: {
                rule: 'R1',
                withdrawalId: withdrawal.id,
                withdrawalCode: withdrawal.code,
                approvalRequestId: approval.id,
                branchId: dto.branchId,
                cabinetId: dto.cabinetId,
                requestedById: user.id,
                origin: withdrawal.origin,
                escalateAt: escalateAt.toISOString(),
              },
            });
          } else {
            await enqueueOutboxEvent(tx, {
              aggregateType: 'Withdrawal',
              aggregateId: withdrawal.id,
              eventType: 'WithdrawalCreated',
              routingKey: 'withdrawal.created',
              traceId,
              payload: {
                withdrawalId: withdrawal.id,
                withdrawalCode: withdrawal.code,
                branchId: dto.branchId,
                encounterId: dto.encounterId,
                fefoCompliant: allFefoCompliant,
              },
            });
          }

          const responsePayload = {
            data: withdrawal,
            approvalRequestId,
            ruleTriggered: initialStatus === WithdrawalStatus.PENDIENTE_EXPEDIENTE ? 'R1' : null,
          };

          await tx.idempotencyKey.create({
            data: {
              key: idempotencyKey,
              endpoint,
              actorId: user.id,
              requestHash,
              statusCode: 201,
              responseBody: responsePayload as unknown as Prisma.InputJsonValue,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });

          return responsePayload;
        },
        { timeout: 10000 },
      );

      return result;
    } catch (err) {
      // Si se disparó Regla R2, registrar evento BatchBlockedExpired en Outbox fuera de la TX revertida
      if (r2BlockedInfo) {
        const info = r2BlockedInfo as {
          batchId: string;
          batchNumber: string;
          branchId: string;
          reason: string;
        };
        await this.prisma.outboxEvent
          .create({
            data: {
              aggregateType: 'InventoryBatch',
              aggregateId: info.batchId,
              eventType: 'BatchBlockedExpired',
              routingKey: 'erp.batch.blocked_expired',
              traceId,
              payload: {
                rule: 'R2',
                batchId: info.batchId,
                batchNumber: info.batchNumber,
                branchId: info.branchId,
                reason: info.reason,
                actorId: user.id,
              },
            },
          })
          .catch(() => undefined);
      }
      throw err;
    } finally {
      await this.redis.del(lockKey);
    }
  }

  async linkEncounter(id: string, dto: LinkEncounterDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const withdrawal = await tx.withdrawal.findUniqueOrThrow({ where: { id } });
      assertBranchAccess(user, withdrawal.branchId);

      try {
        assertWithdrawalTransition(withdrawal.status, WithdrawalStatus.VINCULADO);
      } catch (e) {
        throw new ConflictException({ code: 'INVALID_STATE_TRANSITION', message: (e as Error).message });
      }

      const encounter = await tx.encounter.findUniqueOrThrow({ where: { id: dto.encounterId } });
      if (encounter.branchId !== withdrawal.branchId || encounter.status !== EncounterStatus.ACTIVO) {
        throw new UnprocessableEntityException({
          code: 'ENCOUNTER_INVALID_FOR_LINK',
          message: 'El expediente debe pertenecer a la misma sede y encontrarse ACTIVO.',
        });
      }

      return tx.withdrawal.update({
        where: { id },
        data: {
          encounterId: encounter.id,
          specialistId: withdrawal.specialistId ?? encounter.attendingDoctorId,
          status: WithdrawalStatus.VINCULADO,
        },
        include: { items: true, encounter: true },
      });
    });
  }

  /**
   * Cierra el retiro registrando uso real; unidades no usadas se devuelven atómicamente al lote.
   */
  async close(id: string, dto: CloseWithdrawalDto, user: AuthUser, traceId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const withdrawal = await tx.withdrawal.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });
      assertBranchAccess(user, withdrawal.branchId);

      try {
        assertWithdrawalTransition(withdrawal.status, WithdrawalStatus.CERRADO);
      } catch (e) {
        throw new ConflictException({ code: 'INVALID_STATE_TRANSITION', message: (e as Error).message });
      }

      const usageMap = new Map((dto.usages || []).map((u) => [u.withdrawalItemId, u.quantityUsed]));

      for (const item of withdrawal.items) {
        const used = usageMap.has(item.id) ? usageMap.get(item.id)! : item.quantityRequested;
        if (used > item.quantityRequested) {
          throw new BadRequestException({
            code: 'USED_EXCEEDS_REQUESTED',
            message: 'La cantidad usada no puede superar la cantidad retirada.',
          });
        }
        const returned = item.quantityRequested - used;

        await tx.withdrawalItem.update({
          where: { id: item.id },
          data: { quantityUsed: used, quantityReturned: returned },
        });

        if (returned > 0) {
          const batch = await tx.inventoryBatch.update({
            where: { id: item.batchId },
            data: {
              quantityAvailable: { increment: returned },
              status: BatchStatus.DISPONIBLE,
            },
          });

          await tx.inventoryMovement.create({
            data: {
              branchId: withdrawal.branchId,
              cabinetId: withdrawal.cabinetId,
              batchId: item.batchId,
              productId: item.productId,
              type: MovementType.DEVOLUCION,
              quantityDelta: returned,
              balanceAfter: batch.quantityAvailable,
              unitCostUsd: item.unitCostUsd,
              referenceType: 'WithdrawalCloseReturn',
              referenceId: withdrawal.id,
              actorId: user.id,
              notes: `Devolución al cierre de retiro ${withdrawal.code}`,
            },
          });
        }
      }

      const updated = await tx.withdrawal.update({
        where: { id },
        data: {
          status: WithdrawalStatus.CERRADO,
          closedAt: new Date(),
          ...(dto.notes ? { notes: dto.notes } : {}),
        },
        include: { items: true },
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'Withdrawal',
        aggregateId: updated.id,
        eventType: 'WithdrawalClosed',
        routingKey: 'withdrawal.closed',
        traceId,
        payload: {
          withdrawalId: updated.id,
          withdrawalCode: updated.code,
          branchId: updated.branchId,
          encounterId: updated.encounterId,
        },
      });

      return updated;
    });
  }

  async reject(id: string, dto: RejectWithdrawalDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const withdrawal = await tx.withdrawal.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });
      assertBranchAccess(user, withdrawal.branchId);

      try {
        assertWithdrawalTransition(withdrawal.status, WithdrawalStatus.RECHAZADO);
      } catch (e) {
        throw new ConflictException({ code: 'INVALID_STATE_TRANSITION', message: (e as Error).message });
      }

      // Devolver inventario al lote
      for (const item of withdrawal.items) {
        const batch = await tx.inventoryBatch.update({
          where: { id: item.batchId },
          data: {
            quantityAvailable: { increment: item.quantityRequested },
            status: BatchStatus.DISPONIBLE,
          },
        });
        await tx.inventoryMovement.create({
          data: {
            branchId: withdrawal.branchId,
            cabinetId: withdrawal.cabinetId,
            batchId: item.batchId,
            productId: item.productId,
            type: MovementType.DEVOLUCION,
            quantityDelta: item.quantityRequested,
            balanceAfter: batch.quantityAvailable,
            unitCostUsd: item.unitCostUsd,
            referenceType: 'WithdrawalRejected',
            referenceId: withdrawal.id,
            actorId: user.id,
            notes: `Reverso por rechazo: ${dto.reason}`,
          },
        });
      }

      return tx.withdrawal.update({
        where: { id },
        data: {
          status: WithdrawalStatus.RECHAZADO,
          notes: `${withdrawal.notes ? withdrawal.notes + ' | ' : ''}Rechazado: ${dto.reason}`,
        },
      });
    });
  }

  private async checkAndCreateReplenishmentAlert(
    tx: Prisma.TransactionClient,
    branchId: string,
    productId: string,
    refId: string,
  ): Promise<void> {
    const product = await tx.product.findUnique({ where: { id: productId } });
    if (!product) return;

    const aggregate = await tx.inventoryBatch.aggregate({
      where: {
        branchId,
        productId,
        status: BatchStatus.DISPONIBLE,
        expiresAt: { gt: new Date() },
      },
      _sum: { quantityAvailable: true },
    });

    const currentAvailable = aggregate._sum.quantityAvailable ?? 0;
    if (currentAvailable < product.minStockThreshold) {
      const existing = await tx.replenishmentAlert.findFirst({
        where: {
          branchId,
          productId,
          status: ReplenishmentStatus.ABIERTA,
        },
      });
      if (!existing) {
        await tx.replenishmentAlert.create({
          data: {
            branchId,
            productId,
            triggerSource: ReplenishmentTrigger.STOCK_MINIMO,
            currentAvailable,
            minThreshold: product.minStockThreshold,
            suggestedQty: product.reorderQuantity,
            referenceEventId: refId,
          },
        });
      }
    }
  }
}
