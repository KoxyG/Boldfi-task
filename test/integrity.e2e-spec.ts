import { AuditAction, Prisma, PrismaClient, ReceivableStatus, Role, SecurityEventType } from '@prisma/client';
import { createDebtor, createOriginator, createReceivable, uniq } from './helpers/factories';

/**
 * Database-level guarantees (design §7, §14.3). These run raw SQL on purpose: they prove the
 * database itself refuses the change, whatever the application code does.
 */
describe('Integrity guards (database)', () => {
  const prisma = new PrismaClient();
  const hex64 = 'a'.repeat(64);

  let adminId: string;
  let partnerId: string;
  let originatorId: string;
  let debtorId: string;
  let draftId: string;
  let financedId: string;
  let auditId: string;
  let securityEventId: string;
  let financingId: string;
  let settlementId: string;
  let verificationId: string;
  let documentId: string;
  let recoveryId: string;

  const refs = () => ({ originatorId, debtorId });

  beforeAll(async () => {
    adminId = (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@demo.local' } })).id;
    partnerId = (await prisma.user.findUniqueOrThrow({ where: { email: 'partner1@demo.local' } })).financingPartnerId!;
    originatorId = (await createOriginator(prisma)).id;
    debtorId = (await createDebtor(prisma)).id;

    draftId = (await createReceivable(prisma, refs())).id;
    financedId = (await createReceivable(prisma, refs(), { status: ReceivableStatus.FINANCED })).id;

    auditId = (
      await prisma.auditLog.create({
        data: { entity: 'Receivable', entityId: financedId, action: AuditAction.CREATED, reason: 'integrity test' },
      })
    ).id;
    securityEventId = (
      await prisma.securityEvent.create({ data: { type: SecurityEventType.ACCESS_DENIED, method: 'GET', path: '/integrity-test' } })
    ).id;
    financingId = (
      await prisma.financing.create({
        data: {
          receivableId: financedId,
          financingPartnerId: partnerId,
          advanceAmount: new Prisma.Decimal('1200.00'),
          feeRate: new Prisma.Decimal('0.0250'),
          reference: `FIN-${uniq()}`,
          recordedById: adminId,
        },
      })
    ).id;
    settlementId = (
      await prisma.settlement.create({
        data: {
          receivableId: financedId,
          amountPaid: new Prisma.Decimal('1500.00'),
          paidAt: new Date(),
          payerReference: `PAY-${uniq()}`,
          recordedById: adminId,
        },
      })
    ).id;
    verificationId = (
      await prisma.verification.create({
        data: { receivableId: financedId, outcome: 'PASSED', findings: 'ok', verifiedById: adminId },
      })
    ).id;
    documentId = (
      await prisma.documentReference.create({
        data: { receivableId: financedId, type: 'INVOICE', uri: 's3://bucket/inv.pdf', sha256: hex64, uploadedById: adminId },
      })
    ).id;
    recoveryId = (
      await prisma.recoveryAction.create({
        data: { receivableId: financedId, action: 'REMINDER', notes: 'first reminder', createdById: adminId },
      })
    ).id;
  });

  afterAll(() => prisma.$disconnect());

  describe('append-only logs, insert-only evidence, undeletable financial records', () => {
    const blocked: [string, () => Promise<unknown>][] = [
      ['UPDATE audit_log', () => prisma.$executeRaw`UPDATE audit_log SET reason = 'tampered' WHERE id = ${auditId}::uuid`],
      ['DELETE audit_log', () => prisma.$executeRaw`DELETE FROM audit_log WHERE id = ${auditId}::uuid`],
      ['TRUNCATE audit_log', () => prisma.$executeRaw`TRUNCATE audit_log`],
      ['UPDATE security_event', () => prisma.$executeRaw`UPDATE security_event SET path = '/x' WHERE id = ${securityEventId}::uuid`],
      ['DELETE security_event', () => prisma.$executeRaw`DELETE FROM security_event WHERE id = ${securityEventId}::uuid`],
      ['TRUNCATE security_event', () => prisma.$executeRaw`TRUNCATE security_event`],
      ['DELETE receivable', () => prisma.$executeRaw`DELETE FROM receivable WHERE id = ${draftId}::uuid`],
      ['TRUNCATE receivable CASCADE', () => prisma.$executeRaw`TRUNCATE receivable CASCADE`],
      ['UPDATE financing', () => prisma.$executeRaw`UPDATE financing SET advance_amount = 1 WHERE id = ${financingId}::uuid`],
      ['DELETE financing', () => prisma.$executeRaw`DELETE FROM financing WHERE id = ${financingId}::uuid`],
      ['TRUNCATE financing', () => prisma.$executeRaw`TRUNCATE financing`],
      ['UPDATE settlement', () => prisma.$executeRaw`UPDATE settlement SET amount_paid = 1 WHERE id = ${settlementId}::uuid`],
      ['DELETE settlement', () => prisma.$executeRaw`DELETE FROM settlement WHERE id = ${settlementId}::uuid`],
      ['TRUNCATE settlement', () => prisma.$executeRaw`TRUNCATE settlement`],
      ['UPDATE verification', () => prisma.$executeRaw`UPDATE verification SET outcome = 'FAILED' WHERE id = ${verificationId}::uuid`],
      ['DELETE verification', () => prisma.$executeRaw`DELETE FROM verification WHERE id = ${verificationId}::uuid`],
      ['TRUNCATE verification', () => prisma.$executeRaw`TRUNCATE verification`],
      ['UPDATE document_reference', () => prisma.$executeRaw`UPDATE document_reference SET uri = 'x' WHERE id = ${documentId}::uuid`],
      ['DELETE document_reference', () => prisma.$executeRaw`DELETE FROM document_reference WHERE id = ${documentId}::uuid`],
      ['TRUNCATE document_reference', () => prisma.$executeRaw`TRUNCATE document_reference`],
      ['UPDATE recovery_action', () => prisma.$executeRaw`UPDATE recovery_action SET notes = 'x' WHERE id = ${recoveryId}::uuid`],
      ['DELETE recovery_action', () => prisma.$executeRaw`DELETE FROM recovery_action WHERE id = ${recoveryId}::uuid`],
      ['TRUNCATE recovery_action', () => prisma.$executeRaw`TRUNCATE recovery_action`],
    ];

    it.each(blocked)('%s is rejected by the database', async (_label, run) => {
      await expect(run()).rejects.toThrow(/is not allowed/);
    });

    it('leaves the rows untouched after the attempts', async () => {
      await expect(prisma.auditLog.findUniqueOrThrow({ where: { id: auditId } })).resolves.toMatchObject({ reason: 'integrity test' });
      await expect(prisma.securityEvent.count({ where: { id: securityEventId } })).resolves.toBe(1);
      await expect(prisma.receivable.count({ where: { id: { in: [draftId, financedId] } } })).resolves.toBe(2);
      const financing = await prisma.financing.findUniqueOrThrow({ where: { id: financingId } });
      expect(financing.advanceAmount.toFixed(2)).toBe('1200.00');
      await expect(prisma.verification.findUniqueOrThrow({ where: { id: verificationId } })).resolves.toMatchObject({ outcome: 'PASSED' });
    });
  });

  describe('receivable invoice terms are frozen after DRAFT', () => {
    it('rejects changing the amount of a non-DRAFT receivable', async () => {
      await expect(prisma.$executeRaw`UPDATE receivable SET amount = amount * 10 WHERE id = ${financedId}::uuid`).rejects.toThrow(
        /not allowed after DRAFT/,
      );
    });

    it('rejects moving a non-DRAFT receivable to another debtor', async () => {
      const otherDebtor = await createDebtor(prisma);
      await expect(
        prisma.receivable.update({ where: { id: financedId }, data: { debtorId: otherDebtor.id } }),
      ).rejects.toThrow(/not allowed after DRAFT/);
    });

    it('still allows editing a DRAFT receivable', async () => {
      const r = await prisma.receivable.update({ where: { id: draftId }, data: { amount: new Prisma.Decimal('999.99') } });
      expect(r.amount.toFixed(2)).toBe('999.99');
    });

    it('still allows a status change on a non-DRAFT receivable', async () => {
      const submitted = await createReceivable(prisma, refs(), { status: ReceivableStatus.SUBMITTED });
      const r = await prisma.receivable.update({ where: { id: submitted.id }, data: { status: ReceivableStatus.UNDER_VERIFICATION } });
      expect(r.status).toBe(ReceivableStatus.UNDER_VERIFICATION);
    });
  });

  describe('value checks', () => {
    it('rejects a zero amount', async () => {
      await expect(createReceivable(prisma, refs(), { amount: new Prisma.Decimal('0') })).rejects.toThrow(/receivable_amount_positive/);
    });

    it('rejects a due date before the issue date', async () => {
      await expect(
        createReceivable(prisma, refs(), { issueDate: new Date('2026-03-10'), dueDate: new Date('2026-03-09') }),
      ).rejects.toThrow(/receivable_due_after_issue/);
    });

    it('rejects a receivable flagged as a duplicate of itself', async () => {
      const r = await createReceivable(prisma, refs());
      await expect(prisma.receivable.update({ where: { id: r.id }, data: { duplicateOfId: r.id } })).rejects.toThrow(
        /receivable_not_duplicate_of_self/,
      );
    });

    it('rejects a lowercase country code', async () => {
      await expect(createOriginator(prisma, { country: 'ng' })).rejects.toThrow(/originator_country_format/);
    });

    it('rejects a fee rate above 1', async () => {
      const r = await createReceivable(prisma, refs(), { status: ReceivableStatus.APPROVED });
      await expect(
        prisma.financing.create({
          data: {
            receivableId: r.id,
            financingPartnerId: partnerId,
            advanceAmount: new Prisma.Decimal('100.00'),
            feeRate: new Prisma.Decimal('1.5'),
            reference: `FIN-${uniq()}`,
            recordedById: adminId,
          },
        }),
      ).rejects.toThrow(/financing_fee_rate_range/);
    });

    it('rejects a zero settlement amount', async () => {
      const r = await createReceivable(prisma, refs(), { status: ReceivableStatus.FINANCED });
      await expect(
        prisma.settlement.create({
          data: { receivableId: r.id, amountPaid: new Prisma.Decimal('0'), paidAt: new Date(), payerReference: 'P', recordedById: adminId },
        }),
      ).rejects.toThrow(/settlement_amount_positive/);
    });

    it('rejects a sha256 that is not 64 lowercase hex characters', async () => {
      await expect(
        prisma.documentReference.create({
          data: { receivableId: draftId, type: 'INVOICE', uri: 's3://x', sha256: 'Z'.repeat(64), uploadedById: adminId },
        }),
      ).rejects.toThrow(/document_reference_sha256_hex/);
    });

    it('rejects an email that is not lowercase', async () => {
      await expect(
        prisma.user.create({ data: { email: `Upper.${uniq()}@test.local`, passwordHash: 'x', role: Role.ADMIN } }),
      ).rejects.toThrow(/app_user_email_lowercase/);
    });

    it('rejects a user whose organisation link does not match its role', async () => {
      await expect(
        prisma.user.create({ data: { email: `bad.${uniq().toLowerCase()}@test.local`, passwordHash: 'x', role: Role.ADMIN, originatorId } }),
      ).rejects.toThrow(/app_user_role_link/);
    });

    it('accepts one correctly linked user per role', async () => {
      const email = () => `ok.${uniq().toLowerCase()}@test.local`;
      const rows = [
        { role: Role.ADMIN },
        { role: Role.ORIGINATOR, originatorId },
        { role: Role.DEBTOR, debtorId },
        { role: Role.FINANCING_PARTNER, financingPartnerId: partnerId },
      ];
      for (const row of rows) {
        await expect(prisma.user.create({ data: { email: email(), passwordHash: 'x', ...row } })).resolves.toHaveProperty('id');
      }
    });
  });
});
