import { Prisma, ReceivableStatus, Role, VerificationOutcome } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { ReceivableRow, toReceivableResponse, verificationStatus } from './receivable.presenter';

describe('verificationStatus', () => {
  it.each([
    [ReceivableStatus.APPROVED, VerificationOutcome.PASSED, 'VERIFIED'],
    [ReceivableStatus.VERIFICATION_COMPLETED, VerificationOutcome.FAILED, 'FAILED'],
    [ReceivableStatus.UNDER_VERIFICATION, undefined, 'IN_PROGRESS'],
    [ReceivableStatus.SUBMITTED, undefined, 'NOT_STARTED'],
  ])('%s with latest %s → %s', (status, latest, expected) => {
    expect(verificationStatus(status, latest)).toBe(expected);
  });
});

describe('toReceivableResponse', () => {
  const row = {
    id: 'r1',
    originatorId: 'o1',
    debtorId: 'd1',
    invoiceNumber: 'INV-1',
    invoiceNumberNormalized: 'INV1',
    amount: new Prisma.Decimal('1500.5'),
    currency: 'NGN',
    issueDate: new Date('2026-01-10T00:00:00Z'),
    dueDate: new Date('2026-03-10T00:00:00Z'),
    status: ReceivableStatus.DRAFT,
    possibleDuplicate: true,
    duplicateOfId: 'r0',
    createdAt: new Date(),
    updatedAt: new Date(),
    verifications: [],
  } as ReceivableRow;
  const viewer = (role: Role) => ({ role }) as AuthUser;

  it('formats money and dates', () => {
    expect(toReceivableResponse(row, viewer(Role.ORIGINATOR))).toMatchObject({ amount: '1500.50', issueDate: '2026-01-10' });
  });

  it('shows the duplicate flag to ADMIN only', () => {
    expect(toReceivableResponse(row, viewer(Role.ADMIN))).toMatchObject({ possibleDuplicate: true, duplicateOfId: 'r0' });
    const other = toReceivableResponse(row, viewer(Role.ORIGINATOR));
    expect(other).not.toHaveProperty('possibleDuplicate');
    expect(other).not.toHaveProperty('duplicateOfId');
  });
});
