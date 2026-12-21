import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth-user';
import { PartyService } from '../parties/party.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DebtorsService extends PartyService {
  constructor(prisma: PrismaService, audit: AuditService) {
    super(prisma, audit, 'debtor');
  }

  /** ADMIN, any ORIGINATOR (to pick a debtor for an invoice), or the debtor itself. */
  protected canRead(actor: AuthUser, id: string): boolean {
    return actor.role === Role.ADMIN || actor.role === Role.ORIGINATOR || actor.debtorId === id;
  }

  /** ADMIN, or the debtor itself. */
  protected canUpdate(actor: AuthUser, id: string): boolean {
    return actor.role === Role.ADMIN || actor.debtorId === id;
  }
}
