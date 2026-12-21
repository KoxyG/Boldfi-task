import { Injectable } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';

export type FieldChanges = Record<string, { old: unknown; new: unknown }>;

export interface AuditEntry {
  entity: string;
  entityId: string;
  action: AuditAction;
  changes?: FieldChanges | Record<string, unknown>;
  actor: AuthUser | null;
  reason?: string | null;
}

@Injectable()
export class AuditService {
  /** Always called with the transaction client of the change it records (design §7). */
  async record(tx: Prisma.TransactionClient, entry: AuditEntry): Promise<void> {
    await tx.auditLog.create({
      data: {
        entity: entry.entity,
        entityId: entry.entityId,
        action: entry.action,
        changes: (entry.changes ?? {}) as Prisma.InputJsonValue,
        actorId: entry.actor?.id ?? null,
        actorRole: entry.actor?.role ?? null,
        reason: entry.reason ?? null,
      },
    });
  }
}
