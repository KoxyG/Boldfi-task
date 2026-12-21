import { Prisma, PrismaClient, ReceivableStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';

/** Short unique suffix so every test owns its own rows (the test DB is reset once per run, not per test). */
export const uniq = (): string => randomUUID().slice(0, 8).toUpperCase();

const contact = () => ({ contactName: 'Test Contact', contactEmail: `contact.${uniq().toLowerCase()}@test.local` });

export function createOriginator(prisma: PrismaClient, data: Partial<Prisma.OriginatorCreateInput> = {}) {
  return prisma.originator.create({
    data: { companyName: `Originator ${uniq()}`, registrationNumber: `RC-${uniq()}`, country: 'NG', ...contact(), ...data },
  });
}

export function createDebtor(prisma: PrismaClient, data: Partial<Prisma.DebtorCreateInput> = {}) {
  return prisma.debtor.create({
    data: { companyName: `Debtor ${uniq()}`, registrationNumber: `RC-${uniq()}`, country: 'NG', ...contact(), ...data },
  });
}

/** Inserts a receivable row directly (bypasses the API); use for DB-level tests and fixtures. */
export function createReceivable(
  prisma: PrismaClient,
  refs: { originatorId: string; debtorId: string },
  data: Partial<Omit<Prisma.ReceivableUncheckedCreateInput, 'originatorId' | 'debtorId'>> = {},
) {
  const invoiceNumber = `INV-${uniq()}`;
  return prisma.receivable.create({
    data: {
      ...refs,
      invoiceNumber,
      invoiceNumberNormalized: invoiceNumber.replace(/[\s\-_/.#]/g, '').toUpperCase(),
      amount: new Prisma.Decimal('1500.00'),
      currency: 'NGN',
      issueDate: new Date('2026-01-10'),
      dueDate: new Date('2026-03-10'),
      status: ReceivableStatus.DRAFT,
      ...data,
    },
  });
}
