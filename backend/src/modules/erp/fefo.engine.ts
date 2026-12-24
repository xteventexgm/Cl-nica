import { BatchStatus } from '@prisma/client';

export interface FefoBatchCandidate {
  id: string;
  batchNumber: string;
  expiresAt: Date;
  quantityAvailable: number;
  status: BatchStatus;
}

export interface FefoAllocation {
  batchId: string;
  batchNumber: string;
  expiresAt: Date;
  quantityToTake: number;
}

export interface FefoPlanResult {
  allocations: FefoAllocation[];
  totalAllocated: number;
  shortfall: number;
  recommendedPrimaryBatchId: string | null;
}

/**
 * Motor FEFO puro (First Expired, First Out) — Regla R2 incluida.
 * Filtra estrictamente lotes vencidos, agotados o en cuarentena y ordena por vencimiento ascendente.
 */
export function buildFefoAllocationPlan(
  batches: FefoBatchCandidate[],
  requestedQty: number,
  now: Date = new Date(),
): FefoPlanResult {
  if (requestedQty <= 0) {
    return { allocations: [], totalAllocated: 0, shortfall: 0, recommendedPrimaryBatchId: null };
  }

  const eligible = batches
    .filter(
      (b) =>
        b.status === BatchStatus.DISPONIBLE &&
        b.quantityAvailable > 0 &&
        b.expiresAt.getTime() > now.getTime(),
    )
    .sort((a, b) => {
      const diff = a.expiresAt.getTime() - b.expiresAt.getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

  const allocations: FefoAllocation[] = [];
  let remaining = requestedQty;

  for (const batch of eligible) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantityAvailable, remaining);
    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expiresAt: batch.expiresAt,
      quantityToTake: take,
    });
    remaining -= take;
  }

  return {
    allocations,
    totalAllocated: requestedQty - remaining,
    shortfall: remaining,
    recommendedPrimaryBatchId: eligible[0]?.id ?? null,
  };
}

/**
 * Evalúa la Regla R2: un lote vencido o en cuarentena NO puede ser dispensado jamás.
 */
export function evaluateRuleR2BatchEligibility(
  batch: { status: BatchStatus; expiresAt: Date },
  now: Date = new Date(),
): { eligible: boolean; reason?: 'BATCH_EXPIRED' | 'BATCH_IN_QUARANTINE' | 'BATCH_DEPLETED' } {
  if (batch.status === BatchStatus.CUARENTENA) {
    return { eligible: false, reason: 'BATCH_IN_QUARANTINE' };
  }
  if (batch.status === BatchStatus.VENCIDO || batch.expiresAt.getTime() <= now.getTime()) {
    return { eligible: false, reason: 'BATCH_EXPIRED' };
  }
  if (batch.status === BatchStatus.AGOTADO) {
    return { eligible: false, reason: 'BATCH_DEPLETED' };
  }
  return { eligible: true };
}

/**
 * Verifica si el lote elegido respeta FEFO (coincide con la fecha de vencimiento más próxima disponible).
 */
export function isChoiceFefoCompliant(
  chosenBatchId: string,
  batches: FefoBatchCandidate[],
  now: Date = new Date(),
): { compliant: boolean; suggestedBatchId: string | null } {
  const plan = buildFefoAllocationPlan(batches, 1, now);
  if (!plan.recommendedPrimaryBatchId) {
    return { compliant: false, suggestedBatchId: null };
  }
  const chosen = batches.find((b) => b.id === chosenBatchId);
  const earliest = batches.find((b) => b.id === plan.recommendedPrimaryBatchId);
  if (!chosen || !earliest) {
    return { compliant: false, suggestedBatchId: plan.recommendedPrimaryBatchId };
  }
  return {
    compliant: chosen.expiresAt.getTime() <= earliest.expiresAt.getTime(),
    suggestedBatchId: plan.recommendedPrimaryBatchId,
  };
}

export function calculateWastageTotalUsd(quantity: number, unitCostUsd: number): number {
  if (quantity < 0 || unitCostUsd < 0) {
    throw new Error('Quantity and unit cost must be non-negative');
  }
  return Number((quantity * unitCostUsd).toFixed(2));
}

export function isExpiringWithinWindow(
  expiresAt: Date,
  warningDays: number,
  now: Date = new Date(),
): boolean {
  const limitMs = now.getTime() + warningDays * 24 * 60 * 60 * 1000;
  return expiresAt.getTime() > now.getTime() && expiresAt.getTime() <= limitMs;
}
