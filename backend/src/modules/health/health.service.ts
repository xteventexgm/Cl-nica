import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as net from 'net';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../database/prisma.service';

export interface DependencyCheck {
  status: 'up' | 'down' | 'degraded';
  latencyMs: number;
  detail?: string;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  live() {
    return {
      status: 'ok',
      service: this.config.get<string>('APP_NAME', 'sig-clinica-backend'),
      environment: this.config.get<string>('NODE_ENV', 'development'),
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  async ready() {
    const [postgres, redis, rabbitmq, emqx, minio] = await Promise.all([
      this.checkPostgres(),
      this.checkRedis(),
      this.checkTcpUrl(this.config.get<string>('RABBITMQ_URL', 'amqp://localhost:5672'), 5672),
      this.checkTcpHost(
        this.config.get<string>('EMQX_HOST', 'localhost'),
        this.config.get<number>('EMQX_MQTT_PORT', 1883),
      ),
      this.checkTcpUrl(this.config.get<string>('MINIO_ENDPOINT', 'http://localhost:9000'), 9000),
    ]);

    const criticalDown = postgres.status === 'down';
    const anyDegraded = [redis, rabbitmq, emqx, minio].some((c) => c.status !== 'up');

    return {
      status: criticalDown ? 'down' : anyDegraded ? 'degraded' : 'ok',
      timestamp: new Date().toISOString(),
      dependencies: {
        postgres,
        redis,
        rabbitmq,
        emqx,
        minio,
      },
    };
  }

  private async checkPostgres(): Promise<DependencyCheck> {
    const start = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'up', latencyMs: Date.now() - start };
    } catch (err) {
      return { status: 'down', latencyMs: Date.now() - start, detail: (err as Error).message };
    }
  }

  private async checkRedis(): Promise<DependencyCheck> {
    const start = Date.now();
    const ok = await this.redis.ping();
    return {
      status: ok ? 'up' : 'degraded',
      latencyMs: Date.now() - start,
      ...(ok ? {} : { detail: 'Redis unreachable; operating in degraded fallback mode' }),
    };
  }

  private async checkTcpUrl(rawUrl: string, defaultPort: number): Promise<DependencyCheck> {
    try {
      const parsed = new URL(rawUrl);
      const port = parsed.port ? Number(parsed.port) : defaultPort;
      return this.checkTcpHost(parsed.hostname, port);
    } catch {
      return { status: 'degraded', latencyMs: 0, detail: 'Invalid service URL' };
    }
  }

  private checkTcpHost(host: string, port: number): Promise<DependencyCheck> {
    const start = Date.now();
    return new Promise((resolve) => {
      const socket = new net.Socket();
      const finish = (status: 'up' | 'degraded', detail?: string) => {
        socket.destroy();
        resolve({ status, latencyMs: Date.now() - start, ...(detail ? { detail } : {}) });
      };

      socket.setTimeout(1200);
      socket.once('connect', () => finish('up'));
      socket.once('timeout', () => finish('degraded', 'TCP timeout'));
      socket.once('error', (err) => finish('degraded', err.message));
      socket.connect(port, host);
    });
  }
}
