import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import { randomUUID } from 'crypto';
import { Observable } from 'rxjs';

@Injectable()
export class CorrelationInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<{
      headers: Record<string, string | undefined>;
      correlationId?: string;
      traceId?: string;
    }>();
    const res = http.getResponse<{ setHeader: (k: string, v: string) => void }>();

    const correlationId = req.headers['x-correlation-id'] || randomUUID();
    const activeSpan = trace.getActiveSpan();
    const traceId = activeSpan?.spanContext().traceId || correlationId;

    req.correlationId = correlationId;
    req.traceId = traceId;

    res.setHeader('X-Correlation-Id', correlationId);
    res.setHeader('X-Trace-Id', traceId);

    return next.handle();
  }
}
