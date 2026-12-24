import { WithdrawalStatus } from '@prisma/client';

const ALLOWED_TRANSITIONS: Record<WithdrawalStatus, WithdrawalStatus[]> = {
  [WithdrawalStatus.PENDIENTE_EXPEDIENTE]: [
    WithdrawalStatus.VINCULADO,
    WithdrawalStatus.RECHAZADO,
  ],
  [WithdrawalStatus.VINCULADO]: [
    WithdrawalStatus.CERRADO,
    WithdrawalStatus.RECHAZADO,
  ],
  [WithdrawalStatus.CERRADO]: [
    WithdrawalStatus.FACTURADO,
    WithdrawalStatus.PENDIENTE_CONCILIACION,
  ],
  [WithdrawalStatus.PENDIENTE_CONCILIACION]: [
    WithdrawalStatus.FACTURADO,
    WithdrawalStatus.RECHAZADO,
  ],
  [WithdrawalStatus.FACTURADO]: [],
  [WithdrawalStatus.RECHAZADO]: [],
};

export function canTransitionWithdrawal(
  from: WithdrawalStatus,
  to: WithdrawalStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertWithdrawalTransition(
  from: WithdrawalStatus,
  to: WithdrawalStatus,
): void {
  if (!canTransitionWithdrawal(from, to)) {
    throw new Error(`Invalid withdrawal status transition: ${from} -> ${to}`);
  }
}
