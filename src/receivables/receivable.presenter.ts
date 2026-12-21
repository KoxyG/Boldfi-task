import { Prisma, ReceivableStatus, Role, VerificationOutcome } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { toDateOnly } from '../common/dates';
import { toMoney } from '../common/money';

/** Every receivable read loads the latest verification, for verificationStatus. */
export const WITH_LATEST_VERIFICATION = {
  verifications: { select: { outcome: true }, orderBy: [{ verifiedAt: 'desc' }, { id: 'desc' }], take: 1 },
} satisfies Prisma.ReceivableInclude;

export type ReceivableRow = Prisma.ReceivableGetPayload<{ include: typeof WITH_LATEST_VERIFICATION }>;

export type VerificationStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'VERIFIED' | 'FAILED';

/** §5: worked out on read, never stored. */
export function verificationStatus(status: ReceivableStatus, latest?: VerificationOutcome): VerificationStatus {
  if (latest === VerificationOutcome.PASSED) return 'VERIFIED';
  if (latest === VerificationOutcome.FAILED) return 'FAILED';
  return status === ReceivableStatus.UNDER_VERIFICATION ? 'IN_PROGRESS' : 'NOT_STARTED';
}

/**
 * The only shape a receivable leaves the API in. It never includes financing, settlement or
 * recovery (§3). The duplicate flag and matched id are shown to ADMIN only (§6).
 */
export function toReceivableResponse(r: ReceivableRow, viewer: AuthUser) {
  const base = {
    id: r.id,
    originatorId: r.originatorId,
    debtorId: r.debtorId,
    invoiceNumber: r.invoiceNumber,
    amount: toMoney(r.amount),
    currency: r.currency,
    issueDate: toDateOnly(r.issueDate),
    dueDate: toDateOnly(r.dueDate),
    status: r.status,
    verificationStatus: verificationStatus(r.status, r.verifications[0]?.outcome),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
  return viewer.role === Role.ADMIN ? { ...base, possibleDuplicate: r.possibleDuplicate, duplicateOfId: r.duplicateOfId } : base;
}
