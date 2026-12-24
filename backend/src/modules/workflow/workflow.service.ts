import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  ApprovalStatus,
  ApprovalType,
  BatchStatus,
  MovementType,
  PurchaseOrderStatus,
  RoleCode,
  WastageStatus,
  WithdrawalStatus,
} from '@prisma/client';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import { enqueueOutboxEvent } from '../../messaging/outbox.helper';
import { evaluateSegregationOfDuties } from './sod.policy';
import { ApprovalDecisionDto } from './workflow.dto';

@Injectable()
export class WorkflowService {
  private readonly logger = new Logger(WorkflowService.name);

  constructor(private readonly prisma: PrismaService) {}

  async listApprovals(user: AuthUser, branchId?: string, status?: ApprovalStatus) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.approvalRequest.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        requestedBy: { select: { id: true, fullName: true, role: true } },
        decidedBy: { select: { id: true, fullName: true, role: true } },
        history: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async approve(id: string, dto: ApprovalDecisionDto, user: AuthUser, traceId?: string) {
    return this.decide(id, ApprovalStatus.APROBADA, dto, user, traceId);
  }

  async reject(id: string, dto: ApprovalDecisionDto, user: AuthUser, traceId?: string) {
    return this.decide(id, ApprovalStatus.RECHAZADA, dto, user, traceId);
  }

