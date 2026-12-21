import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma, SecurityEventType } from '@prisma/client';
import type { Request, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { SecurityEventService } from '../../audit/security-event.service';
import type { AuthUser } from '../../auth/auth-user';
import { SecurityException } from '../exceptions/security.exception';

export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details: unknown;
}

/**
 * One error shape for every response (design §9). Every 401 and 403 writes exactly one
 * security_event row, outside any business transaction, before the response is sent (§7).
 */
@Catch()
@Injectable()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly securityEvents: SecurityEventService) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { user?: AuthUser }>();
    const res = ctx.getResponse<Response>();
    const body = this.toErrorBody(exception);

    if (body.statusCode >= 500) {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }
    if (body.statusCode === 401 || body.statusCode === 403) {
      await this.recordSecurityEvent(exception, body, req);
    }
    res.status(body.statusCode).json(body);
  }

  private async recordSecurityEvent(exception: unknown, body: ErrorBody, req: Request & { user?: AuthUser }) {
    const security = exception instanceof SecurityException ? exception : undefined;
    const type: SecurityEventType =
      security?.eventType ?? (body.statusCode === 401 ? SecurityEventType.TOKEN_INVALID : SecurityEventType.ACCESS_DENIED);
    await this.securityEvents.record({
      type,
      userId: req.user?.id ?? null,
      email: security?.context.email ?? req.user?.email ?? null,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      ip: req.ip ?? null,
      details: { message: body.message, ...(security?.context.details ?? {}) },
    });
  }

  protected toErrorBody(exception: unknown): ErrorBody {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const response = exception.getResponse();
      let message = exception.message;
      let details: unknown = null;
      if (typeof response === 'object' && response !== null) {
        const r = response as Record<string, unknown>;
        if (typeof r.message === 'string') message = r.message;
        if (Array.isArray(r.message)) {
          message = 'Validation failed';
          details = r.message;
        }
        if (r.details !== undefined) details = r.details;
      }
      return body(statusCode, message, details);
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': // unique violation (the receivable duplicate path is handled in its service, Step 5)
          return body(409, 'A record with these values already exists', { fields: exception.meta?.target ?? null });
        case 'P2003': // foreign key violation
          return body(400, 'A referenced record does not exist', { field: exception.meta?.field_name ?? null });
        case 'P2025': // record required by the operation not found
          return body(404, 'Record not found', null);
      }
    }
    // Express middleware errors (e.g. body-parser's 413 when the body exceeds 1 MB) carry a
    // numeric 4xx `status` but are not HttpExceptions; report them as the client error they are.
    const clientStatus = clientErrorStatus(exception);
    if (clientStatus !== undefined) {
      return body(
        clientStatus,
        clientStatus === 413 ? 'Request body is too large' : (STATUS_CODES[clientStatus] ?? 'Bad request'),
        null,
      );
    }
    // Never leak internals (SQL, trigger messages, stack traces) to the client.
    return body(HttpStatus.INTERNAL_SERVER_ERROR, 'An unexpected error occurred', null);
  }
}

function body(statusCode: number, message: string, details: unknown): ErrorBody {
  return { statusCode, error: STATUS_CODES[statusCode] ?? 'Error', message, details };
}

function clientErrorStatus(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) return undefined;
  const { status, statusCode } = exception as { status?: unknown; statusCode?: unknown };
  const s = status ?? statusCode;
  return typeof s === 'number' && s >= 400 && s < 500 ? s : undefined;
}
