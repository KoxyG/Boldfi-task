import { INestApplication } from '@nestjs/common';
import request from 'supertest';

export const DEMO = {
  admin: 'admin@demo.local',
  originator1: 'originator1@demo.local',
  originator2: 'originator2@demo.local',
  debtor1: 'debtor1@demo.local',
  partner1: 'partner1@demo.local',
  partner2: 'partner2@demo.local',
} as const;

const tokens = new Map<string, string>(); // one login per user per spec file (Jest isolates modules per file)

export async function tokenFor(
  app: INestApplication,
  email: string,
  password = process.env.SEED_PASSWORD!,
): Promise<string> {
  const cached = tokens.get(email);
  if (cached) return cached;
  const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password }).expect(200);
  tokens.set(email, res.body.accessToken);
  return res.body.accessToken;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Asserts the §9 error shape. */
export function expectErrorShape(body: Record<string, unknown>, statusCode: number): void {
  expect(Object.keys(body).sort()).toEqual(['details', 'error', 'message', 'statusCode']);
  expect(body.statusCode).toBe(statusCode);
  expect(typeof body.error).toBe('string');
  expect(typeof body.message).toBe('string');
}
