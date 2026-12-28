/**
 * Genera claves de idempotencia seguras para POST /api/v1/withdrawals (mín. 6 chars).
 */
export function createIdempotencyKey(prefix = 'mob'): string {
  const randA = Math.random().toString(36).slice(2, 8);
  const randB = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${randA}${randB}`;
}
