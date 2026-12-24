import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  ApprovalType,
  BatchStatus,
  MovementType,
  RoleCode,
  WastageStatus,
} from '@prisma/client';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import { enqueueOutboxEvent } from '../../messaging/outbox.helper';
import { IdentityService } from '../identity/identity.service';
import { CreateBatchDto, CreateProductDto, CreateWastageDto } from './erp.dto';
import {
  buildFefoAllocationPlan,
  calculateWastageTotalUsd,
  isExpiringWithinWindow,
} from './fefo.engine';

@Injectable()
export class ErpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identityService: IdentityService,
  ) {}

  async listProducts() {
    return this.prisma.product.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async createProduct(dto: CreateProductDto) {
    return this.prisma.product.create({
      data: {
        sku: dto.sku,
        name: dto.name,
        category: dto.category,
        unitOfMeasure: dto.unitOfMeasure,
        isControlled: dto.isControlled ?? true,
        requiresColdChain: dto.requiresColdChain ?? false,
        tempMinC: dto.tempMinC,
        tempMaxC: dto.tempMaxC,
        unitCostUsd: dto.unitCostUsd,
        unitPriceUsd: dto.unitPriceUsd,
        minStockThreshold: dto.minStockThreshold ?? 10,
        reorderQuantity: dto.reorderQuantity ?? 30,
      },
    });
  }

  async listBatches(user: AuthUser, branchId?: string, status?: BatchStatus) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    const warningDays = await this.identityService.getNumberSetting('EXPIRY_WARNING_DAYS', 30);
    const now = new Date();

    const rows = await this.prisma.inventoryBatch.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        product: { select: { id: true, sku: true, name: true, requiresColdChain: true } },
        branch: { select: { id: true, code: true, name: true } },
        cabinet: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) => ({
      ...row,
      expiringSoon: isExpiringWithinWindow(row.expiresAt, warningDays, now),
      warningWindowDays: warningDays,
    }));
  }

  async createBatch(dto: CreateBatchDto, user: AuthUser) {
    assertBranchAccess(user, dto.branchId);
    const expiresAt = new Date(dto.expiresAt);
    if (expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: 'BATCH_ALREADY_EXPIRED',
        message: 'No se puede ingresar un lote cuya fecha de vencimiento ya expiró.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.inventoryBatch.create({
        data: {
          branchId: dto.branchId,
          cabinetId: dto.cabinetId,
          productId: dto.productId,
          batchNumber: dto.batchNumber,
          expiresAt,
          quantityInitial: dto.quantityInitial,
          quantityAvailable: dto.quantityInitial,
          unitCostUsd: dto.unitCostUsd,
          status: BatchStatus.DISPONIBLE,
        },
      });

      await tx.inventoryMovement.create({
        data: {
          branchId: dto.branchId,
          cabinetId: dto.cabinetId,
          batchId: batch.id,
          productId: dto.productId,
          type: MovementType.ENTRADA,
          quantityDelta: dto.quantityInitial,
          balanceAfter: dto.quantityInitial,
          unitCostUsd: dto.unitCostUsd,
          referenceType: 'MANUAL_BATCH_ENTRY',
          referenceId: batch.id,
          actorId: user.id,
          notes: `Alta de lote ${dto.batchNumber}`,
        },
      });

      return batch;
    });
  }

  async suggestFefo(user: AuthUser, productId: string, branchId: string, qty: number) {
    assertBranchAccess(user, branchId);
    const batches = await this.prisma.inventoryBatch.findMany({
      where: {
        productId,
        branchId,
        status: BatchStatus.DISPONIBLE,
        quantityAvailable: { gt: 0 },
      },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    });

    return buildFefoAllocationPlan(batches, qty, new Date());
  }

  async listMovements(user: AuthUser, branchId?: string, batchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.inventoryMovement.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(batchId ? { batchId } : {}),
      },
      include: {
        product: { select: { sku: true, name: true } },
        batch: { select: { batchNumber: true } },
        actor: { select: { id: true, fullName: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async listWastage(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.wastageRecord.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        product: { select: { sku: true, name: true } },
        batch: { select: { batchNumber: true, expiresAt: true } },
        requestedBy: { select: { id: true, fullName: true } },
        approvedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Registra solicitud de merma con aprobación obligatoria por GERENCIA (SoD).
   * Farmacia solicita; Gerencia aprueba (y nunca la misma persona).
   */
  async createWastageRequest(dto: CreateWastageDto, user: AuthUser, traceId?: string) {
    const escalationMin = await this.identityService.getNumberSetting(
      'APPROVAL_ESCALATION_MINUTES',
      15,
    );

    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: dto.batchId } });
      assertBranchAccess(user, batch.branchId);

      if (dto.quantity > batch.quantityAvailable) {
        throw new ConflictException({
          code: 'INSUFFICIENT_STOCK_FOR_WASTAGE',
          message: 'La cantidad de merma excede el stock disponible del lote.',
        });
      }

      const unitCost = Number(batch.unitCostUsd);
      const totalCostUsd = calculateWastageTotalUsd(dto.quantity, unitCost);
      const escalateAt = new Date(Date.now() + escalationMin * 60 * 1000);

      const approval = await tx.approvalRequest.create({
        data: {
          branchId: batch.branchId,
          type: ApprovalType.WASTAGE_APPROVAL,
          resourceType: 'WastageRecord',
          resourceId: 'PENDING',
          requestedById: user.id,
          assignedRole: RoleCode.GERENCIA,
          reason: `Solicitud de merma (${dto.cause}) de ${dto.quantity} u. del lote ${batch.batchNumber}`,
          amountUsd: totalCostUsd,
          escalateAt,
        },
      });

      const wastage = await tx.wastageRecord.create({
        data: {
          branchId: batch.branchId,
          cabinetId: batch.cabinetId,
          batchId: batch.id,
          productId: batch.productId,
          quantity: dto.quantity,
          unitCostUsd: unitCost,
          totalCostUsd,
          cause: dto.cause,
          status: WastageStatus.PENDIENTE_APROBACION,
          requestedById: user.id,
          approvalRequestId: approval.id,
          notes: dto.notes,
        },
      });

      await tx.approvalRequest.update({
        where: { id: approval.id },
        data: { resourceId: wastage.id },
      });

      await tx.approvalHistory.create({
        data: {
          approvalRequestId: approval.id,
          action: 'CREATED',
          actorId: user.id,
          notes: dto.notes || `Merma solicitada por ${totalCostUsd} USD`,
        },
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'WastageRecord',
        aggregateId: wastage.id,
        eventType: 'WastageApprovalRequested',
        routingKey: 'erp.wastage.approval_requested',
        traceId,
        payload: {
          wastageId: wastage.id,
          approvalRequestId: approval.id,
          branchId: batch.branchId,
          batchNumber: batch.batchNumber,
          cause: dto.cause,
          totalCostUsd,
        },
      });

      return { wastage, approvalRequestId: approval.id };
    });
  }
}
