import { AuditAction, Prisma, PrismaClient, SecurityEventType } from '@prisma/client';
import { createDebtor, createOriginator, createReceivable } from './helpers/factories';

/**
 * Database-level guarantees (design §7, §14.3). These run raw SQL on purpose: they prove the
 * database itself refuses the change, whatever the application code does.
 */
describe('Integrity guards (database)', () => {
  const prisma = new PrismaClient();
  let receivableId: string;
  let auditId: string;
  let securityEventId: string;
  let originatorId: string;
  let debtorId: string;

  beforeAll(async () => {
    const originator = await createOriginator(prisma);
    const debtor = await createDebtor(prisma);
    originatorId = originator.id;
    debtorId = debtor.id;
    receivableId = (await createReceivable(prisma, { originatorId, debtorId })).id;
    auditId = (
      await prisma.auditLog.create({
        data: { entity: 'Receivable', entityId: receivableId, action: AuditAction.CREATED, reason: 'integrity test' },
      })
    ).id;
    securityEventId = (
      await prisma.securityEvent.create({
        data: { type: SecurityEventType.ACCESS_DENIED, method: 'GET', path: '/integrity-test' },
      })
    ).id;
  });

  afterAll(() => prisma.$disconnect());

  describe('append-only logs and undeletable financial records', () => {
    const blocked: [string, () => Promise<unknown>][] = [
      ['UPDATE audit_log', () => prisma.$executeRaw`UPDATE audit_log SET reason = 'tampered' WHERE id = ${auditId}::uuid`],
      ['DELETE audit_log', () => prisma.$executeRaw`DELETE FROM audit_log WHERE id = ${auditId}::uuid`],
      ['TRUNCATE audit_log', () => prisma.$executeRaw`TRUNCATE audit_log`],
      ['UPDATE security_event', () => prisma.$executeRaw`UPDATE security_event SET path = '/x' WHERE id = ${securityEventId}::uuid`],
      ['DELETE security_event', () => prisma.$executeRaw`DELETE FROM security_event WHERE id = ${securityEventId}::uuid`],
      ['TRUNCATE security_event', () => prisma.$executeRaw`TRUNCATE security_event`],
      ['DELETE receivable', () => prisma.$executeRaw`DELETE FROM receivable WHERE id = ${receivableId}::uuid`],
      ['TRUNCATE receivable CASCADE', () => prisma.$executeRaw`TRUNCATE receivable CASCADE`],
    ];

    it.each(blocked)('%s is rejected by the database', async (_label, run) => {
      await expect(run()).rejects.toThrow(/is not allowed/);
    });

    it('leaves the rows untouched after the attempts', async () => {
      await expect(prisma.auditLog.findUniqueOrThrow({ where: { id: auditId } })).resolves.toMatchObject({ reason: 'integrity test' });
      await expect(prisma.securityEvent.count({ where: { id: securityEventId } })).resolves.toBe(1);
      await expect(prisma.receivable.count({ where: { id: receivableId } })).resolves.toBe(1);
    });
  });

  describe('value checks', () => {
    it('rejects a zero or negative amount', async () => {
      await expect(createReceivable(prisma, { originatorId, debtorId }, { amount: new Prisma.Decimal('0') })).rejects.toThrow(
        /receivable_amount_positive/,
      );
    });

    it('rejects a due date before the issue date', async () => {
      await expect(
        createReceivable(prisma, { originatorId, debtorId }, { issueDate: new Date('2026-03-10'), dueDate: new Date('2026-03-09') }),
      ).rejects.toThrow(/receivable_due_after_issue/);
    });

    it('rejects a user whose organisation link does not match its role', async () => {
      await expect(
        prisma.user.create({ data: { email: `bad.${Date.now()}@test.local`, passwordHash: 'x', role: 'ADMIN', originatorId } }),
      ).rejects.toThrow(/app_user_role_link/);
    });
  });
});
