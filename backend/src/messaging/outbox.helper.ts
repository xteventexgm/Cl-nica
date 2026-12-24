import { Prisma } from '@prisma/client';

export interface DomainEventInput {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  routingKey: string;
  payload: Record<string, unknown>;
  traceId?: string;
}

/**
 * Inserta un evento en la tabla outbox_events dentro de la MISMA transacción Prisma
 * que la mutación de dominio (patrón Transactional Outbox — ADR-004).
 */
export async function enqueueOutboxEvent(
  tx: Prisma.TransactionClient,
  event: DomainEventInput,
) {
  return tx.outboxEvent.create({
    data: {
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      eventType: event.eventType,
      routingKey: event.routingKey,
      payload: event.payload as Prisma.InputJsonValue,
      traceId: event.traceId,
    },
  });
}
