import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private subscriber: Redis | null = null;
  private readonly memoryFallback = new Map<string, { value: string; expiresAt: number }>();

  constructor(private readonly config: ConfigService) {
    const host = this.config.get<string>('REDIS_HOST', 'localhost');
    const port = this.config.get<number>('REDIS_PORT', 6379);
    const password = this.config.get<string>('REDIS_PASSWORD') || undefined;

    this.client = new Redis({
      host,
      port,
      password,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 200, 1000)),
    });

    this.client.on('error', (err) => {
      this.logger.warn(`Redis connection degraded (using fallback where safe): ${err.message}`);
    });
  }

  async ping(): Promise<boolean> {
    if (!this.client) return false;
    try {
      if (this.client.status === 'wait') {
        await this.client.connect();
      }
      const res = await this.client.ping();
      return res === 'PONG';
    } catch {
      return false;
    }
  }

  async get(key: string): Promise<string | null> {
    try {
      if (this.client && this.client.status === 'ready') {
        return await this.client.get(key);
      }
    } catch {
      // Degradación controlada: respaldo local
    }
    const entry = this.memoryFallback.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.memoryFallback.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    try {
      if (this.client && this.client.status === 'ready') {
        await this.client.set(key, value, 'EX', ttlSeconds);
        return;
      }
    } catch {
      // Degradación controlada
    }
    this.memoryFallback.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async setNx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    try {
      if (this.client && this.client.status === 'ready') {
        const result = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
        return result === 'OK';
      }
    } catch {
      // Fallback en memoria
    }
    const existing = await this.get(key);
    if (existing !== null) return false;
    this.memoryFallback.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }

  async del(key: string): Promise<void> {
    this.memoryFallback.delete(key);
    try {
      if (this.client && this.client.status === 'ready') {
        await this.client.del(key);
      }
    } catch {
      // ignorar en degradación
    }
  }

  async publish(channel: string, payload: string): Promise<void> {
    try {
      if (this.client && this.client.status === 'ready') {
        await this.client.publish(channel, payload);
      }
    } catch (err) {
      this.logger.warn(`Redis publish skipped: ${(err as Error).message}`);
    }
  }

  createSubscriber(): Redis {
    const host = this.config.get<string>('REDIS_HOST', 'localhost');
    const port = this.config.get<number>('REDIS_PORT', 6379);
    const password = this.config.get<string>('REDIS_PASSWORD') || undefined;
    this.subscriber = new Redis({
      host,
      port,
      password,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 500, 2000)),
    });
    return this.subscriber;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      if (this.client.status === 'ready') {
        await this.client.quit().catch(() => undefined);
      } else {
        this.client.disconnect();
      }
    }
    if (this.subscriber) {
      if (this.subscriber.status === 'ready') {
        await this.subscriber.quit().catch(() => undefined);
      } else {
        this.subscriber.disconnect();
      }
    }
  }
}
