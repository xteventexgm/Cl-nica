import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApprovalType,
  BatchStatus,
  MovementType,
  PurchaseOrderStatus,
  ReplenishmentStatus,
  RoleCode,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import { enqueueOutboxEvent } from '../../messaging/outbox.helper';
import { IdentityService } from '../identity/identity.service';
import {
  CreatePurchaseOrderDto,
  CreateSupplierDto,
  ReceivePurchaseOrderDto,
} from './scm.dto';

@Injectable()
export class ScmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identityService: IdentityService,
  ) {}

  async listSuppliers() {
    return this.prisma.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async createSupplier(dto: CreateSupplierDto) {
    return this.prisma.supplier.create({
      data: {
        code: dto.code,
        name: dto.name,
        taxId: dto.taxId,
        contactEmail: dto.contactEmail,
        contactPhone: dto.contactPhone,
        leadTimeDays: dto.leadTimeDays ?? 5,
      },
    });
  }

  async listPurchaseOrders(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.purchaseOrder.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        supplier: { select: { id: true, code: true, name: true } },
        items: { include: { product: { select: { id: true, sku: true, name: true } } } },
        receipts: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPurchaseOrder(dto: CreatePurchaseOrderDto, user: AuthUser) {
    assertBranchAccess(user, dto.branchId);

    const total = dto.items.reduce(
      (sum, i) => sum + i.quantityOrdered * i.unitCostUsd,
      0,
    );

    return this.prisma.$transaction(async (tx) => {
      const poNumber = `OC-${Date.now()}-${randomUUID().slice(0, 5).toUpperCase()}`;
      const po = await tx.purchaseOrder.create({
        data: {
          poNumber,
          branchId: dto.branchId,
          supplierId: dto.supplierId,
          status: PurchaseOrderStatus.BORRADOR,
          totalAmountUsd: Number(total.toFixed(2)),
          expectedDelivery: dto.expectedDelivery ? new Date(dto.expectedDelivery) : undefined,
          createdById: user.id,
          notes: dto.notes,
          items: {
            create: dto.items.map((i) => ({
              productId: i.productId,
              quantityOrdered: i.quantityOrdered,
              unitCostUsd: i.unitCostUsd,
              lineTotalUsd: Number((i.quantityOrdered * i.unitCostUsd).toFixed(2)),
            })),
          },
        },
        include: { items: true },
      });

      if (dto.replenishmentAlertId) {
        await tx.replenishmentAlert.update({
          where: { id: dto.replenishmentAlertId },
          data: {
            status: ReplenishmentStatus.ORDEN_GENERADA,
            purchaseOrderId: po.id,
          },
        });
      }

      return po;
    });
  }

  async submitPurchaseOrder(id: string, user: AuthUser, traceId?: string) {
    const escalationMin = await this.identityService.getNumberSetting(
      'APPROVAL_ESCALATION_MINUTES',
      15,
    );

    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id } });
      assertBranchAccess(user, po.branchId);
      if (po.status !== PurchaseOrderStatus.BORRADOR) {
        throw new ConflictException({
          code: 'PO_NOT_DRAFT',
          message: 'Solo se pueden enviar a aprobación órdenes en estado BORRADOR.',
        });
      }

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: PurchaseOrderStatus.PENDIENTE_APROBACION },
      });

      const approval = await tx.approvalRequest.create({
        data: {
          branchId: po.branchId,
          type: ApprovalType.PURCHASE_ORDER_APPROVAL,
          resourceType: 'PurchaseOrder',
          resourceId: po.id,
          requestedById: user.id,
          assignedRole: RoleCode.GERENCIA,
          reason: `Aprobación de Orden de Compra ${po.poNumber} por ${po.totalAmountUsd} USD`,
          amountUsd: po.totalAmountUsd,
          escalateAt: new Date(Date.now() + escalationMin * 60 * 1000),
        },
      });

      await tx.approvalHistory.create({
        data: {
          approvalRequestId: approval.id,
          action: 'SUBMITTED_PO',
          actorId: user.id,
          notes: `OC ${po.poNumber} enviada a gerencia`,
        },
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'PurchaseOrder',
        aggregateId: po.id,
        eventType: 'PurchaseOrderSubmitted',
        routingKey: 'scm.purchase_order.submitted',
        traceId,
        payload: {
          purchaseOrderId: po.id,
          poNumber: po.poNumber,
          approvalRequestId: approval.id,
          branchId: po.branchId,
          totalAmountUsd: Number(po.totalAmountUsd),
        },
      });

      return { purchaseOrder: updated, approvalRequestId: approval.id };
    });
  }

  /**
   * Recepción de orden de compra:
   * - Verifica fecha de caducidad futura y control térmico para productos refrigerados
   * - Crea lotes FEFO + movimientos ENTRADA atómicamente
   * - Cierra alertas de reposición abiertas para los productos recibidos
   */
  async receivePurchaseOrder(
    id: string,
    dto: ReceivePurchaseOrderDto,
    user: AuthUser,
    traceId?: string,
  ) {
    const tempMin = await this.identityService.getNumberSetting('TEMP_MIN_C', 2);
    const tempMax = await this.identityService.getNumberSetting('TEMP_MAX_C', 8);

    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: { items: { include: { product: true } } },
      });
      assertBranchAccess(user, po.branchId);

      if (
        po.status !== PurchaseOrderStatus.APROBADA &&
        po.status !== PurchaseOrderStatus.ENVIADA &&
        po.status !== PurchaseOrderStatus.RECIBIDA_PARCIAL
      ) {
        throw new ConflictException({
          code: 'PO_NOT_RECEIVABLE',
          message: `La orden ${po.poNumber} debe estar APROBADA o ENVIADA para recibirse (actual: ${po.status}).`,
        });
      }

      const itemById = new Map(po.items.map((i) => [i.id, i]));
      const hasColdChain = po.items.some((i) => i.product.requiresColdChain);
      let tempCompliant = true;
      if (hasColdChain && dto.arrivalTempC !== undefined) {
        tempCompliant = dto.arrivalTempC >= tempMin && dto.arrivalTempC <= tempMax;
      }

      const receiptNumber = `REC-${Date.now()}-${randomUUID().slice(0, 5).toUpperCase()}`;
      const receipt = await tx.goodsReceipt.create({
        data: {
          receiptNumber,
          branchId: po.branchId,
          purchaseOrderId: po.id,
          receivedById: user.id,
          arrivalTempC: dto.arrivalTempC,
          tempCompliant,
          notes: dto.notes,
        },
      });

      const createdBatches = [];

      for (const recItem of dto.items) {
        const poItem = itemById.get(recItem.purchaseOrderItemId);
        if (!poItem) {
          throw new BadRequestException({
            code: 'PO_ITEM_NOT_FOUND',
            message: `Ítem ${recItem.purchaseOrderItemId} no pertenece a la OC ${po.poNumber}.`,
          });
        }

        const expiresAt = new Date(recItem.expiresAt);
        if (expiresAt.getTime() <= Date.now()) {
          throw new UnprocessableEntityException({
            code: 'EXPIRED_BATCH_ON_RECEIPT',
            message: `No se permite recibir lote ${recItem.batchNumber} ya vencido.`,
          });
        }

        const batchStatus =
          poItem.product.requiresColdChain && !tempCompliant
            ? BatchStatus.CUARENTENA
            : BatchStatus.DISPONIBLE;

        const batch = await tx.inventoryBatch.create({
          data: {
            branchId: po.branchId,
            cabinetId: recItem.cabinetId,
            productId: poItem.productId,
            batchNumber: recItem.batchNumber,
            expiresAt,
            quantityInitial: recItem.quantityReceived,
            quantityAvailable: recItem.quantityReceived,
            unitCostUsd: poItem.unitCostUsd,
            status: batchStatus,
            quarantineReason:
              batchStatus === BatchStatus.CUARENTENA
                ? `Temperatura de recepción fuera de rango (${dto.arrivalTempC} °C)`
                : null,
          },
        });
        createdBatches.push(batch);

        await tx.goodsReceiptItem.create({
          data: {
            goodsReceiptId: receipt.id,
            purchaseOrderItemId: poItem.id,
            productId: poItem.productId,
            batchId: batch.id,
            batchNumber: recItem.batchNumber,
            expiresAt,
            quantityReceived: recItem.quantityReceived,
            unitCostUsd: poItem.unitCostUsd,
          },
        });

        await tx.inventoryMovement.create({
          data: {
            branchId: po.branchId,
            cabinetId: recItem.cabinetId,
            batchId: batch.id,
            productId: poItem.productId,
            type: MovementType.ENTRADA,
            quantityDelta: recItem.quantityReceived,
            balanceAfter: recItem.quantityReceived,
            unitCostUsd: poItem.unitCostUsd,
            referenceType: 'GoodsReceipt',
            referenceId: receipt.id,
            actorId: user.id,
            notes: `Recepción ${receiptNumber} de OC ${po.poNumber}`,
          },
        });

        await tx.purchaseOrderItem.update({
          where: { id: poItem.id },
          data: { quantityReceived: { increment: recItem.quantityReceived } },
        });

        // Resolver alertas de reposición abiertas si el lote ingresó disponible
        if (batchStatus === BatchStatus.DISPONIBLE) {
          await tx.replenishmentAlert.updateMany({
            where: {
              branchId: po.branchId,
              productId: poItem.productId,
              status: { in: [ReplenishmentStatus.ABIERTA, ReplenishmentStatus.ORDEN_GENERADA] },
            },
            data: { status: ReplenishmentStatus.RESUELTA, updatedAt: new Date() },
          });
        }
      }

      const refreshedItems = await tx.purchaseOrderItem.findMany({
        where: { purchaseOrderId: po.id },
      });
      const allReceived = refreshedItems.every((i) => i.quantityReceived >= i.quantityOrdered);

      const updatedPo = await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status: allReceived ? PurchaseOrderStatus.RECIBIDA : PurchaseOrderStatus.RECIBIDA_PARCIAL,
          ...(allReceived ? { deliveredAt: new Date() } : {}),
        },
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'GoodsReceipt',
        aggregateId: receipt.id,
        eventType: 'GoodsReceived',
        routingKey: 'scm.goods.received',
        traceId,
        payload: {
          receiptId: receipt.id,
          receiptNumber,
          purchaseOrderId: po.id,
          poNumber: po.poNumber,
          branchId: po.branchId,
          tempCompliant,
          batchesCreated: createdBatches.map((b) => b.id),
        },
      });

      return { receipt, purchaseOrder: updatedPo, batchesCreated: createdBatches };
    });
  }

  async listReplenishmentAlerts(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.replenishmentAlert.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, sku: true, name: true } },
        purchaseOrder: { select: { id: true, poNumber: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
