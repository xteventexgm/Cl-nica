import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqplib';

export type MessageHandler = (
  routingKey: string,
  payload: Record<string, unknown>,
  messageId: string,
) => Promise<void>;

@Injectable()
export class RabbitMqService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqService.name);
  private connection: amqp.ChannelModel | null = null;
  private channel: amqp.ConfirmChannel | null = null;
  private readonly exchange: string;
  private readonly dlx: string;
  private readonly handlers: MessageHandler[] = [];

  constructor(private readonly config: ConfigService) {
    this.exchange = this.config.get<string>('RABBITMQ_EXCHANGE', 'sig.events');
    this.dlx = this.config.get<string>('RABBITMQ_DLX', 'sig.events.dlx');
  }

  async onModuleInit(): Promise<void> {
    if (this.config.get<string>('NODE_ENV') === 'test') {
      return;
    }
    await this.connect().catch((err) => {
      this.logger.warn(
        `RabbitMQ unavailable at startup (Outbox will buffer events safely): ${(err as Error).message}`,
      );
    });
  }

  registerConsumer(handler: MessageHandler): void {
    this.handlers.push(handler);
  }

  async connect(): Promise<boolean> {
    if (this.channel) return true;
    const url = this.config.get<string>('RABBITMQ_URL');
    if (!url) return false;

    const conn = await amqp.connect(url, { timeout: 3000 });
    const ch = await conn.createConfirmChannel();

    await ch.assertExchange(this.dlx, 'topic', { durable: true });
    await ch.assertQueue('sig.events.dlq', { durable: true });
    await ch.bindQueue('sig.events.dlq', this.dlx, '#');

    await ch.assertExchange(this.exchange, 'topic', { durable: true });
    await ch.assertQueue('sig.backend.iot', {
      durable: true,
      deadLetterExchange: this.dlx,
    });
    await ch.bindQueue('sig.backend.iot', this.exchange, 'iot.temperature.out_of_range');
    await ch.bindQueue('sig.backend.iot', this.exchange, 'iot.device.offline');
    await ch.bindQueue('sig.backend.iot', this.exchange, 'iot.rfid.event');

    await ch.prefetch(10);
    await ch.consume('sig.backend.iot', async (msg) => {
      if (!msg) return;
      try {
        const parsed = JSON.parse(msg.content.toString('utf8')) as Record<string, unknown>;
        const messageId = msg.properties.messageId || String(parsed.msg_id || parsed.eventId || '');
        for (const handler of this.handlers) {
          await handler(msg.fields.routingKey, parsed, messageId);
        }
        ch.ack(msg);
      } catch (err) {
        this.logger.error(
          `Failed processing RabbitMQ message on ${msg.fields.routingKey}: ${(err as Error).message}`,
        );
        ch.nack(msg, false, false); // enviar a DLQ
      }
    });

    conn.on('close', () => {
      this.logger.warn('RabbitMQ connection closed');
      this.channel = null;
      this.connection = null;
    });
    conn.on('error', (err) => {
      this.logger.warn(`RabbitMQ connection error: ${err.message}`);
    });

    this.connection = conn;
    this.channel = ch;
    this.logger.log(`Connected to RabbitMQ exchange ${this.exchange}`);
    return true;
  }

  async publish(
    routingKey: string,
    payload: Record<string, unknown>,
    options: { messageId: string; eventType: string; traceId?: string | null },
  ): Promise<void> {
    if (!this.channel) {
      await this.connect();
    }
    if (!this.channel) {
      throw new Error('RabbitMQ channel not available');
    }

    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    await new Promise<void>((resolve, reject) => {
      this.channel!.publish(
        this.exchange,
        routingKey,
        body,
        {
          persistent: true,
          contentType: 'application/json',
          messageId: options.messageId,
          type: options.eventType,
          timestamp: Math.floor(Date.now() / 1000),
          headers: {
            'x-trace-id': options.traceId || '',
          },
        },
        (err) => {
          if (err) reject(err);
          else resolve();
        },
      );
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.channel?.close().catch(() => undefined);
    await this.connection?.close().catch(() => undefined);
  }
}
