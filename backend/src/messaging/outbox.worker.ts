import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { OutboxStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { RabbitMqService } from './rabbitmq.service';

interface ClaimedOutboxRow {
  id: string;
  event_type: string;
  routing_key: string;
  payload: Record<string, unknown>;
  trace_id: string | null;
  attempts: number;
  max_attempts: number;
}

@Injectable()
export class OutboxWorker {
  private readonly logger = new Logger(OutboxWorker.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitMq: RabbitMqService,
  ) {}

  @Interval(3000)
  async pollAndPublish(): Promise<void> {
    if (process.env.NODE_ENV === 'test' || this.running) {
      return;
    }
    this.running = true;
    try {
      await this.flushBatch(20);
    } finally {
      this.running = false;
    }
  }

  async flushBatch(limit = 20): Promise<{ published: number; failed: number }> {
    const claimed = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedOutboxRow[]>`
        SELECT id, event_type, routing_key, payload, trace_id, attempts, max_attempts
        FROM outbox_events
        WHERE status = 'PENDING' AND next_attempt_at <= NOW()
        ORDER BY created_at ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `;
      if (rows.length > 0) {
        await tx.outboxEvent.updateMany({
          where: { id: { in: rows.map((r) => r.id) } },
          data: { status: OutboxStatus.PROCESSING },
        });
      }
      return rows;
    });

    let published = 0;
    let failed = 0;

    for (const row of claimed) {
      try {
        await this.rabbitMq.publish(row.routing_key, row.payload, {
          messageId: row.id,
          eventType: row.event_type,
          traceId: row.trace_id,
        });
        await this.prisma.outboxEvent.update({
          where: { id: row.id },
          data: {
            status: OutboxStatus.PUBLISHED,
            publishedAt: new Date(),
            lastError: null,
          },
        });
        published += 1;
      } catch (err) {
        const nextAttempts = row.attempts + 1;
        const exhausted = nextAttempts >= row.max_attempts;
        const backoffSec = Math.min(300, Math.pow(2, nextAttempts) * 2);

        await this.prisma.outboxEvent.update({
          where: { id: row.id },
          data: {
            status: exhausted ? OutboxStatus.FAILED_DLQ : OutboxStatus.PENDING,
            attempts: nextAttempts,
            nextAttemptAt: new Date(Date.now() + backoffSec * 1000),
            lastError: (err as Error).message,
          },
        });
        failed += 1;
        if (exhausted) {
          this.logger.error(`Outbox event ${row.id} (${row.event_type}) moved to FAILED_DLQ`);
        }
      }
    }

    return { published, failed };
  }
}
