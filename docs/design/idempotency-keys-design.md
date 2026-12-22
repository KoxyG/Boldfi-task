# Idempotency keys for receivable writes

| | |
|---|---|
| Status | Implemented in `feat/idempotency-keys` (2026-12-22). Revised after an EGM design review (stages 5–9); review reports not kept in the repo |
| Extends | [Receivables module design](receivables-module-design.md) |
| Branch | `feat/idempotency-keys` |

## 1. Problem

A client that times out cannot tell whether its write happened, so it retries. Today a retry of a
request that already succeeded behaves like this:

| Endpoint | Retry after a success |
|---|---|
| `POST /receivables` | 409 duplicate, **and a `DUPLICATE_REJECTED` audit row** |
| `POST /receivables/:id/transitions` | 409, because the status has already moved |
| `POST /receivables/:id/documents` | a second document row and a second `DOCUMENT_ADDED` audit row |
| `POST /receivables/:id/verifications` | a second verification row and a second `VERIFICATION_ADDED` audit row |

The create row is the main reason for this design. A retried create is caught as a hard duplicate
(module design §6): the write rolls back, and `rejectingDuplicates` then writes a
`DUPLICATE_REJECTED` row on a separate connection so the rejection survives the rollback. A network
timeout is therefore recorded in the audit trail as an attempt to submit the same invoice twice
(brief Task 5, Scenario A). The audit trail is the module's evidence (brief Task 3), so a false
entry there is a defect, not a client inconvenience. A unique key on the table cannot fix it: the
unique key is what produces the false entry.

The other rows matter less. No endpoint can move money twice: financing and settlement are unique
per receivable, and every write to an existing receivable runs under `SELECT ... FOR UPDATE`. For
transitions the gain is that the client gets its original success response instead of a 409. For
documents and verifications the gain is no duplicate rows; both tables are insert-only (module
design §7), so a duplicate can never be removed.

Who retries: today the Postman collection and the E2E suite; next, the partner system clients in
architecture §6. Building this now costs one table and a helper, and stops false audit entries
before any machine client exists.

## 2. Goals and non-goals

Goals:

- A retry with the same key and the same request returns the first success response, with the
  same status code, and writes no rows.
- Two concurrent requests with the same key produce one write.
- A key reused with a different request is rejected.
- No change for clients that send no key.

Non-goals:

- Replaying error responses. Only successes are stored.
- `PATCH /receivables/:id`. An identical repeat changes nothing and writes no audit row (`update`
  skips the audit when no field changed). It gets 409 if the receivable has left DRAFT meanwhile,
  which is accepted.
- Inbound webhooks. They are keyed on the provider event id (module design §10) and are not built.
- Key expiry and a purge job (§7).

## 3. API

- Header: `Idempotency-Key`, optional. Valid: 1–255 characters, each in `0x21`–`0x7E` (visible
  ASCII, no space). Anything else, including an empty value, is 400 in the standard error format
  (module design §9), with `details` naming `Idempotency-Key`.
- Accepted on `POST /receivables`, `POST /receivables/:id/documents`,
  `POST /receivables/:id/verifications` and `POST /receivables/:id/transitions`. Verifications are
  included so all four write endpoints behave the same. Other endpoints ignore the header.
- A key is scoped to the authenticated user. Two users may use the same key string.
- Fingerprint: SHA-256 of the request path without the query string (as received, including
  `/api/v1`) and the raw request body as canonical JSON: object keys sorted at every level, array
  order kept, no whitespace. The raw body is used, before validation strips unknown fields, so a
  retry must resend the same body. The method is not included: all four endpoints are `POST`.

| Case | Response |
|---|---|
| No header | Unchanged behaviour |
| Invalid header | 400 |
| New key | Runs the request; on success stores the response |
| Known key, same fingerprint | The stored response, same status code; no rows written |
| Known key, different fingerprint | 422 `Idempotency-Key was already used with a different request` |
| Same key in another request that has not finished | Waits for it. If it committed: one of the two rows above. If it rolled back: handled as a new key. The wait is bounded (§5.2) |
| The first attempt failed (4xx/5xx) | Nothing was stored; the retry runs again |

This follows the IETF HTTPAPI draft "The Idempotency-Key HTTP Header Field" (same header, 422 for a
reused key with a different request, successes only), with one difference: the draft answers 409
for a key still in flight, and this design waits instead, because Postgres provides the wait.

