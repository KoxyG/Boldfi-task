import { NestExpressApplication } from '@nestjs/platform-express';
import { AuditAction, PrismaClient, SecurityEventType } from '@prisma/client';
import { createTestApp } from './helpers/app';
import { DEMO, expectErrorShape } from './helpers/auth';
import { financingPayload, newInvoice, randomAmount, Receivables, settlementPayload } from './helpers/receivables';

describe('Lifecycle (Step 6)', () => {
  let app: NestExpressApplication;
  let rx: Receivables;
  const prisma = new PrismaClient();
  let debtorId = '';

  const count = (entityId: string, action: AuditAction) => prisma.auditLog.count({ where: { entityId, action } });
  const statusOf = async (id: string) => (await prisma.receivable.findUniqueOrThrow({ where: { id } })).status;
  const amountOf = async (id: string) => (await prisma.receivable.findUniqueOrThrow({ where: { id } })).amount.toFixed(2);

  beforeAll(async () => {
    app = await createTestApp();
    rx = new Receivables(app);
    debtorId = (await prisma.user.findUniqueOrThrow({ where: { email: DEMO.debtor1 } })).debtorId!;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('happy path DRAFT → … → SETTLED writes one STATUS_CHANGED row per move', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'FINANCED');
    const res = await rx.move(DEMO.partner1, id, 'SETTLED', { settlement: settlementPayload(await amountOf(id)) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'SETTLED', verificationStatus: 'VERIFIED' });
    expect(res.body).not.toHaveProperty('financing');
    expect(await count(id, AuditAction.STATUS_CHANGED)).toBe(6);
    for (const action of [
      AuditAction.DOCUMENT_ADDED,
      AuditAction.VERIFICATION_ADDED,
      AuditAction.FINANCING_RECORDED,
      AuditAction.SETTLEMENT_RECORDED,
    ]) {
      expect(await count(id, action)).toBe(1);
    }
  });

  it('recovery path FINANCED → OVERDUE → UNDER_RECOVERY → SETTLED, on a past due date', async () => {
    const id = await rx.createDraft(debtorId, DEMO.originator1, { issueDate: '2025-01-10', dueDate: '2025-02-10' });
    await rx.advanceTo(id, 'FINANCED');
    expect((await rx.move(DEMO.partner1, id, 'OVERDUE')).status).toBe(200);
    const recovery = { recovery: { action: 'Reminder letter', notes: 'Sent to the debtor finance team' } };
    expect((await rx.move(DEMO.partner1, id, 'UNDER_RECOVERY', recovery)).status).toBe(200);
    expect((await rx.move(DEMO.partner1, id, 'SETTLED', { settlement: settlementPayload(await amountOf(id)) })).status).toBe(200);
    expect(await count(id, AuditAction.STATUS_CHANGED)).toBe(8);
    expect(await count(id, AuditAction.RECOVERY_RECORDED)).toBe(1);
  });

  it('Scenario B: DRAFT → FINANCED is 409, the status is unchanged, no audit row', async () => {
    const id = await rx.createDraft(debtorId);
    const res = await rx.move(DEMO.originator1, id, 'FINANCED', { financing: financingPayload() });
    expect(res.status).toBe(409);
    expectErrorShape(res.body, 409);
    expect(res.body.details).toEqual({ currentStatus: 'DRAFT', requestedStatus: 'FINANCED' });
    expect(await statusOf(id)).toBe('DRAFT');
    expect(await count(id, AuditAction.STATUS_CHANGED)).toBe(0);
  });

  it("Scenario C2: partner2 can neither read nor settle partner1's financed receivable", async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'FINANCED', { partner: DEMO.partner1 });
    const since = new Date();
    expect((await rx.get(DEMO.partner2, id)).status).toBe(403);
    const settle = await rx.move(DEMO.partner2, id, 'SETTLED', { settlement: settlementPayload(await amountOf(id)) });
    expect(settle.status).toBe(403);
    const events = await prisma.securityEvent.count({
      where: { type: SecurityEventType.ACCESS_DENIED, createdAt: { gte: since }, details: { path: ['entityId'], equals: id } },
    });
    expect(events).toBe(2);
    expect(await statusOf(id)).toBe('FINANCED');
  });

  it('OVERDUE before the due date → 409', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'FINANCED');
    expect((await rx.move(DEMO.partner1, id, 'OVERDUE')).status).toBe(409);
  });

  it('financing: advance above the amount or another currency → 400', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'APPROVED');
    const tooMuch = await rx.move(DEMO.partner1, id, 'FINANCED', { financing: financingPayload({ advanceAmount: '99999999.00' }) });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.details).toEqual([{ field: 'financing.advanceAmount', message: expect.any(String) }]);
    const wrongCurrency = await rx.move(DEMO.partner1, id, 'FINANCED', { financing: financingPayload({ currency: 'USD' }) });
    expect(wrongCurrency.status).toBe(400);
    expect(await statusOf(id)).toBe('APPROVED');
  });

  it('settlement: amountPaid other than the amount → 400', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'FINANCED');
    const res = await rx.move(DEMO.partner1, id, 'SETTLED', { settlement: settlementPayload('1.00') });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: 'settlement.amountPaid', message: expect.any(String) }]);
  });

  it('settlement: paidAt as a week date or before the issue date → 400, nothing saved', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'FINANCED');
    const amount = await amountOf(id);
    for (const paidAt of ['2026-W10', '2026-01-09T23:59:59Z']) {
      const res = await rx.move(DEMO.partner1, id, 'SETTLED', { settlement: settlementPayload(amount, { paidAt }) });
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([{ field: 'settlement.paidAt', message: expect.any(String) }]);
    }
    expect(await statusOf(id)).toBe('FINANCED');
    expect(await prisma.settlement.count({ where: { receivableId: id } })).toBe(0);
  });

  it('a move needs a reason, and its payload when the target requires one → 400', async () => {
    const id = await rx.createDraft(debtorId);
    const noReason = await rx.move(DEMO.originator1, id, 'SUBMITTED', { reason: '' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.details).toEqual([{ field: 'reason', message: expect.any(String) }]);
    const noPayload = await rx.move(DEMO.partner1, id, 'FINANCED');
    expect(noPayload.status).toBe(400);
    expect(noPayload.body.details.map((d: { field: string }) => d.field)).toContain('financing');
  });

  it('preconditions → 409: no document, verification outside UNDER_VERIFICATION, FAILED verification', async () => {
    const id = await rx.createDraft(debtorId);
    expect((await rx.move(DEMO.originator1, id, 'SUBMITTED')).status).toBe(409);
    expect((await rx.addVerification(id)).status).toBe(409);

    await rx.advanceTo(id, 'UNDER_VERIFICATION');
    await rx.addVerification(id, 'FAILED');
    expect((await rx.move(DEMO.admin, id, 'VERIFICATION_COMPLETED')).status).toBe(200);
    expect((await rx.move(DEMO.admin, id, 'APPROVED')).status).toBe(409);
  });

  it('the owner cannot approve its own receivable: 403 ROLE_DENIED', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'VERIFICATION_COMPLETED');
    const since = new Date();
    expect((await rx.move(DEMO.originator1, id, 'APPROVED')).status).toBe(403);
    const event = await prisma.securityEvent.findFirst({
      where: { type: SecurityEventType.ROLE_DENIED, createdAt: { gte: since }, details: { path: ['entityId'], equals: id } },
    });
    expect(event).not.toBeNull();
  });

  it('a flagged receivable needs acknowledgeDuplicate to be approved', async () => {
    const shared = { amount: randomAmount(), issueDate: '2026-03-01' };
    await rx.create(DEMO.originator1, newInvoice(debtorId, shared));
    const id = await rx.createDraft(debtorId, DEMO.originator2, shared);
    await rx.advanceTo(id, 'VERIFICATION_COMPLETED', { owner: DEMO.originator2 });

    expect((await rx.move(DEMO.admin, id, 'APPROVED')).status).toBe(409);
    expect((await rx.move(DEMO.admin, id, 'APPROVED', { acknowledgeDuplicate: true })).status).toBe(200);
    expect(await count(id, AuditAction.DUPLICATE_ACKNOWLEDGED)).toBe(1);
    const approved = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: id, action: AuditAction.STATUS_CHANGED, changes: { path: ['status', 'new'], equals: 'APPROVED' } },
    });
    expect(approved.changes).toEqual({ status: { old: 'VERIFICATION_COMPLETED', new: 'APPROVED' } });
  });

  it('two partners financing at once: one 200, one 409, one financing row', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'APPROVED');
    const results = await Promise.all([
      rx.move(DEMO.partner1, id, 'FINANCED', { financing: financingPayload() }),
      rx.move(DEMO.partner2, id, 'FINANCED', { financing: financingPayload() }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.financing.count({ where: { receivableId: id } })).toBe(1);
  });
});
