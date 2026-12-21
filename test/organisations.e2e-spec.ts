import { NestExpressApplication } from '@nestjs/platform-express';
import { AuditAction, PrismaClient, SecurityEventType } from '@prisma/client';
import request from 'supertest';
import { createDebtor, uniq } from './helpers/factories';
import { createTestApp } from './helpers/app';
import { bearer, DEMO, expectErrorShape, tokenFor } from './helpers/auth';

type Who = 'admin' | 'originator1' | 'originator2' | 'debtor1' | 'debtor2' | 'partner1';

describe('Originators and debtors (Step 4)', () => {
  let app: NestExpressApplication;
  const prisma = new PrismaClient();
  const api = () => request(app.getHttpServer());
  const ids = { originator1: '', debtor1: '' };
  const emails: Record<Who, string> = { ...DEMO, debtor2: `debtor2.${uniq().toLowerCase()}@test.local` };
  const as = async (who: Who) => bearer(await tokenFor(app, emails[who]));

  const newParty = () => ({
    companyName: `Co ${uniq()}`,
    registrationNumber: `RC-${uniq()}`,
    country: 'NG',
    contactName: 'Ada Obi',
    contactEmail: `ada.${uniq().toLowerCase()}@test.local`,
  });
  const contactPatch = () => ({ contactPhone: `+23480${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}` });

  beforeAll(async () => {
    app = await createTestApp();
    const me = async (who: Who) => (await api().get('/api/v1/auth/me').set(await as(who)).expect(200)).body;
    ids.originator1 = (await me('originator1')).originatorId;
    ids.debtor1 = (await me('debtor1')).debtorId;

    // A second debtor user, to prove one debtor cannot read or change another.
    const otherDebtor = await createDebtor(prisma);
    await api()
      .post('/api/v1/users')
      .set(await as('admin'))
      .send({ email: emails.debtor2, password: process.env.SEED_PASSWORD, role: 'DEBTOR', organisationId: otherDebtor.id })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  // §9 role table: listed roles get 2xx, unlisted or non-owning roles get 403.
  type Row = {
    method: 'get' | 'post' | 'patch';
    label: string;
    path: () => string;
    body?: () => object;
    expect: Partial<Record<Who, number>>;
  };
  const ROWS: Row[] = [
    { method: 'post', label: '/originators', path: () => '/originators', body: newParty,
      expect: { admin: 201, originator1: 403, debtor1: 403, partner1: 403 } },
    { method: 'get', label: '/originators', path: () => '/originators',
      expect: { admin: 200, originator1: 403, debtor1: 403, partner1: 403 } },
    { method: 'get', label: '/originators/:own', path: () => `/originators/${ids.originator1}`,
      expect: { admin: 200, originator1: 200, originator2: 403, debtor1: 403, partner1: 403 } },
    { method: 'patch', label: '/originators/:own', path: () => `/originators/${ids.originator1}`, body: contactPatch,
      expect: { admin: 200, originator1: 200, originator2: 403, debtor1: 403, partner1: 403 } },
    { method: 'post', label: '/debtors', path: () => '/debtors', body: newParty,
      expect: { admin: 201, originator1: 403, debtor1: 403, partner1: 403 } },
    { method: 'get', label: '/debtors', path: () => '/debtors',
      expect: { admin: 200, originator1: 200, debtor1: 403, partner1: 403 } },
    { method: 'get', label: '/debtors/:own', path: () => `/debtors/${ids.debtor1}`,
      expect: { admin: 200, originator1: 200, debtor1: 200, debtor2: 403, partner1: 403 } },
    { method: 'patch', label: '/debtors/:own', path: () => `/debtors/${ids.debtor1}`, body: contactPatch,
      expect: { admin: 200, debtor1: 200, debtor2: 403, originator1: 403, partner1: 403 } },
  ];

  const cases = ROWS.flatMap((r) =>
    Object.entries(r.expect).map(([who, status]) => ({ ...r, who: who as Who, status: status as number })),
  );

  it.each(cases)('$method $label as $who → $status', async ({ method, path, body, who, status }) => {
    const req = api()[method](`/api/v1${path()}`).set(await as(who));
    const res = await (body ? req.send(body()) : req);
    expect(res.status).toBe(status);
    if (status === 403) expectErrorShape(res.body, 403);
  });

  it('records ACCESS_DENIED with the entity when an originator reads another originator', async () => {
    const since = new Date();
    await api().get(`/api/v1/originators/${ids.originator1}`).set(await as('originator2')).expect(403);
    const event = await prisma.securityEvent.findFirst({
      where: {
        type: SecurityEventType.ACCESS_DENIED,
        createdAt: { gte: since },
        details: { path: ['entityId'], equals: ids.originator1 },
      },
    });
    expect(event?.details).toMatchObject({ entity: 'Originator' });
  });

  it('PATCH writes old and new values of the changed fields only to audit_log', async () => {
    const created = (await api().post('/api/v1/originators').set(await as('admin')).send(newParty()).expect(201)).body;
    await api()
      .patch(`/api/v1/originators/${created.id}`)
      .set(await as('admin'))
      .send({ contactName: 'New Name', country: 'NG' }) // country unchanged
      .expect(200);

    const row = await prisma.auditLog.findFirstOrThrow({ where: { entityId: created.id, action: AuditAction.UPDATED } });
    expect(row.changes).toEqual({ contactName: { old: 'Ada Obi', new: 'New Name' } });
    expect(row).toMatchObject({ entity: 'Originator', actorRole: 'ADMIN' });
  });

  it('a PATCH that changes nothing writes no audit row', async () => {
    const created = (await api().post('/api/v1/debtors').set(await as('admin')).send(newParty()).expect(201)).body;
    await api().patch(`/api/v1/debtors/${created.id}`).set(await as('admin')).send({ country: 'NG' }).expect(200);
    expect(await prisma.auditLog.count({ where: { entityId: created.id, action: AuditAction.UPDATED } })).toBe(0);
  });

  it('an owner may not change non-contact fields: 403, event lists the fields, nothing saved', async () => {
    const since = new Date();
    const before = await prisma.originator.findUniqueOrThrow({ where: { id: ids.originator1 } });
    const res = await api()
      .patch(`/api/v1/originators/${ids.originator1}`)
      .set(await as('originator1'))
      .send({ companyName: 'Renamed Ltd', contactName: 'X' })
      .expect(403);
    expectErrorShape(res.body, 403);
    const event = await prisma.securityEvent.findFirst({
      where: {
        type: SecurityEventType.ACCESS_DENIED,
        createdAt: { gte: since },
        details: { path: ['entityId'], equals: ids.originator1 },
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(event?.details).toMatchObject({ fields: ['companyName'] });
    expect(await prisma.originator.findUniqueOrThrow({ where: { id: ids.originator1 } })).toEqual(before);
  });

  it('an owner may re-send unchanged non-contact fields alongside a contact change', async () => {
    const current = await prisma.originator.findUniqueOrThrow({ where: { id: ids.originator1 } });
    const res = await api()
      .patch(`/api/v1/originators/${ids.originator1}`)
      .set(await as('originator1'))
      .send({ companyName: current.companyName, country: current.country, contactName: `Owner ${uniq()}` })
      .expect(200);
    expect(res.body.companyName).toBe(current.companyName);
  });

  it.each(['originators', 'debtors'])('duplicate (registrationNumber, country) on %s → 409, case-insensitive', async (path) => {
    const party = newParty();
    await api().post(`/api/v1/${path}`).set(await as('admin')).send(party).expect(201);
    const res = await api()
      .post(`/api/v1/${path}`)
      .set(await as('admin'))
      .send({ ...newParty(), registrationNumber: ` ${party.registrationNumber.toLowerCase()} `, country: 'ng' })
      .expect(409);
    expectErrorShape(res.body, 409);
    expect(res.body.details).toEqual([{ field: 'registrationNumber', message: expect.any(String) }]);
  });

  it('rejects invalid input with field messages and saves nothing', async () => {
    const party = { ...newParty(), country: 'XX', contactEmail: 'not-an-email', contactPhone: '0801' };
    const res = await api().post('/api/v1/debtors').set(await as('admin')).send(party).expect(400);
    expectErrorShape(res.body, 400);
    expect(res.body.details.map((d: { field: string }) => d.field).sort()).toEqual(['contactEmail', 'contactPhone', 'country']);
    expect(await prisma.debtor.count({ where: { companyName: party.companyName } })).toBe(0);
  });

  it('PATCH rejects null for a required field but allows clearing contactPhone', async () => {
    const created = (
      await api().post('/api/v1/debtors').set(await as('admin')).send({ ...newParty(), contactPhone: '+2348012345678' }).expect(201)
    ).body;
    await api().patch(`/api/v1/debtors/${created.id}`).set(await as('admin')).send({ companyName: null }).expect(400);
    const res = await api().patch(`/api/v1/debtors/${created.id}`).set(await as('admin')).send({ contactPhone: null }).expect(200);
    expect(res.body.contactPhone).toBeNull();
  });

  it('lists with pagination', async () => {
    const res = await api().get('/api/v1/debtors?page=1&pageSize=2').set(await as('admin')).expect(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 2, total: expect.any(Number) });
    expect(res.body.items.length).toBeLessThanOrEqual(2);
    await api().get('/api/v1/debtors?pageSize=101').set(await as('admin')).expect(400);
    await api().get('/api/v1/debtors?page=10001').set(await as('admin')).expect(400);
  });

  it('admin gets 404 for an unknown id; a malformed id gets 400', async () => {
    await api().get('/api/v1/originators/00000000-0000-4000-8000-000000000000').set(await as('admin')).expect(404);
    await api().get('/api/v1/originators/not-a-uuid').set(await as('admin')).expect(400);
  });
});