  private async decide(
    id: string,
    decision: 'APROBADA' | 'RECHAZADA',
    dto: ApprovalDecisionDto,
    user: AuthUser,
    traceId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const req = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
      assertBranchAccess(user, req.branchId);

      if (req.status !== ApprovalStatus.PENDIENTE && req.status !== ApprovalStatus.ESCALADA) {
        throw new ConflictException({
          code: 'APPROVAL_ALREADY_DECIDED',
          message: `La solicitud ya fue resuelta con estado ${req.status}.`,
        });
      }

      const sod = evaluateSegregationOfDuties({
        approvalType: req.type,
        requestedById: req.requestedById,
        actorId: user.id,
        actorRole: user.role,
      });

      if (!sod.allowed) {
        throw new ForbiddenException({ code: sod.code, message: sod.message });
      }

      const updated = await tx.approvalRequest.update({
        where: { id },
        data: {
          status: decision,
          decidedById: user.id,
          decisionNotes: dto.notes,
          decidedAt: new Date(),
        },
      });

      await tx.approvalHistory.create({
        data: {
          approvalRequestId: id,
          action: decision,
          actorId: user.id,
          notes: dto.notes,
        },
      });

      // Aplicar efectos de dominio según tipo de solicitud
      if (req.type === ApprovalType.WASTAGE_APPROVAL) {
        const wastage = await tx.wastageRecord.findUnique({ where: { id: req.resourceId } });
        if (wastage) {
          if (decision === ApprovalStatus.APROBADA) {
            const batch = await tx.inventoryBatch.findUniqueOrThrow({
              where: { id: wastage.batchId },
            });
            const newBalance = Math.max(0, batch.quantityAvailable - wastage.quantity);
            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: {
                quantityAvailable: newBalance,
                status: newBalance === 0 ? BatchStatus.AGOTADO : batch.status,
              },
            });
            await tx.inventoryMovement.create({
              data: {
                branchId: wastage.branchId,
                cabinetId: wastage.cabinetId,
                batchId: wastage.batchId,
                productId: wastage.productId,
                type: MovementType.MERMA,
                quantityDelta: -wastage.quantity,
                balanceAfter: newBalance,
                unitCostUsd: wastage.unitCostUsd,
                referenceType: 'WastageRecord',
                referenceId: wastage.id,
                actorId: user.id,
                notes: `Merma aprobada por ${user.fullName}`,
              },
            });
            await tx.wastageRecord.update({
              where: { id: wastage.id },
              data: { status: WastageStatus.APROBADA, approvedById: user.id },
            });
          } else {
            await tx.wastageRecord.update({
              where: { id: wastage.id },
              data: { status: WastageStatus.RECHAZADA, approvedById: user.id },
            });
          }
        }
      } else if (req.type === ApprovalType.PURCHASE_ORDER_APPROVAL) {
        await tx.purchaseOrder.update({
          where: { id: req.resourceId },
          data: {
            status:
              decision === ApprovalStatus.APROBADA
                ? PurchaseOrderStatus.APROBADA
                : PurchaseOrderStatus.CANCELADA,
            approvedById: user.id,
          },
        });
      } else if (
        req.type === ApprovalType.WITHDRAWAL_NO_ENCOUNTER &&
        decision === ApprovalStatus.RECHAZADA
      ) {
        const w = await tx.withdrawal.findUnique({
          where: { id: req.resourceId },
          include: { items: true },
        });
        if (w && w.status === WithdrawalStatus.PENDIENTE_EXPEDIENTE) {
          for (const item of w.items) {
            const b = await tx.inventoryBatch.update({
              where: { id: item.batchId },
              data: {
                quantityAvailable: { increment: item.quantityRequested },
                status: BatchStatus.DISPONIBLE,
              },
            });
            await tx.inventoryMovement.create({
              data: {
                branchId: w.branchId,
                cabinetId: w.cabinetId,
                batchId: item.batchId,
                productId: item.productId,
                type: MovementType.DEVOLUCION,
                quantityDelta: item.quantityRequested,
                balanceAfter: b.quantityAvailable,
                unitCostUsd: item.unitCostUsd,
                referenceType: 'ApprovalRejectedReturn',
                referenceId: w.id,
                actorId: user.id,
                notes: 'Devolución por rechazo de aprobación R1',
              },
            });
          }
          await tx.withdrawal.update({
            where: { id: w.id },
            data: { status: WithdrawalStatus.RECHAZADO },
          });
        }
      }

      await enqueueOutboxEvent(tx, {
        aggregateType: 'ApprovalRequest',
        aggregateId: updated.id,
        eventType: 'ApprovalDecided',
        routingKey: 'workflow.approval.decided',
        traceId,
        payload: {
          approvalRequestId: updated.id,
          type: updated.type,
          resourceId: updated.resourceId,
          decision,
          decidedById: user.id,
          branchId: updated.branchId,
        },
      });

      return updated;
    });
  }

  /**
   * Escala aprobaciones vencidas (> 15 min) hacia GERENCIA y emite ApprovalEscalationDue (n8n F2).
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async escalateOverdueApprovals(): Promise<{ escalatedCount: number }> {
    if (process.env.NODE_ENV === 'test') {
      return { escalatedCount: 0 };
    }
    return this.runEscalationSweep();
  }

  async runEscalationSweep(): Promise<{ escalatedCount: number }> {
    const now = new Date();
    const overdue = await this.prisma.approvalRequest.findMany({
      where: {
        status: ApprovalStatus.PENDIENTE,
        escalateAt: { lte: now },
      },
      take: 50,
    });

    if (overdue.length === 0) return { escalatedCount: 0 };

    let count = 0;
    for (const req of overdue) {
      await this.prisma.$transaction(async (tx) => {
        await tx.approvalRequest.update({
          where: { id: req.id },
          data: {
            status: ApprovalStatus.ESCALADA,
            assignedRole: RoleCode.GERENCIA,
            escalatedAt: now,
          },
        });
        await tx.approvalHistory.create({
          data: {
            approvalRequestId: req.id,
            action: 'ESCALATED_SLA',
            notes: 'Escalada automáticamente a GERENCIA por superar SLA de aprobación (F2)',
          },
        });
        await enqueueOutboxEvent(tx, {
          aggregateType: 'ApprovalRequest',
          aggregateId: req.id,
          eventType: 'ApprovalEscalationDue',
          routingKey: 'workflow.approval.escalation_due',
          payload: {
            approvalRequestId: req.id,
            type: req.type,
            branchId: req.branchId,
            resourceType: req.resourceType,
            resourceId: req.resourceId,
            escalatedAt: now.toISOString(),
          },
        });
      });
      count += 1;
    }

    if (count > 0) {
      this.logger.warn(`Escalated ${count} overdue approval request(s) to GERENCIA`);
    }
    return { escalatedCount: count };
  }
}
