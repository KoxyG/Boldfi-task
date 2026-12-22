import { createParamDecorator, ExecutionContext, InternalServerErrorException, UnprocessableEntityException } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import type { AuthUser } from '../auth/auth-user';
import { validationError } from '../common/pipes/validation.factory';

/** What a keyed request carries into its write (idempotency design §3). */
export interface Idempotency {
  userId: string;
  key: string;
  requestHash: string;
}

/** The parts of an Express request the header parser reads. */
export interface KeyedRequest {
  header(name: string): string | undefined;
  originalUrl: string;
  body: unknown;
  user: Pick<AuthUser, 'id'>;
}

const HEADER = 'Idempotency-Key';
const KEY_FORMAT = /^[\x21-\x7E]{1,255}$/;

/** Object keys sorted at every level; array order kept; no whitespace. */
function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v !== null && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sort(o[k])]));
    }
    return v;
  };
  return JSON.stringify(sort(value ?? null));
}

/** SHA-256 hex of the path (no query string) and the raw body. All keyed endpoints are POST, so the method is left out. */
export const hashRequest = (path: string, body: unknown): string =>
  createHash('sha256').update(`${path}\n${canonicalJson(body)}`).digest('hex');

/** Undefined when the header is absent; 400 when it is not 1-255 visible ASCII characters. */
export function parseIdempotency(req: KeyedRequest): Idempotency | undefined {
  const key = req.header(HEADER);
  if (key === undefined) return undefined;
  if (!KEY_FORMAT.test(key)) throw validationError(HEADER, `${HEADER} must be 1-255 visible ASCII characters`);
  // Routes are lowercase and UUIDs are case-insensitive, so casing and a trailing slash don't make a new request.
  const path = req.originalUrl.split('?')[0].toLowerCase().replace(/\/+$/, '');
  return { userId: req.user.id, key, requestHash: hashRequest(path, req.body) };
}

/** Named to avoid the Prisma model type `IdempotencyKey`. Runs after the guards, so `req.user` is set. */
export const IdempotencyHeader = createParamDecorator((_: unknown, ctx: ExecutionContext) =>
  parseIdempotency(ctx.switchToHttp().getRequest<KeyedRequest>()),
);

export const ApiIdempotencyKey = () =>
  ApiHeader({
    name: HEADER,
    required: false,
    description: 'Retry-safe key. A repeat with the same key and body returns the first success response; a different body is 422.',
  });

/**
 * Must be the first statement of the write's transaction (idempotency design §5). A concurrent request
 * with the same key waits on the unique index until the first commits (then replays) or rolls back
 * (then runs). Relies on READ COMMITTED, the Postgres default.
 */
export async function runIdempotent<T>(
  tx: Prisma.TransactionClient,
  idem: Idempotency | undefined,
  work: () => Promise<T>,
): Promise<T> {
  if (!idem) return work();
  const claimed = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO idempotency_key (id, user_id, key, request_hash)
    VALUES (${randomUUID()}::uuid, ${idem.userId}::uuid, ${idem.key}, ${idem.requestHash})
    ON CONFLICT (user_id, key) DO NOTHING
    RETURNING id`;
  if (claimed.length === 1) {
    const result = await work();
    await tx.idempotencyKey.update({
      where: { id: claimed[0].id },
      data: { response: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue },
    });
    return result;
  }
  const saved = await tx.idempotencyKey.findUniqueOrThrow({
    where: { userId_key: { userId: idem.userId, key: idem.key } },
  });
  if (saved.requestHash !== idem.requestHash) {
    throw new UnprocessableEntityException(`${HEADER} was already used with a different request`);
  }
  if (saved.response === null) throw new InternalServerErrorException('Stored idempotent response is missing');
  return saved.response as unknown as T;
}
