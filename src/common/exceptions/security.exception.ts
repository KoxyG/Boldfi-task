import { HttpException } from '@nestjs/common';
import { SecurityEventType } from '@prisma/client';

/** A 401/403 that names the security event to record (design §7). The filter writes the row. */
export class SecurityException extends HttpException {
  constructor(
    readonly eventType: SecurityEventType,
    status: 401 | 403,
    message: string,
    readonly context: { email?: string; details?: Record<string, unknown> } = {},
  ) {
    super({ message }, status);
  }
}
