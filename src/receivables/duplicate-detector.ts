import { Prisma, ReceivableStatus } from '@prisma/client';

/** The invoice terms as written to audit rows: plain strings, so diffs compare by value. */
export interface Terms {
  originatorId: string;
  debtorId: string;
  invoiceNumber: string;
  amount: string;
  currency: string;
  issueDate: string;
  dueDate: string;
}

const notId = (excludeId?: string): Prisma.ReceivableWhereInput => (excludeId ? { id: { not: excludeId } } : {});

/** §6 hard duplicate: same originator, debtor and normalised number. A fast path; the unique index is the real guard. */
export const findHardDuplicate = (
  tx: Prisma.TransactionClient,
  key: { originatorId: string; debtorId: string; invoiceNumberNormalized: string },
  excludeId?: string,
) => tx.receivable.findFirst({ where: { ...key, ...notId(excludeId) }, select: { id: true } });

/** §6 possible duplicate: same debtor, amount and issue date from another originator, not REJECTED. The oldest match wins. */
export const findPossibleDuplicate = (
  tx: Prisma.TransactionClient,
  r: { originatorId: string; debtorId: string; amount: Prisma.Decimal; issueDate: Date },
  excludeId?: string,
) =>
  tx.receivable.findFirst({
    where: {
      debtorId: r.debtorId,
      amount: r.amount,
      issueDate: r.issueDate,
      originatorId: { not: r.originatorId },
      status: { not: ReceivableStatus.REJECTED },
      ...notId(excludeId),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });

/** Thrown inside the transaction so it rolls back. The service then writes DUPLICATE_REJECTED and returns 409. */
export class HardDuplicateError extends Error {
  constructor(
    readonly attempted: Terms,
    readonly existingId?: string,
  ) {
    super('hard duplicate');
  }
}

/** The race case: the unique index on (originator, debtor, normalised number) fired. */
export const isInvoiceKeyViolation = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError &&
  e.code === 'P2002' &&
  /invoice_number_normalized|invoiceNumberNormalized|receivable_dup_key/.test(JSON.stringify(e.meta?.target ?? ''));
