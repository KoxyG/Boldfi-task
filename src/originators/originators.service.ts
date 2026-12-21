import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth-user';
import { PartyService } from '../parties/party.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class OriginatorsService extends PartyService {
  constructor(prisma: PrismaService, audit: AuditService) {
    super(prisma, audit, 'originator');
  }

  /** ADMIN, or the originator itself. */
  protected canRead(actor: AuthUser, id: string): boolean {
    return actor.role === Role.ADMIN || actor.originatorId === id;
  }

  protected canUpdate(actor: AuthUser, id: string): boolean {
    return this.canRead(actor, id);
  }
}
