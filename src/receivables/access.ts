import { Prisma, Receivable, ReceivableStatus, Role, SecurityEventType } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { SecurityException } from '../common/exceptions/security.exception';

/** Matches no row. The DB CHECK guarantees a non-admin user has its link, so this is only a safe fallback. */
const NONE = '00000000-0000-0000-0000-000000000000';

/** §3: the receivables each role may see, as a Prisma filter. Lists and single reads both use it. */
export function visibleTo(actor: AuthUser): Prisma.ReceivableWhereInput {
  switch (actor.role) {
    case Role.ADMIN:
      return {};
    case Role.ORIGINATOR:
      return { originatorId: actor.originatorId ?? NONE };
    case Role.DEBTOR:
      return { debtorId: actor.debtorId ?? NONE, status: { not: ReceivableStatus.DRAFT } };
    case Role.FINANCING_PARTNER:
      return {
        OR: [{ status: ReceivableStatus.APPROVED }, { financing: { financingPartnerId: actor.financingPartnerId ?? NONE } }],
      };
    default:
      return { id: NONE };
  }
}

export const accessDenied = (receivableId: string, message = 'You cannot access this receivable') =>
  new SecurityException(SecurityEventType.ACCESS_DENIED, 403, message, {
    details: { entity: 'Receivable', entityId: receivableId },
  });

/** 403 unless the caller may see this receivable (§3). */
export async function assertVisible(client: Prisma.TransactionClient, actor: AuthUser, id: string): Promise<void> {
  if (actor.role === Role.ADMIN) return;
  const visible = await client.receivable.count({ where: { AND: [{ id }, visibleTo(actor)] } });
  if (visible === 0) throw accessDenied(id);
}

/** PATCH and documents: the owning originator or ADMIN. */
export function assertOwnerOrAdmin(actor: AuthUser, r: Pick<Receivable, 'id' | 'originatorId'>): void {
  if (actor.role === Role.ADMIN) return;
  if (actor.role === Role.ORIGINATOR && actor.originatorId === r.originatorId) return;
  throw accessDenied(r.id);
}
