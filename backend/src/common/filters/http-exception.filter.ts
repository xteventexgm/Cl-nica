import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<{ url?: string; traceId?: string; correlationId?: string }>();
    const res = ctx.getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
    }>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'Error interno del servidor';
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
        code = HttpStatus[status] || code;
      } else if (typeof response === 'object' && response !== null) {
        const obj = response as Record<string, unknown>;
        code = typeof obj.code === 'string' ? obj.code : HttpStatus[status] || code;
        if (Array.isArray(obj.message)) {
          message = 'Error de validación en los datos enviados';
          details = obj.message;
          code = 'VALIDATION_ERROR';
        } else if (typeof obj.message === 'string') {
          message = obj.message;
        }
        if (obj.details) {
          details = obj.details;
        }
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        code = 'UNIQUE_CONSTRAINT_VIOLATION';
        message = 'Ya existe un registro con el mismo valor único.';
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        code = 'RECORD_NOT_FOUND';
        message = 'El recurso solicitado no existe.';
      } else if (exception.code === 'P2003') {
        status = HttpStatus.BAD_REQUEST;
        code = 'FOREIGN_KEY_VIOLATION';
        message = 'Referencia inválida a un recurso relacionado.';
      } else {
        this.logger.error(`Unhandled Prisma error ${exception.code}: ${exception.message}`);
      }
    } else {
      this.logger.error(
        `Unhandled exception on ${req.url}: ${exception instanceof Error ? exception.message : String(exception)}`,
      );
    }

    res.status(status).json({
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        traceId: req.traceId || req.correlationId || null,
        timestamp: new Date().toISOString(),
      },
    });
  }
}