Check order (module design §5 defines each code): 401 → 403 ROLE_DENIED (route guard) → 400 (body,
then header) → replay or 422 → 404 → 403 ACCESS_DENIED → 409. For transitions, the target-specific
ROLE_DENIED and ACCESS_DENIED checks run inside the lock, after the claim; a failure there rolls the
claim back, so the order has no visible effect.

## 4. Data model

New table `idempotency_key`:

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | Set by the application (the claim is raw SQL, and Prisma's `uuid()` default is client-side) |
| `user_id` | uuid FK → `app_user`, `ON DELETE RESTRICT` | Matches every other user FK; the API deletes no users |
| `key` | varchar(255) | |
| `request_hash` | char(64) | Hex SHA-256 |
| `response` | jsonb, nullable | NULL only inside the transaction that claimed the key |
| `created_at` | timestamptz, default now() | Not indexed until a purge job exists |

`UNIQUE (user_id, key)` named `idempotency_key_user_key`. No append-only triggers: the table holds
neither audit nor financial data.

## 5. Mechanism

The key is claimed in the same database transaction as the write, as its first statement:

1. `INSERT INTO idempotency_key (id, user_id, key, request_hash) VALUES (...) ON CONFLICT (user_id, key) DO NOTHING RETURNING id`.
2. If a row came back, the key is claimed: run the write as today, store the response in that row,
   commit. The write and the stored response commit or roll back together.
3. If no row came back, read the stored row in a new statement: same fingerprint → return its
   `response`; different → 422. A NULL `response` here would mean a bug, and is a 500.

### 5.1 Concurrency

When another transaction holds an uncommitted row with the same key, Postgres makes the
`INSERT ... ON CONFLICT` wait until that transaction ends. If it committed, step 3 replays it. If it
rolled back, the insert succeeds and step 2 runs.

This depends on READ COMMITTED, the Postgres default, which every write transaction in the codebase
uses (none sets `isolationLevel`; only the DRR read uses REPEATABLE READ). Under a stricter level the
same sequence fails with a serialization error (`40001`), and step 3 could not see the committed
row. The claiming transactions therefore must stay at READ COMMITTED.

Each transaction takes at most one key lock and then one receivable lock, always in that order, so
two keyed requests cannot deadlock each other.

### 5.2 Bounds on the wait

The wait is bounded by the calling transaction's timeout: Prisma's default 5 s on create, and
`timeout: 10_000` in `withLockedReceivable`. A waiter that runs out gets a 500; its next retry finds
the committed key and replays. While waiting it holds one pooled connection. This is accepted (§7).

### 5.3 Ordering and flow

The claim must come before the receivable lock. If the lock came first, a retry would wait on the
lock, see the status already moved, and return 409 instead of the replay.

1. A parameter decorator on each of the four handlers reads the header, validates it, and computes
   the fingerprint from the request. It returns `{ userId, key, requestHash }`, or `undefined` when
   the header is absent.
2. The handler passes that value to its service method.
3. `withLockedReceivable`, which opens the transaction, locks the receivable and runs the write for
   documents, verifications and transitions, runs the claim before its lock.
4. `create` has no receivable to lock. It runs the claim as the first statement of its own
   transaction. That transaction sits inside `rejectingDuplicates`, so a real duplicate still rolls
   back (taking the claim with it) and still gets its `DUPLICATE_REJECTED` row. A replay returns
   from inside the transaction before the duplicate check runs, so a keyed retry writes no
   `DUPLICATE_REJECTED` row.

### 5.4 Stored response

The value the service returns, serialised to JSON. Nest serialises the live response the same way,
and the app has no response interceptor, so a replay body has the same JSON value as the first.
Key order can differ, because `jsonb` does not keep it. The status code is fixed per handler, so a
replay returns the same code.

## 6. Alternatives considered

- **Interceptor with its own transaction.** Claims the key, runs the handler, stores the response.
  The write and the stored response would be in separate transactions; a crash between them leaves
  a key with no response, which needs an "in progress" state and a timeout. Rejected: a lost
  response on a financing or settlement call is the case this design exists to prevent.
- **Interceptor with an ambient transaction** (AsyncLocalStorage). Keeps one transaction and puts the
  logic in one place. Rejected for four endpoints: it adds a dependency, makes the transaction
  boundary implicit, puts the whole handler under the timeout, and `rejectingDuplicates` must still
  write outside it.
- **Natural unique keys only** (`(receivable_id, sha256)` on documents, a client request id on
  verifications). Stops duplicate rows, but still answers a retried create with 409 and a false
  `DUPLICATE_REJECTED` row, and needs a rule per table. Rejected.
- **Required header on financing and settlement calls.** Every retry of those calls would be
  deduplicated, not only those from clients that opt in. It breaks existing clients, tests and the
  Postman collection. Deferred; can be made required later per endpoint.

## 7. Risks and limitations

| Item | Decision |
|---|---|
| Keys never expire, and the table grows | Accepted for the prototype. Production: expire after 24 h with a purge job (and index `created_at` then). After expiry a late retry runs again, so duplicates can come back; choose then between a longer window and a tombstone |
| A waiter can time out (§5.2) and holds a connection while it waits | Accepted: its retry replays. Revisit with a short `lock_timeout` and a 409 if a machine client retries aggressively |
| A replay does not re-check access | Accepted: it only returns what the same user already received for the same path and body |
| Stored ADMIN responses include ADMIN-only fields (`possibleDuplicate`, `duplicateOfId`) | Accepted: the table has no read API. Any future export must exclude `response` |
| No response header marks a replay | Accepted: a client cannot tell a replay from a first success |
| A user who has sent a key cannot be deleted (`RESTRICT`) | Accepted: the API deletes no users |

## 8. Tests

E2E, in `test/idempotency.e2e-spec.ts`, with raw supertest calls that set the header. Results are
checked with `toEqual` (same JSON value) and row counts through `PrismaClient`.

| # | Case | Expect |
|---|---|---|
| 1 | Create, sent twice with one key | Both 201, same body; one `CREATED` row; no `DUPLICATE_REJECTED` row |
| 2 | Create, two concurrent calls (`Promise.all`) with one key | Both 201, same id |
| 3 | Create, same key with a different body | 422, standard error shape |
| 4 | Create, same key from two users | Two receivables |
| 5 | Documents, sent twice with one key | Same body; one document row |
| 6 | Documents, sent twice with no key | Two document rows (behaviour unchanged) |
| 7 | Verifications, sent twice with one key | Same body; one verification row; one `VERIFICATION_ADDED` row |
| 8 | Transition APPROVED to FINANCED, sent twice with one key | Both 200, same body; one `financing` row; one `FINANCING_RECORDED` row |
| 9 | Transition APPROVED to FINANCED, two concurrent calls with one key | Both 200, same body; one `financing` row |
| 10 | A transition the current status does not allow (DRAFT to FINANCED), sent twice with one key | Two 409s; no `idempotency_key` row |
| 11 | A test transaction claims the key, waits 500 ms and rolls back, while the API call with that key runs | The API call waits, then returns 201 |
| 12 | Invalid keys: empty, 256 characters, containing a space | 400, standard error shape; 255 characters accepted |

Unit tests, in `src/idempotency/idempotency.spec.ts`: nested key order does not change the hash;
array order does; the query string is not included; header length 0, 1, 255 and 256; characters
`0x20` and `0x7F` rejected; an absent header gives `undefined`.

## 9. Implementation plan

### 9.1 Files

| File | Action |
|---|---|
| `prisma/schema.prisma` | Modify: add `IdempotencyKey`, and `idempotencyKeys IdempotencyKey[]` on `User` |
| `prisma/migrations/<ts>_idempotency_keys/migration.sql` | Create (generated) |
| `src/idempotency/idempotency.ts` | Create |
| `src/idempotency/idempotency.spec.ts` | Create |
| `src/receivables/locked-write.ts` | Modify |
| `src/receivables/receivables.service.ts` | Modify: `create`, `addDocument` |
| `src/receivables/transitions.service.ts` | Modify: `transition`, `addVerification` |
| `src/receivables/receivables.controller.ts` | Modify: the four POST handlers |
| `test/idempotency.e2e-spec.ts` | Create. Test helpers are unchanged |
| `docs/design/receivables-module-design.md`, `docs/architecture.md`, `README.md`, `docs/postman/receivables.postman_collection.json` | Modify (Step 5) |

### 9.2 Steps

**Step 1. Schema.** Add the model:

```prisma
model IdempotencyKey {
  id          String   @id @db.Uuid
  userId      String   @map("user_id") @db.Uuid
  key         String   @db.VarChar(255)
  requestHash String   @map("request_hash") @db.Char(64)
  response    Json?
  createdAt   DateTime @default(now()) @map("created_at") @db.Timestamptz(6)

  user User @relation(fields: [userId], references: [id], onDelete: Restrict)

  @@unique([userId, key], map: "idempotency_key_user_key")
  @@map("idempotency_key")
}
```

Generate with `npx prisma migrate dev --name idempotency_keys`. Done when
`npx dotenv -e .env.test -- prisma migrate reset --force` applies every migration, including this
one.

**Step 2. Helper.** `src/idempotency/idempotency.ts` exports:

- `type Idempotency = { userId: string; key: string; requestHash: string }`.
- `hashRequest(path: string, body: unknown): string`. SHA-256 hex of `` `${path}\n${canonicalJson(body)}` ``,
  where `canonicalJson` sorts object keys at every level and keeps array order.
- `@IdempotencyHeader()`, a `createParamDecorator`. It reads `Idempotency-Key`. If the header is
  absent it returns `undefined`. If it fails §3 it throws
  `validationError('Idempotency-Key', 'Idempotency-Key must be 1-255 visible ASCII characters')`
  (from `src/common/pipes/validation.factory.ts`). Otherwise it returns
  `{ userId: req.user.id, key, requestHash: hashRequest(req.originalUrl.split('?')[0], req.body) }`.
  The name avoids clashing with the Prisma model type `IdempotencyKey`.
- `@ApiIdempotencyKey()` = `ApiHeader({ name: 'Idempotency-Key', required: false, description })`
  from `@nestjs/swagger`.
- `runIdempotent<T>(tx: Prisma.TransactionClient, idem: Idempotency | undefined, work: () => Promise<T>): Promise<T>`:
  - `idem` undefined: `return work()`.
  - Claim: `` tx.$queryRaw<{ id: string }[]>`INSERT INTO idempotency_key (id, user_id, key, request_hash) VALUES (${randomUUID()}::uuid, ${idem.userId}::uuid, ${idem.key}, ${idem.requestHash}) ON CONFLICT (user_id, key) DO NOTHING RETURNING id` ``,
    with `randomUUID` from `node:crypto`.
  - Claimed: `const result = await work()`, then
    `tx.idempotencyKey.update({ where: { id }, data: { response: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue } })`,
    then `return result`.
  - Not claimed: `tx.idempotencyKey.findUniqueOrThrow({ where: { userId_key: { userId, key } } })`.
    A different `requestHash` throws
    `new UnprocessableEntityException('Idempotency-Key was already used with a different request')`.
    A NULL `response` throws `InternalServerErrorException`. Otherwise `return saved.response as T`.

Done when `npm run build` succeeds and `npm test` passes, including the §8 unit tests.

**Step 3. Wiring.**

- `withLockedReceivable(prisma, id, fn, idem?: Idempotency)`: the transaction body becomes
  `(tx) => runIdempotent(tx, idem, async () => { lock; findUniqueOrThrow; return fn(tx, row); })`.
  Options are unchanged.
- `ReceivablesService.create(dto, actor, idem?: Idempotency)`: the body of `this.prisma.$transaction`
  becomes `(tx) => runIdempotent(tx, idem, async () => { ...today's body... })`, still inside
  `rejectingDuplicates`. `resolveOriginator` and `assertDebtorExists` stay before the transaction.
- `ReceivablesService.addDocument`, `TransitionsService.transition` and
  `TransitionsService.addVerification` gain a trailing `idem?: Idempotency` and pass it as the last
  argument of `withLockedReceivable`.
- `ReceivablesService.update` is unchanged and passes no `idem`.
- The handlers for the four endpoints in §3 add `@ApiIdempotencyKey()` and a trailing
  `@IdempotencyHeader() idem?: Idempotency`, and pass `idem` to the service.

Done when `npm run test:e2e` passes with no new tests added.

**Step 4. Tests.** Add the §8 E2E cases to `test/idempotency.e2e-spec.ts`. Done when
`npm run test:e2e` passes.

**Step 5. Docs.**

- Module design:
  - §4: the `idempotency_key` table.
  - §5: the check order with the header 400 and the 422.
  - §9: a paragraph after the endpoint table naming the header, the four endpoints and this document.
  - §13: keys never expire.
  - §14.2: `src/idempotency/`.
- Architecture:
  - §3: an `idempotency` row (used by `receivables`; depends on `prisma`).
  - §4: the claim as the first step of a write.
- README:
  - "API overview": the header.
  - "Error format": 422.
  - "Tests": the new spec.
  - "Known limitations": keys never expire.
- Postman: add `Idempotency-Key: {{$guid}}` to:
  - "Create receivable (originator1)"
  - "Add document (originator1)"
  - "Record verification PASSED (admin)"
  - the six transition requests in "6 Lifecycle"

  Leave out the "7 Brief scenarios" requests, so scenarios A and B still show their 409s.

Done when each listed section names the header, the 400 and the 422, and the Postman collection
runs end to end twice in a row.
