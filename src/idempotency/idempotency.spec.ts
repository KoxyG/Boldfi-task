import { BadRequestException } from '@nestjs/common';
import { hashRequest, KeyedRequest, parseIdempotency } from './idempotency';

const req = (key: string | undefined, originalUrl = '/api/v1/receivables', body: unknown = { a: 1 }): KeyedRequest => ({
  header: (name) => (name === 'Idempotency-Key' ? key : undefined),
  originalUrl,
  body,
  user: { id: 'user-1' },
});

describe('hashRequest', () => {
  it('ignores key order at every level', () => {
    expect(hashRequest('/p', { a: 1, b: { x: 1, y: [1, 2] } })).toBe(hashRequest('/p', { b: { y: [1, 2], x: 1 }, a: 1 }));
  });

  it('keeps array order', () => {
    expect(hashRequest('/p', { a: [1, 2] })).not.toBe(hashRequest('/p', { a: [2, 1] }));
  });

  it('includes the path', () => {
    expect(hashRequest('/p', {})).not.toBe(hashRequest('/q', {}));
  });
});

describe('parseIdempotency', () => {
  it('returns undefined when the header is absent', () => {
    expect(parseIdempotency(req(undefined))).toBeUndefined();
  });

  it('returns the user, key and hash', () => {
    expect(parseIdempotency(req('k-1'))).toEqual({ userId: 'user-1', key: 'k-1', requestHash: hashRequest('/api/v1/receivables', { a: 1 }) });
  });

  it('leaves the query string out of the hash', () => {
    expect(parseIdempotency(req('k', '/api/v1/receivables?x=1'))!.requestHash).toBe(parseIdempotency(req('k'))!.requestHash);
  });

  it('ignores path casing and a trailing slash', () => {
    expect(parseIdempotency(req('k', '/api/v1/receivables/ABC-1/'))!.requestHash).toBe(
      parseIdempotency(req('k', '/api/v1/receivables/abc-1'))!.requestHash,
    );
  });

  it.each([['1 character', 'a'], ['255 characters', 'a'.repeat(255)]])('accepts %s', (_, key) => {
    expect(parseIdempotency(req(key))?.key).toBe(key);
  });

  it.each([
    ['empty', ''],
    ['256 characters', 'a'.repeat(256)],
    ['a space (0x20)', 'a b'],
    ['DEL (0x7F)', 'a\x7f'],
  ])('rejects %s with 400', (_, key) => {
    expect(() => parseIdempotency(req(key))).toThrow(BadRequestException);
  });
});
