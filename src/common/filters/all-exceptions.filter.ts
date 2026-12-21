import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { STATUS_CODES } from 'node:http';

export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details: unknown;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const body = this.toErrorBody(exception);
    if (body.statusCode >= 500) {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }
    res.status(body.statusCode).json(body);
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
      return { statusCode, error: STATUS_CODES[statusCode] ?? 'Error', message, details };
    }
    // Express middleware errors (e.g. body-parser's 413 when the body exceeds 1 MB) carry a
    // numeric 4xx `status` but are not HttpExceptions; report them as the client error they are.
    const clientStatus = clientErrorStatus(exception);
    if (clientStatus !== undefined) {
      const message =
        clientStatus === 413 ? 'Request body is too large' : (STATUS_CODES[clientStatus] ?? 'Bad request');
      return { statusCode: clientStatus, error: STATUS_CODES[clientStatus] ?? 'Error', message, details: null };
    }
    // Never leak internals (SQL, stack traces) to the client.
    const statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    return { statusCode, error: STATUS_CODES[statusCode]!, message: 'An unexpected error occurred', details: null };
  }
}

function clientErrorStatus(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) return undefined;
  const { status, statusCode } = exception as { status?: unknown; statusCode?: unknown };
  const s = status ?? statusCode;
  return typeof s === 'number' && s >= 400 && s < 500 ? s : undefined;
}
