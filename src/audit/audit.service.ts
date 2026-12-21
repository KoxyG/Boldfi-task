import { Injectable } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';

export type FieldChanges = Record<string, { old: unknown; new: unknown }>;

/**
 * Old and new values of the fields in `patch` that actually change. Fields left out of the
 * patch (undefined) are skipped. Missing old values are recorded as null.
 */
export function fieldChanges(before: object, patch: object): FieldChanges {
  const old = before as Record<string, unknown>;
  const changes: FieldChanges = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || sameValue(old[key], value)) continue;
    changes[key] = { old: old[key] ?? null, new: value };
  }
  return changes;
}

const sameValue = (a: unknown, b: unknown): boolean =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : (a ?? null) === (b ?? null);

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
