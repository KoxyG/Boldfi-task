import { NestExpressApplication } from '@nestjs/platform-express';
import { AuditAction, PrismaClient, ReceivableStatus, SecurityEventType } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createTestApp } from './helpers/app';
import { DEMO, expectErrorShape } from './helpers/auth';
import { createDebtor, uniq } from './helpers/factories';
import { newDocument, newInvoice, randomAmount, Receivables } from './helpers/receivables';

describe('Receivables core (Step 5)', () => {
  let app: NestExpressApplication;
  let rx: Receivables;
  const prisma = new PrismaClient();
  const ids = { originator1: '', originator2: '', debtor: '' };

  const auditRows = (entityId: string, action: AuditAction) =>
    prisma.auditLog.findMany({ where: { entityId, action }, orderBy: { createdAt: 'asc' } });
  const setStatus = (id: string, status: ReceivableStatus) => prisma.receivable.update({ where: { id }, data: { status } });

  beforeAll(async () => {
    app = await createTestApp();
    rx = new Receivables(app);
    const users = await prisma.user.findMany({ where: { email: { in: [DEMO.originator1, DEMO.originator2, DEMO.debtor1] } } });
    const by = (email: string) => users.find((u) => u.email === email)!;
    ids.originator1 = by(DEMO.originator1).originatorId!;
    ids.originator2 = by(DEMO.originator2).originatorId!;
    ids.debtor = by(DEMO.debtor1).debtorId!;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  describe('create', () => {
    it("creates a DRAFT for the caller's own originator, ignoring originatorId in the body", async () => {
      const res = await rx.create(
        DEMO.originator1,
        newInvoice(ids.debtor, { amount: '1500.5', currency: 'ngn', originatorId: ids.originator2, issueDate: '2026-01-11' }),
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        originatorId: ids.originator1,
        amount: '1500.50',
        currency: 'NGN',
        issueDate: '2026-01-11',
        status: 'DRAFT',
        verificationStatus: 'NOT_STARTED',
      });
      expect(res.body).not.toHaveProperty('possibleDuplicate');
      const [created] = await auditRows(res.body.id, AuditAction.CREATED);
      expect(created.changes).toMatchObject({
        amount: { old: null, new: '1500.50' },
        originatorId: { old: null, new: ids.originator1 },
      });
    });

    it('an ADMIN must name an existing originator', async () => {
      const missing = await rx.create(DEMO.admin, newInvoice(ids.debtor));
      expect(missing.status).toBe(400);
      expect(missing.body.details).toEqual([{ field: 'originatorId', message: expect.any(String) }]);
      const ok = await rx.create(DEMO.admin, newInvoice(ids.debtor, { originatorId: ids.originator2 }));
      expect(ok.status).toBe(201);
      expect(ok.body.originatorId).toBe(ids.originator2);
    });

    it('an unknown debtor gets 400 on debtorId', async () => {
      const res = await rx.create(DEMO.originator1, newInvoice(randomUUID()));
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([{ field: 'debtorId', message: expect.any(String) }]);
    });
  });

  describe('Scenario A: hard duplicate', () => {
    it('rejects the same number written differently: 409 and a DUPLICATE_REJECTED row', async () => {
      const u = uniq();
      const first = await rx.create(DEMO.originator1, newInvoice(ids.debtor, { invoiceNumber: `inv-${u}-001` }));
      expect(first.status).toBe(201);

      const second = await rx.create(DEMO.originator1, newInvoice(ids.debtor, { invoiceNumber: `INV ${u} 001` }));
      expect(second.status).toBe(409);
      expectErrorShape(second.body, 409);
      expect(second.body.details).toEqual([{ field: 'invoiceNumber', message: expect.any(String) }]);

      const rows = await auditRows(first.body.id, AuditAction.DUPLICATE_REJECTED);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        reason: 'duplicate invoice',
        actorRole: 'ORIGINATOR',
        changes: { attempted: { invoiceNumber: `INV ${u} 001`, debtorId: ids.debtor } },
      });
      expect(await prisma.receivable.count({ where: { invoiceNumber: `INV ${u} 001` } })).toBe(0);
    });

    it('the same number for another debtor is not a duplicate', async () => {
      const invoiceNumber = `INV-${uniq()}`;
      const other = await createDebtor(prisma);
      expect((await rx.create(DEMO.originator1, newInvoice(ids.debtor, { invoiceNumber }))).status).toBe(201);
      expect((await rx.create(DEMO.originator1, newInvoice(other.id, { invoiceNumber }))).status).toBe(201);
    });

    it('two parallel creates of one invoice: one 201, one 409, one DUPLICATE_REJECTED row', async () => {
      const body = newInvoice(ids.debtor);
      const results = await Promise.all([rx.create(DEMO.originator1, body), rx.create(DEMO.originator1, body)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const created = results.find((r) => r.status === 201)!;
      expect(await auditRows(created.body.id, AuditAction.DUPLICATE_REJECTED)).toHaveLength(1);
    });
  });

  describe('Scenario A2: possible duplicate', () => {
    const createPair = async () => {
      const shared = { amount: randomAmount(), issueDate: '2026-02-14' };
      const original = await rx.create(DEMO.originator1, newInvoice(ids.debtor, shared));
      const suspect = await rx.create(DEMO.originator2, newInvoice(ids.debtor, shared));
      expect([original.status, suspect.status]).toEqual([201, 201]);
      return { originalId: original.body.id as string, suspect: suspect.body };
    };

    it('flags a match from another originator, visible to ADMIN only', async () => {
      const { originalId, suspect } = await createPair();
      const asOwner = await rx.get(DEMO.originator2, suspect.id);
      for (const body of [suspect, asOwner.body]) {
        expect(body).not.toHaveProperty('possibleDuplicate');
        expect(body).not.toHaveProperty('duplicateOfId');
        expect(JSON.stringify(body)).not.toContain(originalId);
      }
      const asAdmin = await rx.get(DEMO.admin, suspect.id);
      expect(asAdmin.body).toMatchObject({ possibleDuplicate: true, duplicateOfId: originalId });

      expect(await auditRows(suspect.id, AuditAction.DUPLICATE_FLAGGED)).toHaveLength(1);
      const [created] = await auditRows(suspect.id, AuditAction.CREATED);
      expect(created.changes).not.toHaveProperty('possibleDuplicate');
      expect(created.changes).not.toHaveProperty('duplicateOfId');
    });

    it('the same originator twice is not flagged', async () => {
      const shared = { amount: randomAmount(), issueDate: '2026-02-15' };
      await rx.create(DEMO.originator1, newInvoice(ids.debtor, shared));
      const second = await rx.create(DEMO.originator1, newInvoice(ids.debtor, shared));
      expect((await rx.get(DEMO.admin, second.body.id)).body.possibleDuplicate).toBe(false);
    });

    it('a PATCH that removes the match clears the flag and writes DUPLICATE_CLEARED', async () => {
      const { suspect } = await createPair();
      const res = await rx.patch(DEMO.originator2, suspect.id, { amount: randomAmount() });
      expect(res.status).toBe(200);
      expect((await rx.get(DEMO.admin, suspect.id)).body).toMatchObject({ possibleDuplicate: false, duplicateOfId: null });
      expect(await auditRows(suspect.id, AuditAction.DUPLICATE_CLEARED)).toHaveLength(1);
      const [updated] = await auditRows(suspect.id, AuditAction.UPDATED);
      expect(Object.keys(updated.changes as object)).toEqual(['amount']);
    });

    it('a PATCH that creates a match flags it', async () => {
      const shared = { amount: randomAmount(), issueDate: '2026-02-16' };
      const original = await rx.create(DEMO.originator1, newInvoice(ids.debtor, shared));
      const later = await rx.create(DEMO.originator2, newInvoice(ids.debtor, { issueDate: shared.issueDate }));
      await rx.patch(DEMO.originator2, later.body.id, { amount: shared.amount });
      expect((await rx.get(DEMO.admin, later.body.id)).body).toMatchObject({
        possibleDuplicate: true,
        duplicateOfId: original.body.id,
      });
      expect(await auditRows(later.body.id, AuditAction.DUPLICATE_FLAGGED)).toHaveLength(1);
    });
  });

  describe('Scenario C and visibility', () => {
    it("originator2 reading originator1's receivable: 403 and an ACCESS_DENIED event", async () => {
      const id = await rx.createDraft(ids.debtor);
      const since = new Date();
      const res = await rx.get(DEMO.originator2, id);
      expect(res.status).toBe(403);
      expectErrorShape(res.body, 403);
      const event = await prisma.securityEvent.findFirst({
        where: { type: SecurityEventType.ACCESS_DENIED, createdAt: { gte: since }, details: { path: ['entityId'], equals: id } },
      });
      expect(event).not.toBeNull();
    });

    it('the debtor sees everything but DRAFT; partners see APPROVED', async () => {
      const id = await rx.createDraft(ids.debtor);
      expect((await rx.get(DEMO.debtor1, id)).status).toBe(403);
      expect((await rx.get(DEMO.partner1, id)).status).toBe(403);
      await setStatus(id, ReceivableStatus.SUBMITTED);
      expect((await rx.get(DEMO.debtor1, id)).status).toBe(200);
      expect((await rx.get(DEMO.partner1, id)).status).toBe(403);
      await setStatus(id, ReceivableStatus.APPROVED);
      expect((await rx.get(DEMO.partner1, id)).status).toBe(200);
    });

    it('lists only visible receivables, newest first, with filters', async () => {
      const mine = await rx.createDraft(ids.debtor, DEMO.originator2);
      const res = await rx.list(DEMO.originator2, '?status=DRAFT&pageSize=100');
      expect(res.status).toBe(200);
      expect(res.body.items[0].id).toBe(mine);
      const items = res.body.items as { originatorId: string; status: string; createdAt: string }[];
      expect(items.every((r) => r.originatorId === ids.originator2 && r.status === 'DRAFT')).toBe(true);
      const times = items.map((r) => r.createdAt);
      expect([...times].sort().reverse()).toEqual(times);
    });

    it('ADMIN gets 404 for an unknown id; a malformed id gets 400', async () => {
      expect((await rx.get(DEMO.admin, randomUUID())).status).toBe(404);
      expect((await rx.get(DEMO.admin, 'not-a-uuid')).status).toBe(400);
    });
  });

  describe('Scenario D: invalid financial data', () => {
    it.each([
      ['negative amount', { amount: '-100' }, 'amount'],
      ['zero amount', { amount: '0' }, 'amount'],
      ['three decimals', { amount: '10.005' }, 'amount'],
      ['amount as a JSON number', { amount: 1500 }, 'amount'],
      ['due date before issue date', { issueDate: '2026-03-10', dueDate: '2026-03-09' }, 'dueDate'],
      ['impossible date', { issueDate: '2026-02-30' }, 'issueDate'],
      ['unsupported currency', { currency: 'JPY' }, 'currency'],
    ])('%s → 400 with field details, nothing saved', async (_label, overrides, field) => {
      const body = newInvoice(ids.debtor, overrides);
      const res = await rx.create(DEMO.originator1, body);
      expect(res.status).toBe(400);
      expectErrorShape(res.body, 400);
      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(field);
      expect(await prisma.receivable.count({ where: { invoiceNumber: body.invoiceNumber } })).toBe(0);
      expect(
        await prisma.auditLog.count({ where: { changes: { path: ['invoiceNumber', 'new'], equals: body.invoiceNumber } } }),
      ).toBe(0);
    });
  });

  describe('PATCH', () => {
    it('records old and new values as strings', async () => {
      const id = await rx.createDraft(ids.debtor, DEMO.originator1, { amount: '2000.00', dueDate: '2099-01-01' });
      const res = await rx.patch(DEMO.originator1, id, { amount: '2500', dueDate: '2099-02-01', reason: 'corrected' });
      expect(res.status).toBe(200);
      const [row] = await auditRows(id, AuditAction.UPDATED);
      expect(row.changes).toEqual({
        amount: { old: '2000.00', new: '2500.00' },
        dueDate: { old: '2099-01-01', new: '2099-02-01' },
      });
      expect(row.reason).toBe('corrected');
    });

    it('a dueDate before the stored issueDate → 400', async () => {
      const id = await rx.createDraft(ids.debtor);
      const res = await rx.patch(DEMO.originator1, id, { dueDate: '2025-01-01' });
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([{ field: 'dueDate', message: expect.any(String) }]);
    });

    it('only in DRAFT, and only by the owner', async () => {
      const id = await rx.createDraft(ids.debtor);
      expect((await rx.patch(DEMO.originator2, id, { amount: '10.00' })).status).toBe(403);
      await setStatus(id, ReceivableStatus.SUBMITTED);
      expect((await rx.patch(DEMO.originator1, id, { amount: '10.00' })).status).toBe(409);
    });
  });

  describe('documents', () => {
    it('the owner adds one in DRAFT: 201 and DOCUMENT_ADDED', async () => {
      const id = await rx.createDraft(ids.debtor);
      const res = await rx.addDocument(DEMO.originator1, id);
      expect(res.status).toBe(201);
      expect(await auditRows(id, AuditAction.DOCUMENT_ADDED)).toHaveLength(1);
    });

    it('from UNDER_VERIFICATION on → 409 (status set directly)', async () => {
      const id = await rx.createDraft(ids.debtor);
      await setStatus(id, ReceivableStatus.UNDER_VERIFICATION);
      expect((await rx.addDocument(DEMO.originator1, id)).status).toBe(409);
    });

    it('an invalid sha256 → 400', async () => {
      const id = await rx.createDraft(ids.debtor);
      const res = await rx.addDocument(DEMO.originator1, id, { ...newDocument(), sha256: 'abc' });
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([{ field: 'sha256', message: expect.any(String) }]);
    });

    it('a uri with credentials → 400, nothing stored', async () => {
      const id = await rx.createDraft(ids.debtor);
      const res = await rx.addDocument(DEMO.originator1, id, { ...newDocument(), uri: 'https://admin:secret@files.test.local/a.pdf' });
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([{ field: 'uri', message: expect.any(String) }]);
      expect(await prisma.documentReference.count({ where: { receivableId: id } })).toBe(0);
    });
  });
});
