import { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, SecurityEventType } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTestApp } from './helpers/app';
import { bearer, DEMO, expectErrorShape, tokenFor } from './helpers/auth';
import { newInvoice, randomAmount, Receivables, settlementPayload } from './helpers/receivables';

describe('DRR and audit reads (Step 7)', () => {
  let app: NestExpressApplication;
  let rx: Receivables;
  const prisma = new PrismaClient();
  let debtorId = '';
  let partner1OrgId = '';

  const api = () => request(app.getHttpServer());
  const drr = async (email: string, id: string) =>
    api().get(`/api/v1/receivables/${id}/drr`).set(bearer(await tokenFor(app, email)));
  const asAdmin = async (path: string) => api().get(`/api/v1${path}`).set(bearer(await tokenFor(app, DEMO.admin)));

  beforeAll(async () => {
    app = await createTestApp();
    rx = new Receivables(app);
    debtorId = (await prisma.user.findUniqueOrThrow({ where: { email: DEMO.debtor1 } })).debtorId!;
    partner1OrgId = (await prisma.user.findUniqueOrThrow({ where: { email: DEMO.partner1 } })).financingPartnerId!;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  describe('GET /receivables/:id/drr', () => {
    it('ADMIN gets every §8 section on a settled receivable', async () => {
      const id = await rx.createDraft(debtorId);
      await rx.advanceTo(id, 'FINANCED');
      const amount = (await prisma.receivable.findUniqueOrThrow({ where: { id } })).amount.toFixed(2);
      await rx.move(DEMO.partner1, id, 'SETTLED', { settlement: settlementPayload(amount) });

      const res = await drr(DEMO.admin, id);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body).sort()).toEqual(
        [
          'assignment',
          'auditHistory',
          'debtor',
          'documents',
          'financing',
          'identification',
          'invoice',
          'originator',
          'recovery',
          'settlement',
          'timestamps',
          'verification',
        ].sort(),
      );
      expect(res.body.identification).toMatchObject({
        id,
        status: 'SETTLED',
        verificationStatus: 'VERIFIED',
        possibleDuplicate: false,
      });
      expect(res.body.invoice).toMatchObject({ amount, currency: 'NGN' });
      expect(res.body.documents).toHaveLength(1);
      expect(res.body.verification).toEqual([expect.objectContaining({ outcome: 'PASSED' })]);
      expect(res.body.assignment.financingPartner.id).toBe(partner1OrgId);
      expect(res.body.financing).toMatchObject({ advanceAmount: '500.00', feeRate: '0.0250' });
      expect(res.body.settlement).toMatchObject({ amountPaid: amount });
      expect(res.body.recovery).toEqual([]);
      expect(res.body.timestamps.statusChanges.map((s: { status: string }) => s.status)).toEqual([
        'SUBMITTED',
        'UNDER_VERIFICATION',
        'VERIFICATION_COMPLETED',
        'APPROVED',
        'FINANCED',
        'SETTLED',
      ]);
      expect(res.body.auditHistory[0]).toMatchObject({ action: 'CREATED' });
    });

    it('Scenario A2: the owner of a flagged receivable sees no flag, no matched id and no DUPLICATE_* rows', async () => {
      const shared = { amount: randomAmount(), issueDate: '2026-04-01' };
      const original = await rx.create(DEMO.originator1, newInvoice(debtorId, shared));
      const id = await rx.createDraft(debtorId, DEMO.originator2, shared);

      const owner = await drr(DEMO.originator2, id);
      expect(owner.status).toBe(200);
      expect(owner.body.identification).not.toHaveProperty('possibleDuplicate');
      expect(owner.body.identification).not.toHaveProperty('duplicateOfId');
      expect(JSON.stringify(owner.body)).not.toContain(original.body.id);
      expect(owner.body.auditHistory.some((a: { action: string }) => a.action.startsWith('DUPLICATE_'))).toBe(false);

      const admin = await drr(DEMO.admin, id);
      expect(admin.body.identification).toMatchObject({ possibleDuplicate: true, duplicateOfId: original.body.id });
      expect(admin.body.auditHistory.map((a: { action: string }) => a.action)).toContain('DUPLICATE_FLAGGED');
    });

    it('after a flagged receivable is approved, the owner DRR still has no matched id or DUPLICATE_* rows', async () => {
      const shared = { amount: randomAmount(), issueDate: '2026-04-02' };
      const original = await rx.create(DEMO.originator1, newInvoice(debtorId, shared));
      const id = await rx.createDraft(debtorId, DEMO.originator2, shared);
      await rx.advanceTo(id, 'APPROVED', { owner: DEMO.originator2, approve: { acknowledgeDuplicate: true } });

      const owner = await drr(DEMO.originator2, id);
      expect(owner.status).toBe(200);
      expect(owner.body.identification.status).toBe('APPROVED');
      expect(JSON.stringify(owner.body)).not.toContain(original.body.id);
      expect(owner.body.auditHistory.some((a: { action: string }) => a.action.startsWith('DUPLICATE_'))).toBe(false);
      const admin = await drr(DEMO.admin, id);
      expect(admin.body.auditHistory.map((a: { action: string }) => a.action)).toContain('DUPLICATE_ACKNOWLEDGED');
    });

    it('DEBTOR gets 403 ROLE_DENIED', async () => {
      const id = await rx.createDraft(debtorId);
      await rx.advanceTo(id, 'SUBMITTED');
      const res = await drr(DEMO.debtor1, id);
      expect(res.status).toBe(403);
      expectErrorShape(res.body, 403);
    });

    it('another originator gets 403 ACCESS_DENIED', async () => {
      const id = await rx.createDraft(debtorId);
      const since = new Date();
      expect((await drr(DEMO.originator2, id)).status).toBe(403);
      const event = await prisma.securityEvent.findFirst({
        where: { type: SecurityEventType.ACCESS_DENIED, createdAt: { gte: since }, details: { path: ['entityId'], equals: id } },
      });
      expect(event).not.toBeNull();
    });

    it('partners: any partner while APPROVED; after financing only the partner of record', async () => {
      const id = await rx.createDraft(debtorId);
      await rx.advanceTo(id, 'APPROVED');
      const approved = await drr(DEMO.partner2, id);
      expect(approved.status).toBe(200);
      expect(approved.body.financing).toBeNull();

      const financed = await rx.move(DEMO.partner1, id, 'FINANCED', {
        financing: { advanceAmount: '500.00', feeRate: '0.025', currency: 'NGN', reference: `FIN-${randomUUID()}` },
      });
      expect(financed.status).toBe(200);
      expect((await drr(DEMO.partner1, id)).status).toBe(200);
      expect((await drr(DEMO.partner2, id)).status).toBe(403);
    });

    it('ADMIN gets 404 for an unknown id', async () => {
      expect((await drr(DEMO.admin, randomUUID())).status).toBe(404);
    });
  });

  describe('GET /audit-logs and /security-events', () => {
    it('filters by entityId and action, newest first', async () => {
      const id = await rx.createDraft(debtorId);
      await rx.advanceTo(id, 'UNDER_VERIFICATION');

      const all = await asAdmin(`/audit-logs?entityId=${id}`);
      expect(all.status).toBe(200);
      expect(all.body.total).toBeGreaterThanOrEqual(4);
      const times = all.body.items.map((a: { createdAt: string }) => a.createdAt);
      expect([...times].sort().reverse()).toEqual(times);

      const moves = await asAdmin(`/audit-logs?entityId=${id}&action=STATUS_CHANGED`);
      expect(moves.body.items.map((a: { action: string }) => a.action)).toEqual(['STATUS_CHANGED', 'STATUS_CHANGED']);
    });

    it('filters by time range: from inclusive, to exclusive', async () => {
      const before = new Date().toISOString();
      const id = await rx.createDraft(debtorId);
      const after = new Date(Date.now() + 1000).toISOString();
      const inRange = await asAdmin(`/audit-logs?entityId=${id}&from=${before}&to=${after}`);
      expect(inRange.body.total).toBe(1);
      const earlier = await asAdmin(`/audit-logs?entityId=${id}&to=${before}`);
      expect(earlier.body.total).toBe(0);
    });

    it('security events filter by type and userId', async () => {
      const id = await rx.createDraft(debtorId);
      await drr(DEMO.originator2, id); // writes an ACCESS_DENIED event
      const userId = (await prisma.user.findUniqueOrThrow({ where: { email: DEMO.originator2 } })).id;
      const res = await asAdmin(`/security-events?type=ACCESS_DENIED&userId=${userId}&pageSize=5`);
      expect(res.status).toBe(200);
      expect(res.body.items.length).toBeGreaterThan(0);
      expect(
        res.body.items.every((e: { type: string; userId: string }) => e.type === 'ACCESS_DENIED' && e.userId === userId),
      ).toBe(true);
    });

    it('rejects bad filters with 400', async () => {
      expect((await asAdmin('/audit-logs?action=BOGUS')).status).toBe(400);
      expect((await asAdmin('/audit-logs?from=2026-12-01')).status).toBe(400); // needs a time and a zone
      expect((await asAdmin('/security-events?type=NOPE')).status).toBe(400);
      expect((await asAdmin('/audit-logs?from=2026-02-31T00:00:00Z')).status).toBe(400); // no such date
      const reversed = await asAdmin('/audit-logs?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z');
      expect(reversed.status).toBe(400);
      expect(reversed.body.details).toEqual([{ field: 'from', message: expect.any(String) }]);
      expect((await asAdmin('/security-events?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z')).status).toBe(400);
    });

    it.each([DEMO.originator1, DEMO.debtor1, DEMO.partner1])('%s gets 403 on both', async (email) => {
      const auth = bearer(await tokenFor(app, email));
      expect((await api().get('/api/v1/audit-logs').set(auth)).status).toBe(403);
      expect((await api().get('/api/v1/security-events').set(auth)).status).toBe(403);
    });
  });
});
