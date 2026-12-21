import { Injectable, Logger } from '@nestjs/common';
import { Prisma, SecurityEventType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface SecurityEventInput {
  type: SecurityEventType;
  userId: string | null;
  email: string | null;
  method: string;
  path: string;
  ip: string | null;
  details?: Record<string, unknown>;
}

@Injectable()
export class SecurityEventService {
  private readonly logger = new Logger(SecurityEventService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Uses the root client, never a transaction, so a rolled-back request still leaves its event. */
  async record(event: SecurityEventInput): Promise<void> {
    try {
      await this.prisma.securityEvent.create({
        data: { ...event, details: (event.details ?? undefined) as Prisma.InputJsonValue | undefined },
      });
    } catch (err) {
      // Never turn a 401/403 into a 500 because logging failed; surface it in the server log instead.
      this.logger.error(`Failed to record security event ${event.type}: ${(err as Error).message}`);
    }
  }
}
