import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvoiceStatus, WithdrawalStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import { enqueueOutboxEvent } from '../../messaging/outbox.helper';
import { BillWithdrawalDto } from './billing.dto';

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async listInvoices(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.invoice.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        items: true,
        withdrawal: { select: { id: true, code: true, status: true } },
        patient: { select: { id: true, fullName: true } },
      },
      orderBy: { issuedAt: 'desc' },
    });
  }

  async listCompensations(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.billingCompensation.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        withdrawal: { select: { id: true, code: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Emite factura simulada únicamente por las unidades usadas de un retiro CERRADO o PENDIENTE_CONCILIACION.
   * Si ocurre fallo en facturación, ejecuta compensación atómica revirtiendo estado a PENDIENTE_CONCILIACION
   * y publicando evento BillingFailed en Outbox (Caso complejidad §9.3).
   */
  async billWithdrawal(
    withdrawalId: string,
    dto: BillWithdrawalDto,
    user: AuthUser,
    traceId?: string,
  ) {
    const withdrawal = await this.prisma.withdrawal.findUniqueOrThrow({
      where: { id: withdrawalId },
      include: {
        items: { include: { product: true } },
        encounter: true,
      },
    });

    assertBranchAccess(user, withdrawal.branchId);

    if (
      withdrawal.status !== WithdrawalStatus.CERRADO &&
      withdrawal.status !== WithdrawalStatus.PENDIENTE_CONCILIACION
    ) {
      throw new ConflictException({
        code: 'WITHDRAWAL_NOT_BILLABLE',
        message: `Solo se pueden facturar retiros en estado CERRADO o PENDIENTE_CONCILIACION (estado actual: ${withdrawal.status}).`,
      });
    }

    const existingIssued = await this.prisma.invoice.findFirst({
      where: { withdrawalId, status: InvoiceStatus.EMITIDA },
    });
    if (existingIssued) {
      throw new ConflictException({
        code: 'WITHDRAWAL_ALREADY_INVOICED',
        message: `El retiro ya cuenta con factura emitida (${existingIssued.invoiceNumber}).`,
      });
    }

    const billableItems = withdrawal.items.filter((i) => i.quantityUsed > 0);
    const subtotal = billableItems.reduce(
      (sum, item) => sum + item.quantityUsed * Number(item.unitPriceUsd),
      0,
    );
    const taxRate = dto.taxRate ?? 0;
    const tax = Number((subtotal * taxRate).toFixed(2));
    const total = Number((subtotal + tax).toFixed(2));

    const allowSimulation = this.config.get<string>('NODE_ENV') !== 'production';
    if (dto.simulateFailure && allowSimulation) {
      const compensation = await this.executeCompensation(
        withdrawal.id,
        withdrawal.branchId,
        withdrawal.status,
        'Fallo simulado de pasarela/servicio de facturación (compensación automática ejecutada)',
        user.id,
        traceId,
      );
      throw new ServiceUnavailableException({
        code: 'BILLING_FAILED_COMPENSATED',
        message:
          'Falló la emisión de factura; se ejecutó compensación automática revirtiendo el retiro a PENDIENTE_CONCILIACION.',
        details: { compensationId: compensation.id, withdrawalId: withdrawal.id },
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const invoiceNumber = `FAC-${Date.now()}-${randomUUID().slice(0, 5).toUpperCase()}`;

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          branchId: withdrawal.branchId,
          withdrawalId: withdrawal.id,
          patientId: withdrawal.encounter?.patientId,
          encounterId: withdrawal.encounterId,
          issuedById: user.id,
          subtotalUsd: Number(subtotal.toFixed(2)),
          taxUsd: tax,
          totalUsd: total,
          status: InvoiceStatus.EMITIDA,
          items: {
            create: billableItems.map((i) => ({
              withdrawalItemId: i.id,
              productId: i.productId,
              batchId: i.batchId,
              description: `${i.product.name} (${i.quantityUsed} ${i.product.unitOfMeasure})`,
              quantity: i.quantityUsed,
              unitPriceUsd: Number(i.unitPriceUsd),
              lineTotalUsd: Number((i.quantityUsed * Number(i.unitPriceUsd)).toFixed(2)),
            })),
          },
        },
        include: { items: true },
      });

      await tx.withdrawal.update({
        where: { id: withdrawal.id },
        data: { status: WithdrawalStatus.FACTURADO },
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'Invoice',
        aggregateId: invoice.id,
        eventType: 'InvoiceIssued',
        routingKey: 'billing.invoice.issued',
        traceId,
        payload: {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          withdrawalId: withdrawal.id,
          branchId: withdrawal.branchId,
          totalUsd: total,
        },
      });

      return invoice;
    });
  }

  async executeCompensation(
    withdrawalId: string,
    branchId: string,
    previousStatus: WithdrawalStatus,
    reason: string,
    actorId: string | null,
    traceId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.withdrawal.update({
        where: { id: withdrawalId },
        data: { status: WithdrawalStatus.PENDIENTE_CONCILIACION },
      });

      const compensation = await tx.billingCompensation.create({
        data: {
          branchId,
          withdrawalId,
          reason,
          previousStatus,
          compensatedStatus: WithdrawalStatus.PENDIENTE_CONCILIACION,
          executedById: actorId,
          traceId,
        },
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'BillingCompensation',
        aggregateId: compensation.id,
        eventType: 'BillingFailed',
        routingKey: 'billing.failed',
        traceId,
        payload: {
          compensationId: compensation.id,
          withdrawalId,
          branchId,
          previousStatus,
          compensatedStatus: WithdrawalStatus.PENDIENTE_CONCILIACION,
          reason,
        },
      });

      return compensation;
    });
  }
}
