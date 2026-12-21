import { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, SecurityEventType } from '@prisma/client';
import request from 'supertest';
import { createDebtor, uniq } from './helpers/factories';
import { createTestApp } from './helpers/app';
import { bearer, DEMO, expectErrorShape, tokenFor } from './helpers/auth';

describe('Auth, roles and users (Step 3)', () => {
  let app: NestExpressApplication;
  const prisma = new PrismaClient();
  const api = () => request(app.getHttpServer());

  /** The newest security event matching the filter, written during this test. */
  const lastEvent = (type: SecurityEventType, since: Date, extra: object = {}) =>
    prisma.securityEvent.findFirst({ where: { type, createdAt: { gte: since }, ...extra }, orderBy: { createdAt: 'desc' } });

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('serves /health without a token', async () => {
    await api().get('/api/v1/health').expect(200, { status: 'ok' });
  });

  describe('POST /auth/login', () => {
    it('returns a Bearer token and the user without its password hash', async () => {
      const res = await api().post('/api/v1/auth/login').send({ email: DEMO.admin, password: process.env.SEED_PASSWORD }).expect(200);
      expect(res.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900, user: { email: DEMO.admin, role: 'ADMIN' } });
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    });

    it('accepts the email in any case', async () => {
      await api().post('/api/v1/auth/login').send({ email: 'ADMIN@Demo.Local', password: process.env.SEED_PASSWORD }).expect(200);
    });

    it('rejects a wrong password with 401 and logs LOGIN_FAILED', async () => {
      const since = new Date();
      const res = await api().post('/api/v1/auth/login').send({ email: DEMO.originator1, password: 'wrong-password-123' }).expect(401);
      expectErrorShape(res.body, 401);
      expect(res.body.message).toBe('Invalid email or password');
      await expect(lastEvent(SecurityEventType.LOGIN_FAILED, since, { email: DEMO.originator1 })).resolves.toMatchObject({
        method: 'POST',
        path: '/api/v1/auth/login',
      });
    });

    it('gives an unknown email the same response as a wrong password', async () => {
      const since = new Date();
      const email = `nobody.${uniq().toLowerCase()}@demo.local`;
      const res = await api().post('/api/v1/auth/login').send({ email, password: 'whatever-123456' }).expect(401);
      expect(res.body.message).toBe('Invalid email or password');
      await expect(lastEvent(SecurityEventType.LOGIN_FAILED, since, { email })).resolves.not.toBeNull();
    });

    it('rejects an invalid body with 400 and field details, and logs no security event', async () => {
      const since = new Date();
      const res = await api().post('/api/v1/auth/login').send({ email: 'not-an-email' }).expect(400);
      expectErrorShape(res.body, 400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'email' }), expect.objectContaining({ field: 'password' })]),
      );
      await expect(prisma.securityEvent.count({ where: { createdAt: { gte: since }, path: '/api/v1/auth/login' } })).resolves.toBe(0);
    });
  });

  describe('token checks', () => {
    it('returns the current user from /auth/me', async () => {
      const token = await tokenFor(app, DEMO.originator1);
      const res = await api().get('/api/v1/auth/me').set(bearer(token)).expect(200);
      expect(res.body).toMatchObject({ email: DEMO.originator1, role: 'ORIGINATOR', originatorId: expect.any(String) });
      expect(res.body).not.toHaveProperty('passwordHash');
    });

    it('rejects a missing token with 401 and logs TOKEN_INVALID', async () => {
      const since = new Date();
      const res = await api().get('/api/v1/auth/me').expect(401);
      expectErrorShape(res.body, 401);
      expect(res.body.message).toBe('Authentication required');
      await expect(lastEvent(SecurityEventType.TOKEN_INVALID, since, { path: '/api/v1/auth/me' })).resolves.not.toBeNull();
    });

    it('rejects a malformed token with 401 and logs TOKEN_INVALID', async () => {
      const since = new Date();
      const res = await api().get('/api/v1/auth/me').set(bearer('not.a.jwt')).expect(401);
      expect(res.body.message).toBe('Invalid or expired token');
      await expect(lastEvent(SecurityEventType.TOKEN_INVALID, since, { path: '/api/v1/auth/me' })).resolves.not.toBeNull();
    });

    it('stops accepting the token of a user who has been deactivated', async () => {
      const admin = await tokenFor(app, DEMO.admin);
      const email = `temp.${uniq().toLowerCase()}@demo.local`;
      const password = 'a-temporary-password';
      await api().post('/api/v1/users').set(bearer(admin)).send({ email, password, role: 'ADMIN' }).expect(201);
      const token = (await api().post('/api/v1/auth/login').send({ email, password }).expect(200)).body.accessToken;
      await prisma.user.update({ where: { email }, data: { isActive: false } });
      await api().get('/api/v1/auth/me').set(bearer(token)).expect(401);
    });
  });

  describe('POST /users (ADMIN only)', () => {
    it('rejects a non-admin with 403 and logs ROLE_DENIED', async () => {
      const since = new Date();
      const token = await tokenFor(app, DEMO.originator1);
      const res = await api()
        .post('/api/v1/users')
        .set(bearer(token))
        .send({ email: `x.${uniq().toLowerCase()}@demo.local`, password: 'long-enough-password', role: 'ADMIN' })
        .expect(403);
      expectErrorShape(res.body, 403);
      await expect(lastEvent(SecurityEventType.ROLE_DENIED, since, { email: DEMO.originator1 })).resolves.toMatchObject({
        path: '/api/v1/users',
        userId: expect.any(String),
      });
    });

    it('rejects an invalid body with 400 and field-level details', async () => {
      const token = await tokenFor(app, DEMO.admin);
      const res = await api().post('/api/v1/users').set(bearer(token)).send({ email: 'bad', password: 'short', role: 'KING' }).expect(400);
      expectErrorShape(res.body, 400);
      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['email', 'password', 'role']));
    });

    it('creates a user linked to its organisation, audits it without the password, and lets it log in', async () => {
      const token = await tokenFor(app, DEMO.admin);
      const debtor = await createDebtor(prisma);
      const email = `new.${uniq().toLowerCase()}@demo.local`;
      const password = 'a-brand-new-password';

      const res = await api()
        .post('/api/v1/users')
        .set(bearer(token))
        .send({ email: email.toUpperCase(), password, role: 'DEBTOR', organisationId: debtor.id })
        .expect(201);
      expect(res.body).toMatchObject({ email, role: 'DEBTOR', debtorId: debtor.id, originatorId: null });
      expect(res.body).not.toHaveProperty('passwordHash');

      const audit = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'User', entityId: res.body.id, action: 'CREATED' } });
      expect(audit.actorRole).toBe('ADMIN');
      expect(JSON.stringify(audit.changes)).not.toMatch(/password|\$2[aby]\$/i);

      await api().post('/api/v1/auth/login').send({ email, password }).expect(200);
    });

    it('rejects a duplicate email with 409', async () => {
      const token = await tokenFor(app, DEMO.admin);
      const res = await api()
        .post('/api/v1/users')
        .set(bearer(token))
        .send({ email: DEMO.originator2, password: 'long-enough-password', role: 'ADMIN' })
        .expect(409);
      expectErrorShape(res.body, 409);
    });

    it('rejects an organisation that does not match the role with 400', async () => {
      const token = await tokenFor(app, DEMO.admin);
      const debtor = await createDebtor(prisma);
      const res = await api()
        .post('/api/v1/users')
        .set(bearer(token))
        .send({ email: `o.${uniq().toLowerCase()}@demo.local`, password: 'long-enough-password', role: 'ORIGINATOR', organisationId: debtor.id })
        .expect(400);
      expect(res.body.details).toEqual([expect.objectContaining({ field: 'organisationId' })]);
    });

    it('rejects an ADMIN with an organisation with 400', async () => {
      const token = await tokenFor(app, DEMO.admin);
      const debtor = await createDebtor(prisma);
      await api()
        .post('/api/v1/users')
        .set(bearer(token))
        .send({ email: `a.${uniq().toLowerCase()}@demo.local`, password: 'long-enough-password', role: 'ADMIN', organisationId: debtor.id })
        .expect(400);
    });
  });
});
