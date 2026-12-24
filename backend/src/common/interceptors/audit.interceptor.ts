import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { PrismaService } from '../../database/prisma.service';
import { AuthUser } from '../types/auth-user.type';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<{
      method: string;
      originalUrl?: string;
      url: string;
      ip?: string;
      headers: Record<string, string | undefined>;
      user?: AuthUser;
      body?: Record<string, unknown>;
      params?: Record<string, string>;
      correlationId?: string;
      traceId?: string;
    }>();
    const res = http.getResponse<{ statusCode: number }>();

    const isMutation = MUTATING_METHODS.has(req.method);
    const path = req.originalUrl || req.url;

    // Evitar auditar endpoints de health o login dev sin ruido excesivo
    if (path.includes('/health/')) {
      return next.handle();
    }

    const resourceType = this.extractResourceType(path);

    return next.handle().pipe(
      tap({
        next: (responseData) => {
          if (!isMutation) return;
          const sanitizedBody = this.sanitizePayload(req.body);
          const resourceId =
            req.params?.id ||
            (responseData &&
            typeof responseData === 'object' &&
            'id' in (responseData as Record<string, unknown>)
              ? String((responseData as Record<string, unknown>).id)
              : undefined);
          const branchId =
            (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined) ||
            req.user?.branchIds[0];

          void this.recordAudit({
            traceId: req.traceId,
            correlationId: req.correlationId,
            actorId: req.user?.id,
            actorRole: req.user?.role,
            branchId,
            action: `${req.method} ${resourceType}`,
            httpMethod: req.method,
            path,
            resourceType,
            resourceId,
            statusCode: res.statusCode,
            afterState: sanitizedBody,
            ipAddress: req.ip || req.headers['x-forwarded-for'],
            userAgent: req.headers['user-agent'],
          });
        },
        error: (err: { status?: number; getStatus?: () => number; message?: string }) => {
          const status = typeof err?.getStatus === 'function' ? err.getStatus() : err?.status || 500;
          // Auditar siempre cualquier intento de acceso denegado (403) y fallos en mutaciones
          if (status === 403 || isMutation) {
            void this.recordAudit({
              traceId: req.traceId,
              correlationId: req.correlationId,
              actorId: req.user?.id,
              actorRole: req.user?.role,
              branchId: req.user?.branchIds[0],
              action: status === 403 ? `ACCESS_DENIED ${req.method} ${resourceType}` : `FAILED ${req.method} ${resourceType}`,
              httpMethod: req.method,
              path,
              resourceType,
              resourceId: req.params?.id,
              statusCode: status,
              afterState: { error: err?.message || 'error' },
              ipAddress: req.ip || req.headers['x-forwarded-for'],
              userAgent: req.headers['user-agent'],
            });
          }
        },
      }),
    );
  }

  private async recordAudit(data: {
    traceId?: string;
    correlationId?: string;
    actorId?: string;
    actorRole?: string;
    branchId?: string;
    action: string;
    httpMethod: string;
    path: string;
    resourceType: string;
    resourceId?: string;
    statusCode: number;
    afterState?: Record<string, unknown>;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          traceId: data.traceId,
          correlationId: data.correlationId,
          actorId: data.actorId,
          actorRole: data.actorRole,
          branchId: data.branchId,
          action: data.action,
          httpMethod: data.httpMethod,
          path: data.path,
          resourceType: data.resourceType,
          resourceId: data.resourceId,
          statusCode: data.statusCode,
          afterState: data.afterState as object | undefined,
          ipAddress: data.ipAddress,
          userAgent: data.userAgent,
        },
      });
    } catch (err) {
      this.logger.error(`Failed to persist audit log: ${(err as Error).message}`);
    }
  }

  private extractResourceType(path: string): string {
    const clean = path.split('?')[0].replace(/^\/api\/v\d+\//, '');
    const parts = clean.split('/').filter(Boolean);
    return parts.slice(0, 2).join('.') || 'root';
  }

  private sanitizePayload(body?: Record<string, unknown>): Record<string, unknown> | undefined {
    if (!body || typeof body !== 'object') return undefined;
    const copy: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(body)) {
      if (/password|secret|token|authorization/i.test(k)) {
        copy[k] = '[REDACTED]';
      } else {
        copy[k] = v;
      }
    }
    return copy;
  }
}
