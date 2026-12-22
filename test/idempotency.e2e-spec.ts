import { NestExpressApplication } from '@nestjs/platform-express';
import { AuditAction, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTestApp } from './helpers/app';
import { bearer, DEMO, expectErrorShape, tokenFor } from './helpers/auth';
import { financingPayload, newDocument, newInvoice, Receivables } from './helpers/receivables';

describe('Idempotency-Key (idempotency design §8)', () => {
  let app: NestExpressApplication;
  let rx: Receivables;
  const prisma = new PrismaClient();
  let debtorId = '';

  const post = async (email: string, path: string, body: object, key?: string) => {
    const req = request(app.getHttpServer()).post(`/api/v1${path}`).set(bearer(await tokenFor(app, email)));
    if (key !== undefined) req.set('Idempotency-Key', key);
    return req.send(body);
  };
  const audits = (entityId: string, action: AuditAction) => prisma.auditLog.count({ where: { entityId, action } });
  const financeBody = () => ({ toStatus: 'FINANCED', reason: 'idempotency test', financing: financingPayload() });

  beforeAll(async () => {
    app = await createTestApp();
    rx = new Receivables(app);
    debtorId = (await prisma.user.findUniqueOrThrow({ where: { email: DEMO.debtor1 } })).debtorId!;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('1. create sent twice with one key: same 201 body, one CREATED row, no DUPLICATE_REJECTED row', async () => {
    const key = randomUUID();
    const body = newInvoice(debtorId);
    const first = await post(DEMO.originator1, '/receivables', body, key);
    const retry = await post(DEMO.originator1, '/receivables', body, key);
    expect([first.status, retry.status]).toEqual([201, 201]);
    expect(retry.body).toEqual(first.body);
    expect(await audits(first.body.id, AuditAction.CREATED)).toBe(1);
    expect(await audits(first.body.id, AuditAction.DUPLICATE_REJECTED)).toBe(0);
  });

  it('2. create, two concurrent calls with one key: both 201, same id', async () => {
    const key = randomUUID();
    const body = newInvoice(debtorId);
    await tokenFor(app, DEMO.originator1); // log in first, so both calls race on the claim only
    const [a, b] = await Promise.all([
      post(DEMO.originator1, '/receivables', body, key),
      post(DEMO.originator1, '/receivables', body, key),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).toBe(b.body.id);
  });

  it('3. the same key with a different body is 422', async () => {
    const key = randomUUID();
    expect((await post(DEMO.originator1, '/receivables', newInvoice(debtorId), key)).status).toBe(201);
    const res = await post(DEMO.originator1, '/receivables', newInvoice(debtorId), key);
    expect(res.status).toBe(422);
    expectErrorShape(res.body, 422);
  });

  it('4. keys are per user: two users with one key string get two receivables', async () => {
    const key = randomUUID();
    const a = await post(DEMO.originator1, '/receivables', newInvoice(debtorId), key);
    const b = await post(DEMO.originator2, '/receivables', newInvoice(debtorId), key);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).not.toBe(b.body.id);
  });

  it('5. documents sent twice with one key: same body, one document row', async () => {
    const id = await rx.createDraft(debtorId);
    const key = randomUUID();
    const doc = newDocument();
    const first = await post(DEMO.originator1, `/receivables/${id}/documents`, doc, key);
    const retry = await post(DEMO.originator1, `/receivables/${id}/documents`, doc, key);
    expect(first.status).toBe(201);
    expect(retry.body).toEqual(first.body);
    expect(await prisma.documentReference.count({ where: { receivableId: id } })).toBe(1);
  });

  it('6. documents sent twice with no key: two rows (behaviour unchanged)', async () => {
    const id = await rx.createDraft(debtorId);
    const doc = newDocument();
    await post(DEMO.originator1, `/receivables/${id}/documents`, doc);
    await post(DEMO.originator1, `/receivables/${id}/documents`, doc);
    expect(await prisma.documentReference.count({ where: { receivableId: id } })).toBe(2);
  });

  it('7. verifications sent twice with one key: one row, one VERIFICATION_ADDED row', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'UNDER_VERIFICATION');
    const key = randomUUID();
    const body = { outcome: 'PASSED', findings: 'Checked against the debtor ledger' };
    const first = await post(DEMO.admin, `/receivables/${id}/verifications`, body, key);
    const retry = await post(DEMO.admin, `/receivables/${id}/verifications`, body, key);
    expect(first.status).toBe(201);
    expect(retry.body).toEqual(first.body);
    expect(await prisma.verification.count({ where: { receivableId: id } })).toBe(1);
    expect(await audits(id, AuditAction.VERIFICATION_ADDED)).toBe(1);
  });

  it('8. APPROVED → FINANCED sent twice with one key: both 200, one financing row', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'APPROVED');
    const key = randomUUID();
    const body = financeBody();
    const first = await post(DEMO.partner1, `/receivables/${id}/transitions`, body, key);
    const retry = await post(DEMO.partner1, `/receivables/${id}/transitions`, body, key);
    expect([first.status, retry.status]).toEqual([200, 200]);
    expect(retry.body).toEqual(first.body);
    expect(await prisma.financing.count({ where: { receivableId: id } })).toBe(1);
    expect(await audits(id, AuditAction.FINANCING_RECORDED)).toBe(1);
  });

  it('9. APPROVED → FINANCED, two concurrent calls with one key: both 200, one financing row', async () => {
    const id = await rx.createDraft(debtorId);
    await rx.advanceTo(id, 'APPROVED');
    const key = randomUUID();
    const body = financeBody();
    await tokenFor(app, DEMO.partner1);
    const [a, b] = await Promise.all([
      post(DEMO.partner1, `/receivables/${id}/transitions`, body, key),
      post(DEMO.partner1, `/receivables/${id}/transitions`, body, key),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.body).toEqual(a.body);
    expect(await prisma.financing.count({ where: { receivableId: id } })).toBe(1);
  });

  it('10. a failed request stores nothing: DRAFT → FINANCED twice is two 409s and no key row', async () => {
    const id = await rx.createDraft(debtorId);
    const key = randomUUID();
    const body = financeBody();
    expect((await post(DEMO.originator1, `/receivables/${id}/transitions`, body, key)).status).toBe(409);
    expect((await post(DEMO.originator1, `/receivables/${id}/transitions`, body, key)).status).toBe(409);
    expect(await prisma.idempotencyKey.count({ where: { key } })).toBe(0);
  });

  it('11. a claim that rolls back hands the key to the waiting request', async () => {
    const userId = (await prisma.user.findUniqueOrThrow({ where: { email: DEMO.originator1 } })).id;
    const key = randomUUID();
    await tokenFor(app, DEMO.originator1);
    let claimed!: () => void;
    let release!: () => void;
    const isClaimed = new Promise<void>((r) => (claimed = r));
    const held = prisma
      .$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO idempotency_key (id, user_id, key, request_hash)
          VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${key}, ${'0'.repeat(64)})`;
        claimed();
        await new Promise<void>((r) => (release = r));
        throw new Error('roll back the test claim');
      })
      .catch(() => undefined);
    await isClaimed;
    const call = post(DEMO.originator1, '/receivables', newInvoice(debtorId), key);
    // Wait until the API's INSERT is blocked on our uncommitted key, so the hand-off is really tested.
    const waiting = async () =>
      (await prisma.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND query LIKE '%INSERT INTO idempotency_key%'`)[0].n > 0n;
    for (let i = 0; i < 50 && !(await waiting()); i++) await new Promise((r) => setTimeout(r, 100));
    expect(await waiting()).toBe(true);
    release();
    await held;
    expect((await call).status).toBe(201);
  });

  it.each([
    ['empty', ''],
    ['256 characters', 'a'.repeat(256)],
    ['containing a space', 'has space'],
  ])('12. an invalid key (%s) is 400', async (_, key) => {
    const res = await post(DEMO.originator1, '/receivables', newInvoice(debtorId), key);
    expect(res.status).toBe(400);
    expectErrorShape(res.body, 400);
  });

  it('13. a 255-character key is accepted', async () => {
    expect((await post(DEMO.originator1, '/receivables', newInvoice(debtorId), 'k'.repeat(255))).status).toBe(201);
  });
});
