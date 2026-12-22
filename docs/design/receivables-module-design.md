# Design: Digital Receivables Management Module (prototype)

| | |
|---|---|
| Status | Draft v2, revised after EGM review stages 5–8 |
| Scope | Tasks 2–5 (code) of the BoldFi assessment. Task 1 architecture and Task 6 delivery plan are separate documents (to be written). |
| Requirements | [Assessment brief](../assessment-brief.md) (kept locally, not committed) |
| Branch | `feat/receivables-module` |

## 1. Problem statement
BoldFi connects originators (businesses that issue trade invoices), debtors (businesses that
owe those invoices) and financing partners (banks, credit funds, investors that advance cash
against invoices), with platform administrators running the workflow. Today there is no
system of record for a receivable's lifecycle. Nobody can show, for any invoice, who submitted
it, how it was verified, who financed it, how it was settled, and who changed what and why.
Financing the same invoice twice and unauthorised changes to financial data are the main risks.

## 2. Goals and non-goals
**Goals**
- Create, read and update originators, debtors and receivables through a documented REST API.
- One state machine controls every receivable status change, with per-role permissions and a
  required reason.
- A Digital Receivable Record (DRR) endpoint returns everything known about one receivable.
- An append-only audit log records every change (old and new values, actor, time, reason),
  enforced by the database (§7).
- Server-side validation, one error format, role-based access, ownership checks, and security
  events for denied access and failed logins.
- Automated tests for Scenarios A–D (§11).

**Non-goals**
- Frontend.
- Real document storage. We store references and a hash only.
- Real bank, payment, KYC or debtor-confirmation integrations. Only their integration points
  are designed (§10).
- FX, partial financing, partial settlement, syndication.
- Self-service sign-up. ADMIN provisions all organisations and users (§4).

## 3. Actors and access
Identity and ownership always come from the JWT. For non-ADMIN users, ownership fields in a
request body or query (`originatorId`, `debtorId`, `financingPartnerId`) are ignored. ADMIN
may pass them explicitly.

Visible receivables per role (status sets are explicit because the lifecycle branches):

| Role | Linked to | Receivables visible | DRR / audit history |
|---|---|---|---|
| ORIGINATOR | Originator | own, all statuses | own receivables |
| DEBTOR | Debtor | where it is the debtor, all statuses except DRAFT | no |
| FINANCING_PARTNER | FinancingPartner | all APPROVED, plus any status where `financing.financingPartnerId` = own partner | same set |
| ADMIN | — | all | all |

The receivable resource (`GET /receivables/:id`) never embeds financing, settlement or
recovery data; those appear only in the DRR.

Any access outside these sets returns **403** and writes a `security_event` row. We choose
403 rather than 404: receivable ids are UUIDs, so enumeration risk is negligible, and 403
makes denials explicit in tests and logs.

## 4. Data model
Entities and relationships:
```
Originator 1─* Receivable *─1 Debtor
Receivable 1─* DocumentReference
Receivable 1─* Verification
Receivable 1─0..1 Financing *─1 FinancingPartner
Receivable 1─0..1 Settlement
Receivable 1─* RecoveryAction
User *─0..1 Originator | Debtor | FinancingPartner (exactly one link, none for ADMIN)
User 1─* IdempotencyKey (one saved success response per Idempotency-Key)
AuditLog, SecurityEvent: append-only, reference entities by type + id
```
The full field list lives in `prisma/schema.prisma` (conventions in §14.3), and a Mermaid ER
diagram is kept in `docs/erd.md`.
The rules that matter for the design:

- **Originator:** companyName, registrationNumber, country (ISO 3166-1 alpha-2), contact
  name/email/phone. UNIQUE(registrationNumber, country).
- **Debtor:** same fields, same uniqueness rule. This stops the same company existing twice
  and an invoice getting past the duplicate check through a second debtor record.
- **Receivable:** id (UUID), originatorId, debtorId, invoiceNumber,
  invoiceNumberNormalized, amount, currency, issueDate, dueDate, status, possibleDuplicate,
  duplicateOfId, createdAt, updatedAt.
  - CHECK amount > 0.
  - CHECK dueDate >= issueDate.
  - UNIQUE(originatorId, debtorId, invoiceNumberNormalized).
  - Indexes on (originatorId, status), (debtorId, status), (status), (debtorId, amount, issueDate).
- **Verification:** outcome (PASSED or FAILED), findings (text), verifiedBy, verifiedAt.
  A receivable can have several; the latest one counts.
- **Financing:** financingPartnerId, advanceAmount (> 0, ≤ invoice amount), feeRate (a
  fraction from 0 to 1, e.g. 0.025 = 2.5%, flat for the term), financedAt, reference.
  "Assignment" in this design means: the partner on the Financing row is the party the
  receivable has been assigned to for financing.
- **Settlement:** amountPaid (must equal the invoice amount), paidAt, payerReference.
- **RecoveryAction:** action, notes, createdBy, createdAt.
- **DocumentReference:** type (INVOICE, PURCHASE_ORDER, DELIVERY_NOTE, OTHER), uri, sha256
  (client-supplied, not verified, see §12), uploadedBy.

**Money:** `Decimal(18,2)`. Input and output are decimal strings (`"1500.00"`), never JSON
numbers. Input is checked against `^\d{1,16}(\.\d{1,2})?$` and must be greater than 0, so a
zero amount gets a 400, not a database error. Currency comes from an allow-list of 2-decimal
ISO 4217 codes (NGN, USD, EUR, GBP, KES, GHS, ZAR).

**Provisioning:** ADMIN creates originators, debtors and users (`POST /users` links a user
to one organisation). Financing partners and the demo users are created by the seed script
(see §14 Step 2 for the list).

**Idempotency keys:** `idempotency_key` stores, per user and `Idempotency-Key`, a hash of the
request and the first success response, so a retry is replayed instead of run again. Design:
[Idempotency keys](idempotency-keys-design.md).

## 5. Receivable lifecycle
```
DRAFT ─────────────────► SUBMITTED
SUBMITTED ─────────────► UNDER_VERIFICATION | REJECTED
UNDER_VERIFICATION ────► VERIFICATION_COMPLETED | REJECTED
VERIFICATION_COMPLETED ► APPROVED | REJECTED
APPROVED ──────────────► FINANCED
FINANCED ──────────────► SETTLED | OVERDUE
OVERDUE ───────────────► SETTLED | UNDER_RECOVERY
UNDER_RECOVERY ────────► SETTLED
REJECTED, SETTLED: terminal
```

| From → To | Roles | Preconditions (409 if unmet) | Payload (400 if invalid) |
|---|---|---|---|
| DRAFT → SUBMITTED | owning ORIGINATOR, ADMIN | ≥ 1 document | — |
| SUBMITTED → UNDER_VERIFICATION | ADMIN | — | — |
| UNDER_VERIFICATION → VERIFICATION_COMPLETED | ADMIN | ≥ 1 Verification | — |
| VERIFICATION_COMPLETED → APPROVED | ADMIN | latest Verification is PASSED; if `possibleDuplicate`, body must carry `acknowledgeDuplicate: true` | — |
| SUBMITTED, UNDER_VERIFICATION or VERIFICATION_COMPLETED → REJECTED | ADMIN | — | — |
| APPROVED → FINANCED | FINANCING_PARTNER, ADMIN | — | `financing`: advanceAmount, feeRate, reference; partner taken from the JWT (ADMIN passes `financingPartnerId`) |
| FINANCED → OVERDUE | financing partner of record, ADMIN | today (UTC) > dueDate | — |
| OVERDUE → UNDER_RECOVERY | financing partner of record, ADMIN | — | `recovery`: action, notes |
| FINANCED, OVERDUE or UNDER_RECOVERY → SETTLED | financing partner of record, ADMIN | — | `settlement`: amountPaid = invoice amount, paidAt, payerReference |

- **Endpoint:** every transition goes through `POST /receivables/:id/transitions`
  `{ toStatus, reason, ...payload }`. `reason` is required and non-empty.
- **Errors:** a move that is not in the table returns 409 naming the current and requested
  status. A caller with the wrong role or partner gets 403 plus a security event. Checks
  run in this order: 401 (authentication) → 403 `ROLE_DENIED` (role) → 400 (body
  validation, then the `Idempotency-Key` header) → replay, or 422 for a key reused with a
  different request → 404 → 403 `ACCESS_DENIED` (ownership) → 409 (transition or precondition).
  As a result, a cross-tenant request with an invalid body gets a 400 and writes no
  security event.
- **Concurrency:** every write to a receivable or its child rows (transition, PATCH, adding a
  document or verification) runs in one transaction that starts with
  `SELECT ... FOR UPDATE` on the receivable row and then checks the status. Two concurrent
  moves therefore serialise: one succeeds and the other gets 409.
- **PATCH:** allowed in DRAFT only. Changing invoice number, debtor, amount or dates re-runs
  validation and the duplicate checks.
- **Documents:** can be added in DRAFT or SUBMITTED; from UNDER_VERIFICATION on, adding one
  returns 409.
- **Verifications:** recorded by ADMIN via `POST /receivables/:id/verifications`, only while
  UNDER_VERIFICATION.
- **Who may act at all** (checked before the status, so a 409 never reveals an outsider's
  status): ADMIN; the owning ORIGINATOR; the partner of record; and any partner when the target
  is FINANCED and the receivable is APPROVED or already FINANCED. That last rule makes the
  losing partner in a financing race get 409, not 403.
- **Payload rules that need the invoice** (advance ≤ amount, amountPaid = amount, payload
  `currency` = invoice currency) give 400 after the 409 transition check, because they need
  the locked row. `financing` and `settlement` carry a `currency` for that check; it is not
  stored, since it must equal the receivable's.
- **Implementation:** the table (from, to, roles) is a pure function in
  `receivable-state-machine.ts`; preconditions and payload rules live in `TransitionsService`.
  A transition returns 200 with the updated receivable.

**verificationStatus** is computed when a receivable is read, not stored, so it cannot get out
of step with `status`:

| Condition | verificationStatus |
|---|---|
| latest Verification is PASSED | VERIFIED |
| latest Verification is FAILED | FAILED |
| no Verification, status = UNDER_VERIFICATION | IN_PROGRESS |
| no Verification, any other status | NOT_STARTED |

## 6. Duplicate detection
**Normalised invoice number:** uppercase, then remove whitespace and the separators
`- _ / . #`. For example, `inv-001` and `INV 001` both become `INV001`.

**Hard duplicate (Scenario A):** same originator, debtor and normalised number.
- The API returns 409 and writes an audit row `DUPLICATE_REJECTED` in its own transaction,
  so the row survives the rollback.
- The pre-check is only a fast path. The UNIQUE constraint is the real guard. The
  receivables service catches a Prisma `P2002` on that index (the race case). After the
  rollback, it writes the same `DUPLICATE_REJECTED` row through a separate client call,
  with `entityId` = the existing receivable, and returns the same 409. The global error
  filter can't do this because it has no actor or payload.
- Create and PATCH share this logic.
- REJECTED receivables keep their number, so a rejected invoice cannot be resubmitted (§12).

**Possible duplicate:** same debtor, amount and issue date as a receivable from a
*different* originator that is not REJECTED.
- The receivable is still created, with `possibleDuplicate = true` and `duplicateOfId`
  set, and an audit row `DUPLICATE_FLAGGED`. These two fields are never written into the
  `changes` of any other audit row (create, PATCH, transition). They appear only in
  `DUPLICATE_*` rows.
- Nothing about it is shown to the originator, because that would reveal another
  originator's data. The flag and the matched id are visible to ADMIN only (receivable
  response, DRR and audit history; `DUPLICATE_*` audit rows are filtered out for other roles).
- Approving a flagged receivable needs `acknowledgeDuplicate: true`. It is recorded as a
  separate `DUPLICATE_ACKNOWLEDGED` audit row in the same transaction, not in the APPROVED
  row, so the role filter hides it. The approving admin has to act on the flag explicitly.
- PATCH re-runs the check. If the match no longer holds, the flag and `duplicateOfId` are
  cleared and a `DUPLICATE_CLEARED` row is written. A new match writes `DUPLICATE_FLAGGED`.

## 7. Audit trail and data integrity
**`audit_log` columns:** entity, entityId, action, changes (jsonb
`{ field: { old, new } }`), actorId, actorRole, reason, createdAt. Each row is written in the
same transaction as the change it records.

**Audited actions:** create, update, status transition, verification, financing,
settlement, recovery, document added, duplicate rejected, duplicate flagged, duplicate
acknowledged, duplicate cleared.

**`security_event` columns:** type (`LOGIN_FAILED`, `TOKEN_INVALID`, `ACCESS_DENIED`,
`ROLE_DENIED`), userId, email, method, path, ip, details, createdAt.
- Every 401 and 403 writes one row. Validation (400) and conflict (409) errors do not.
- Rows are written outside the business transaction so a rollback can't lose them.

**Protection in the prototype:**
- **Audit tables:** row-level triggers raise an exception on UPDATE and DELETE of
  `audit_log` and `security_event`. A statement-level trigger also blocks TRUNCATE on both.
- **Financial tables:** triggers make `financing`, `settlement`, `verification`,
  `document_reference` and `recovery_action` insert-only (no UPDATE, DELETE or TRUNCATE),
  block DELETE and TRUNCATE on `receivable`, and freeze a receivable's invoice terms
  (parties, number, amount, currency, dates) once it leaves DRAFT. Row-level DELETE triggers
  do not fire on TRUNCATE, so statement-level TRUNCATE triggers are needed too.
- **API:** no DELETE endpoints. No update endpoints for financing, settlement, verification
  or documents. Receivable PATCH works only in DRAFT.

**Production hardening (not built):**
- The app connects with a DB role that has INSERT/SELECT only on the audit tables and is not
  the table owner, so it cannot disable the triggers.
- Hash-chain the audit rows per receivable.
- Ship the audit stream to WORM storage.

The prototype is **append-only and enforced by triggers**. It is not tamper-evident: a
database owner could disable the triggers and leave no trace.

## 8. Digital Receivable Record (DRR)
`GET /receivables/:id/drr` returns one JSON document with these sections:
- `identification`: id, invoiceNumber, normalised number, status, verificationStatus.
- `originator`, `debtor`: profile snapshot.
- `invoice`: amount, currency, issueDate, dueDate.
- `documents`: type, uri, sha256, uploadedBy, uploadedAt.
- `verification`: all Verification rows, newest first.
- `assignment`, `financing`: the partner of record and the financing terms.
- `settlement`, `recovery`: their rows, or null / empty.
- `timestamps`: createdAt, updatedAt, and the time of each status change.
- `auditHistory`: filtered by role as in §6.

Access follows §3. DEBTOR has no DRR access, which keeps financing terms away from debtors
without needing field-level redaction.

There is no separate per-receivable audit endpoint: the DRR's `auditHistory` is the one
read path, with the §3 access rules.

## 9. API
Base path `/api/v1`. Swagger UI is at `/docs`. The Postman collection and environment are in
`docs/postman/`.

**Error format, for every error:**
```json
{ "statusCode": 400, "error": "Bad Request", "message": "Validation failed",
  "details": [{ "field": "dueDate", "message": "dueDate must be on or after issueDate" }] }
```

| Method | Path | Roles |
|---|---|---|
| POST | /auth/login | public |
| GET | /auth/me | any |
| POST | /users | ADMIN |
| POST, GET | /originators | ADMIN |
| GET, PATCH | /originators/:id | ADMIN; own ORIGINATOR (PATCH: contact fields only) |
| POST | /debtors | ADMIN |
| GET | /debtors | ADMIN, ORIGINATOR |
| GET, PATCH | /debtors/:id | ADMIN; ORIGINATOR (GET); own DEBTOR (GET; PATCH: contact fields only) |
| POST | /receivables | ORIGINATOR (own), ADMIN |
| GET | /receivables?status=&debtorId=&page=&pageSize= | scoped per §3 |
| GET, PATCH | /receivables/:id | scoped per §3; PATCH: owning ORIGINATOR, ADMIN, DRAFT only |
| POST | /receivables/:id/documents | owning ORIGINATOR, ADMIN |
| POST | /receivables/:id/verifications | ADMIN |
| POST | /receivables/:id/transitions | per §5 |
| GET | /receivables/:id/drr | per §3 |
| GET | /audit-logs, /security-events | ADMIN |
| GET | /health | public |

**Idempotency-Key:** optional on `POST /receivables`, `POST /receivables/:id/documents`,
`POST /receivables/:id/verifications` and `POST /receivables/:id/transitions`. A retry with the
same key and body returns the first success response and writes nothing; the same key with a
different body is 422; an invalid key (not 1–255 visible ASCII characters) is 400. Keys are per
user. See [Idempotency keys](idempotency-keys-design.md).

An owner who sends a non-contact field gets 403 and an ACCESS_DENIED event. Registration
numbers are stored trimmed and upper-cased.

**Security values:**
- **Passwords:** bcrypt (cost 12), minimum 12 characters.
- **JWT:** HS256, lifetime 15 minutes, secret from env.
- **Login throttle:** three limits, all configurable through env: 5 attempts per 60 seconds
  per IP + email; 20 per 15 minutes per email from any IP (distributed guessing); 30 per 60
  seconds per IP across all emails (credential stuffing). A 429 uses the §9 error format and
  writes no security event; the failed logins before it already did.
- **Client IP:** `TRUST_PROXY` (default off) sets Express "trust proxy", so behind a load
  balancer throttle keys and `security_event.ip` use the real client IP.
- **Roles:** default deny. Every non-public route declares `@Roles(...)`; a route that
  forgets it is refused for every role.
- **HTTP:** helmet headers (CSP relaxed so Swagger UI works), a CORS allow-list from env,
  request body limit 1 MB (Nest's default is 100 kb); an oversize body gets 413 in the §9
  format.
- **Responses:** the password hash is never returned.

## 10. Integration points (designed, not built)
- **Verification providers** (KYB, invoice or debtor confirmation, e-invoicing registries):
  an adapter creates a Verification row with a `source` field. The state machine does not
  change.
- **Payments / bank feeds:** a webhook endpoint verifies the provider signature, stores the
  event keyed by the provider event id (so a repeated delivery is ignored), matches it to a
  receivable, and runs the →SETTLED transition as a SYSTEM actor. The state machine would
  have to allow that role for this one transition, and `actorId` would point to the
  integration, not a user.
- **Outbound events:** every committed transition can publish an event (transactional outbox)
  for partners and notifications.

The Task 1 architecture document will show these in context.

## 11. Testing
**Unit:** every (from, to, role) combination in the state machine; invoice-number
normalisation; the verificationStatus mapping.

**E2E (Supertest, separate test database):**

| Scenario | Request | Expected |
|---|---|---|
| A: duplicate | same originator + debtor + `inv-001` vs `INV 001` | 409; `DUPLICATE_REJECTED` audit row exists |
| A2: possible duplicate | same debtor, amount, date, other originator | 201; flagged; neither the flag nor the matched id appears in the originator's receivable, DRR or audit responses; visible to ADMIN |
| B: invalid transition | DRAFT → FINANCED | 409; status unchanged; valid moves each write an audit row |
| C: unauthorised access | originator 2 reads originator 1's receivable | 403; `ACCESS_DENIED` security event |
| C2: partner isolation | partner 2 reads, or settles, partner 1's financed receivable | 403; security event |
| D: invalid financial data | amount `-100`, or dueDate < issueDate | 400 with field details; no `receivable` and no `audit_log` row created |
| Integrity | UPDATE, DELETE and TRUNCATE on `audit_log` and `security_event`; DELETE and TRUNCATE on `receivable`, via raw SQL | database error |
| Concurrency | two partners send APPROVED → FINANCED for the same receivable at the same moment (different transitions from FINANCED can both succeed legitimately) | one 2xx, one 409 |

The triggers block TRUNCATE and DELETE, so `test/global-setup.ts` resets the test database
(port 5433, `.env.test`) once per run with `prisma migrate reset --force`, which also runs
the seed. Every test creates its own uniquely named data.

## 12. Alternatives considered
| Decision | Chosen | Rejected, and why |
|---|---|---|
| Stack | NestJS + Prisma + Postgres | Express + TypeORM: less built-in structure (modules, guards, pipes). Django: the team stack is TypeScript. Cost: triggers and CHECKs need raw SQL migrations. |
| Concurrency | `SELECT ... FOR UPDATE` on the receivable | Compare-and-set on status: protects only the status column, not PATCH or adding documents. Version column: same coverage, more client work. |
| Writing audit rows | In the service, in the same transaction | DB triggers: they don't know the actor or reason without session variables. Cost: a write path that bypasses the service would skip the audit, so all writes go through services. |
| Immutability | Triggers now, DB role grants in production | Grants only: the dev setup uses one owner role, so grants alone would not show anything. DELETE triggers on financial tables guard against writes that bypass the API. Cost: tests cannot truncate, so the test DB is reset once per run (§11). |
| Verification status | Computed from Verification rows | A second stored state machine: two things to keep in step for no gain. |
| Partner visibility | Every partner sees APPROVED; after financing only the partner of record | Offer-based (admin offers to chosen partners): more endpoints, not needed to show the flow. |
| Sessions | Stateless JWT, 15 min | Server sessions or refresh tokens: revocation, but more moving parts for a prototype. |

## 13. Risks and limitations
| Risk / limitation | Prototype handling | Future control |
|---|---|---|
| Double financing across originators or via renumbered invoices | possible-duplicate flag (cross-originator only) plus explicit acknowledgement | same-originator fuzzy match, a debtor-confirmation step, registry checks |
| Separator stripping can merge distinct numbers ("1/23" and "12/3") | accepted; both return 409 and the originator contacts the admin | exact-match hard rule plus a review flag for near matches |
| Rejected invoice cannot be resubmitted | accepted | partial unique index excluding REJECTED, or a `supersedes` link |
| No CANCELLED state for DRAFT/APPROVED, no WRITTEN_OFF after recovery | accepted, outside the brief's status list | add the states |
| OVERDUE is set by hand | explicit audited transition | scheduled job plus a computed `daysPastDue` |
| One admin can run the whole flow | full audit trail | four-eyes approval on APPROVED and FINANCED |
| JWT cannot be revoked | 15-minute lifetime | `tokenVersion` on User checked per request |
| Login throttle is per instance | in-memory | shared store (Postgres or Redis) |
| Per-account login limit lets an attacker lock a user out for 15 minutes | accepted trade-off | CAPTCHA or step-up instead of a hard limit |
| `security_event` can be flooded | rows are small; login is throttled | sample or aggregate repeated denials |
| DB owner can disable triggers | documented | non-owner app role, hash chain, WORM |
| Document hash is client-supplied | documented | server-side upload and hashing |
| Decimal(18,2) does not suit 0- or 3-decimal currencies | currency allow-list | scale per currency |
| DRR audit history is not paginated | fine at prototype volume | paginate or cap |
| Free-text reasons on audit rows are visible to the receivable's parties in the DRR (only `DUPLICATE_*` rows are hidden), so an admin who mentions another party's receivable in a reason leaks it | documented in the API (`reason` field description) | structured reason codes |
| Audit rows written in one transaction share a timestamp (Postgres `now()` is the transaction start), so their order within that transaction is not kept | ordered by id as a tie-break; status changes are each in their own transaction, so their order is kept | a per-row sequence column |
| Idempotency keys never expire, and the table grows | accepted at prototype volume | expire after 24 h with a purge job; a tombstone if late retries matter |

## 14. Implementation plan
Each step is one commit. A step is done when every **Done when** check passes; checks marked
*(test)* are automated specs added in that step and must stay green afterwards.

### 14.1 Toolchain and dependencies
Node 22 LTS (`.nvmrc` and `engines`), npm with a committed `package-lock.json`, Docker image
`postgres:16-alpine`. Majors are pinned where behaviour depends on them; the lockfile pins the rest.

| Package | Major | Kind | Purpose |
|---|---|---|---|
| `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `@nestjs/cli` | 11 | runtime / dev | framework, scaffold |
| `@nestjs/config` | current | runtime | env loading and validation |
| `@nestjs/swagger` | matches Nest 11 | runtime | `/docs` |
| `@nestjs/passport`, `passport`, `passport-jwt`, `@nestjs/jwt` | matches Nest 11 | runtime | JWT auth |
| `@nestjs/throttler` | 6 | runtime | login throttle (`ttl` in milliseconds) |
| `prisma`, `@prisma/client` | **6** | dev / runtime | ORM and migrations. Prisma 6 on purpose: classic `prisma-client-js` generator (CommonJS, works with ts-jest), no driver adapter, `migrate reset` runs the seed. |
| `class-validator`, `class-transformer` | current | runtime | DTO validation |
| `bcrypt` | current | runtime | password hashing |
| `helmet` | current | runtime | HTTP headers |
| `jest`, `ts-jest`, `supertest` (+ `@types/*`) | from the Nest scaffold | dev | tests |
| `dotenv-cli` | current | dev | loads `.env.test` for E2E |
| `tsx` | current | dev | runs the seed |

### 14.2 Module layout
```
src/
  main.ts                          prefix, helmet, CORS, body limit, Swagger, global pipe and filter
  app.module.ts
  app.controller.ts                GET /health → { status: "ok" }
  config/env.validation.ts         fails startup on a missing or invalid variable
  prisma/prisma.module.ts, prisma.service.ts
  common/
    filters/all-exceptions.filter.ts   §9 error shape; Prisma error mapping; writes security events
    pipes/validation.factory.ts        ValidationPipe options and `details` flattening
    validators/is-positive-money.ts, is-on-or-after.ts
    exceptions/security.exception.ts   401/403 that carries a security-event type
    money.ts                           toMoney(d) = d.toFixed(2); toRate(d) = d.toFixed(4)
  auth/      auth.module, auth.controller, auth.service, jwt.strategy, jwt-auth.guard,
             roles.guard, roles.decorator, public.decorator, current-user.decorator,
             login-throttler.guard
  audit/     audit.module, audit.service, security-event.service, audit.controller
  idempotency/ idempotency.ts       Idempotency-Key parser, request fingerprint, runIdempotent
  users/ originators/ debtors/     <name>.module, .controller, .service, dto/
  receivables/
    receivables.module, receivables.controller, receivables.service, dto/
    invoice-number.ts, duplicate-detector.ts, locked-write.ts, receivable.presenter.ts,
    receivable-state-machine.ts, transitions.service.ts, drr.service.ts
prisma/      schema.prisma, seed.ts, migrations/<ts>_init/, migrations/<ts>_integrity_guards/
test/        jest-e2e.json, global-setup.ts, helpers/auth.ts, helpers/factories.ts, *.e2e-spec.ts
docs/        erd.md, test-results.md, postman/, architecture.md, delivery-plan.md
```
Each step lists only the files it creates or modifies. `src/main.ts` and `src/app.module.ts`
are modified in every step that adds a module or a global provider.

### 14.3 Schema conventions (the full `schema.prisma` is the Step 2 output)
- **Names:** models in PascalCase; tables in snake_case via `@@map` (`receivable`,
  `financing`, `settlement`, `audit_log`, `security_event`, ...); columns in camelCase in
  Prisma and snake_case via `@map`. Raw SQL, triggers and tests use the snake_case names.
- **Types:** ids `String @id @default(uuid()) @db.Uuid`; money `@db.Decimal(18,2)`;
  `feeRate` `@db.Decimal(5,4)`; `issueDate`, `dueDate` `@db.Date`; every other time
  `@db.Timestamptz`.
- **Enums:** `Role` (§3), `ReceivableStatus` (the 10 statuses in §5), `VerificationOutcome`
  (PASSED, FAILED), `DocumentType` (§4), `SecurityEventType` (§7), `AuditAction` (CREATED,
  UPDATED, STATUS_CHANGED, VERIFICATION_ADDED, DOCUMENT_ADDED, FINANCING_RECORDED,
  SETTLEMENT_RECORDED, RECOVERY_RECORDED, DUPLICATE_REJECTED, DUPLICATE_FLAGGED,
  DUPLICATE_ACKNOWLEDGED, DUPLICATE_CLEARED).
- **User:** email (unique, stored lowercase), passwordHash, role, isActive,
  originatorId?, debtorId?, financingPartnerId?.
- **FinancingPartner:** the same organisation fields and uniqueness rule as Originator (§4).
- **Additions to §4:** `DocumentReference.uploadedAt`; `Verification.source` (default `MANUAL`).
- **AuditLog:** entity (text), entityId (uuid), action, changes (jsonb), actorId?, actorRole?,
  reason?, createdAt; index on (entity, entityId, createdAt).
- **Named unique:** `receivable_dup_key` on (originatorId, debtorId, invoiceNumberNormalized).
- **Invariants.**
  - *Database-enforced* (in `integrity_guards`):
    - amount > 0
    - dueDate >= issueDate
    - advanceAmount > 0
    - feeRate between 0 and 1
    - the User link rule (exactly one org link matching the role, none for ADMIN)
    - the unique keys
    - the triggers in §7
  - *App-enforced* (cross-table):
    - advanceAmount ≤ invoice amount
    - financing currency = invoice currency
    - amountPaid = invoice amount

### 14.4 Steps

**Step 1: Scaffold**
- **Files:**
  - Scaffold with `npx @nestjs/cli new . --package-manager npm --strict`.
  - Add `docker-compose.yml` (postgres on 5432, postgres-test on 5433, both `postgres:16-alpine`), `.env.example`, `.env.test.example`, `.nvmrc`, `src/config/env.validation.ts`, `src/prisma/*`, `src/app.controller.ts`.
  - Add the shape-only `src/common/filters/all-exceptions.filter.ts`.
  - Modify `src/main.ts` and `src/app.module.ts`.
- **Behaviour:**
  - `main.ts`: `app.setGlobalPrefix('api/v1')`; `SwaggerModule.setup('docs', ...)` (not prefixed); helmet with `contentSecurityPolicy` relaxed so Swagger UI loads; CORS from `CORS_ORIGINS`; `app.useBodyParser('json', { limit: '1mb' })`.
  - Env vars: `DATABASE_URL`, `JWT_SECRET` (at least 32 chars), `JWT_EXPIRES_IN=900s`, `CORS_ORIGINS` (comma-separated), `PORT=3000`, `BCRYPT_COST=12`, `LOGIN_THROTTLE_LIMIT=5`, `LOGIN_THROTTLE_TTL_MS=60000`, `SEED_PASSWORD`.
- **Done when:** after `docker compose up -d` and `npm run start:dev`:
  - `GET /api/v1/health` returns 200 `{ "status": "ok" }`;
  - `/docs` loads the Swagger UI;
  - starting without `JWT_SECRET` exits with a non-zero code.

**Step 2: Database and test harness**
- **Files:** `prisma/schema.prisma` (per §14.3); `prisma/migrations/<ts>_init/` (`npx prisma migrate dev --name init`); `prisma/migrations/<ts>_integrity_guards/` (`npx prisma migrate dev --create-only --name integrity_guards`, then hand-written SQL); `prisma/seed.ts`; `package.json` (`"prisma": { "seed": "tsx prisma/seed.ts" }`, `test:e2e` script); `docs/erd.md` (Mermaid `erDiagram` written from the schema); `test/jest-e2e.json`; `test/global-setup.ts`; `test/helpers/auth.ts`; `test/helpers/factories.ts`; `test/integrity.e2e-spec.ts`.
- **Behaviour:**
  - **`integrity_guards`:**
    - one plpgsql function `raise_immutable()` that raises `'<op> on <table> is not allowed'`
    - `BEFORE UPDATE OR DELETE ... FOR EACH ROW` on `audit_log` and `security_event`
    - `BEFORE DELETE ... FOR EACH ROW` on `receivable`, `financing` and `settlement`
    - `BEFORE TRUNCATE ... FOR EACH STATEMENT` on all five tables
    - the database-enforced CHECKs from §14.3
  - **Seed:**
    - idempotent `upsert`s keyed on email and on (registrationNumber, country)
    - users `admin@demo.local`, `originator1@demo.local`, `originator2@demo.local`, `debtor1@demo.local`, `partner1@demo.local`, `partner2@demo.local`, each linked to a "Demo ..." organisation
    - every password is `SEED_PASSWORD` from env; no password is committed
  - **E2E:**
    - `test:e2e` = `dotenv -e .env.test -- jest --config test/jest-e2e.json --runInBand`
    - `.env.test` points `DATABASE_URL` at port 5433 and sets `LOGIN_THROTTLE_LIMIT=1000`
    - `global-setup.ts` runs `npx prisma migrate reset --force` once per run; in Prisma 6 this also runs the seed
    - `helpers/auth.ts` logs each seeded user in once per spec file (`beforeAll`) and caches the token
    - tests create their own uniquely named data
- **Done when:** `npx prisma migrate reset --force` exits 0 twice in a row, and *(test)*
  `integrity.e2e-spec.ts` passes:
  - raw UPDATE, DELETE and TRUNCATE on `audit_log` and `security_event` each raise a database error;
  - raw DELETE and TRUNCATE on `receivable` each raise a database error.

**Step 3: Cross-cutting, auth and users**
- **Files:** `src/common/pipes/validation.factory.ts`, `src/common/exceptions/security.exception.ts`, `src/common/filters/all-exceptions.filter.ts` (completed), `src/auth/*`, `src/audit/audit.service.ts`, `src/audit/security-event.service.ts`, `src/users/*`, `test/auth.e2e-spec.ts`, `src/auth/login-throttler.guard.spec.ts`.
- **Behaviour:**
  - **Pipe:**
    - `new ValidationPipe({ whitelist: true, transform: true, exceptionFactory })`
    - nested errors are flattened to dotted field paths (`financing.advanceAmount`) in `details`
    - unknown fields are stripped, which is how §3's "ignored" ownership fields work
  - **Filter:**
    - `HttpException` → §9 shape
    - P2002 → 409 (generic; the receivable duplicate path is handled in Step 5)
    - P2003 → 400 with the field
    - P2025 → 404
    - any other Prisma or raw error → 500 with a generic message and no SQL
    - 413 and 429 → §9 shape
    - each 401 and 403 writes exactly one `security_event` through `SecurityEventService`, using the root client outside any transaction
  - **Auth:**
    - `JwtAuthGuard` then `RolesGuard` registered as `APP_GUARD`; `@Public()` on login and health
    - strategy options `{ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: JWT_SECRET, algorithms: ['HS256'] }`
    - `handleRequest` throws `SecurityException('TOKEN_INVALID')`
    - claims `{ sub, role, orgId }`
    - `AuthService.login` compares against a dummy hash when the email is unknown, so the response time doesn't reveal which emails exist
    - `LoginThrottlerGuard extends ThrottlerGuard`, tracker `` `${ip}|${email.toLowerCase()}` ``, named throttler `login` `{ ttl: LOGIN_THROTTLE_TTL_MS, limit: LOGIN_THROTTLE_LIMIT }`, applied to `POST /auth/login` only
  - **Users:** `POST /users` (ADMIN) is built here, so a role-restricted route exists.
- **Done when** *(test)*:
  - a wrong password gives 401 and a `LOGIN_FAILED` row;
  - a malformed token gives 401 and a `TOKEN_INVALID` row;
  - an ORIGINATOR calling `POST /users` gets 403 and a `ROLE_DENIED` row;
  - an invalid `POST /users` body gives 400 with `details`;
  - each of these errors matches the §9 shape;
  - the unit test for the throttler tracker key passes.

**Step 4: Originators and debtors**
- **Files:** `src/originators/*`, `src/debtors/*` (DTOs with the §4 fields), `src/audit/audit.service.ts` (old/new diff of changed fields), `test/organisations.e2e-spec.ts`.
- **Done when** *(test)*:
  - for each originator and debtor row in the §9 table, a listed role gets 2xx and an unlisted role gets 403;
  - PATCH writes old and new values to `audit_log`;
  - a duplicate (registrationNumber, country) gets 409.

**Step 5: Receivables core**
- **Files:** `src/receivables/{receivables.module, receivables.controller, receivables.service, invoice-number, duplicate-detector, locked-write, receivable.presenter}.ts`, `dto/{create-receivable, update-receivable, add-document, list-receivables.query}.dto.ts`, `src/common/money.ts`, `src/common/validators/*`, `test/receivables.e2e-spec.ts`, `src/receivables/invoice-number.spec.ts`.
- **Behaviour:**
  - **Input:**
    - money is a string matching §4 and greater than 0 (`IsPositiveMoney`)
    - dates are `YYYY-MM-DD` (strict ISO 8601, date only); past dates are allowed
    - `dueDate` must be on or after `issueDate` (`IsOnOrAfter('issueDate')`)
  - **Locked write:**
    - `withLockedReceivable(id, fn)` runs `prisma.$transaction(tx => ..., { timeout: 10_000, maxWait: 5_000 })`
    - inside, it runs `SELECT * FROM receivable WHERE id = $1::uuid FOR UPDATE` and returns 404 if there is no row
    - it passes the locked row to `fn`; every ownership, role and status check uses that row, inside the lock
    - PATCH and adding a document both use it
  - **Hard duplicate (§6):**
    - the service runs the pre-check;
    - it also catches P2002 where `meta.target` includes `invoiceNumberNormalized`;
    - after the rollback, it writes `DUPLICATE_REJECTED` through the root client: `entity: 'Receivable'`, `entityId` = the existing receivable's id, `changes: { attempted: { invoiceNumber, debtorId, amount, issueDate } }`, `reason: 'duplicate invoice'`;
    - then it returns 409.
  - **Reasons on create and PATCH:** the audit rows take an optional `reason` from the body, and it may be null.
  - **Presenter:**
    - `toReceivableResponse(r, viewer)` formats money with `toMoney` and computes `verificationStatus` (§5)
    - it includes `possibleDuplicate` and `duplicateOfId` for ADMIN only
    - it never includes financing, settlement or recovery data
    - every receivable read uses it
  - **Lists:**
    - response `{ items, total, page, pageSize }`
    - `page` defaults to 1, `pageSize` defaults to 20 with a maximum of 100
    - sorted by `createdAt` descending
- **Done when** *(test)*:
  - Scenario A, A2, C and D pass with the §11 criteria (A2's DRR and audit-response checks are in Step 7, where those endpoints are built);
  - amount `"0"` returns 400;
  - `"1500.5"` is returned as `"1500.50"`;
  - adding a document to a receivable in UNDER_VERIFICATION returns 409 (the test sets the status directly);
  - a PATCH that removes the match clears the flag and writes `DUPLICATE_CLEARED`;
  - two parallel creates of the same invoice give one 201 and one 409, and exactly one `DUPLICATE_REJECTED` row.

**Step 6: State machine and lifecycle**
- **Files:** `src/receivables/{receivable-state-machine, transitions.service}.ts`, `dto/{transition, add-verification}.dto.ts`, `src/receivables/receivable-state-machine.spec.ts`, `test/lifecycle.e2e-spec.ts`.
- **Behaviour:**
  - The state machine is a pure table: from, to, roles, a precondition function and a payload DTO.
  - Transition body: `toStatus` and `reason`, plus nested `financing`, `settlement`, `recovery` and `acknowledgeDuplicate`. These are validated with `@ValidateIf` on `toStatus`, `@ValidateNested()` and `@Type()`.
  - Payload rules give 400: advance ≤ amount, currency match, amountPaid = amount.
  - Precondition rules give 409.
  - Every write goes through `withLockedReceivable`.
- **Done when** *(test)*:
  - The unit test passes: every (from, to, role) triple gives allowed, 409 (move not in the table) or 403 (wrong role).
  - The E2E test passes:
    - These two paths each succeed, and each transition writes one `STATUS_CHANGED` row:
      - DRAFT → SUBMITTED → UNDER_VERIFICATION → VERIFICATION_COMPLETED → APPROVED → FINANCED → SETTLED
      - FINANCED → OVERDUE → UNDER_RECOVERY → SETTLED, on a receivable created with a past `dueDate`
    - Scenario B and C2 pass.
    - OVERDUE before `dueDate` gives 409.
    - Advance > amount gives 400.
    - `amountPaid` ≠ amount gives 400.
    - Approving a flagged receivable without `acknowledgeDuplicate` gives 409.
    - Two partners sending APPROVED → FINANCED at the same moment get exactly one 2xx and one 409.

**Step 7: DRR and audit reads**
- **Files:** `src/receivables/drr.service.ts`, `src/audit/audit.controller.ts`, `test/drr.e2e-spec.ts`.
- **Behaviour:**
  - `GET /receivables/:id/drr` builds the §8 sections.
  - `timestamps` lists status changes as `[{ status, at }]`, read from the `STATUS_CHANGED` rows.
  - `visibleAuditRows(rows, viewer)` removes `DUPLICATE_*` rows for everyone except ADMIN.
  - `/audit-logs` accepts `entity`, `entityId`, `action` and `actorId`; `/security-events` accepts `type`, `userId` and `email`. Both accept `from` (inclusive), `to` (exclusive), `page` and `pageSize`, and sort by `createdAt` descending. `from` and `to` are ISO 8601 date-times with `Z` or an offset.
- **Done when** *(test)*:
  - ADMIN gets every §8 section;
  - the owning originator gets no `DUPLICATE_*` rows and no matched id;
  - DEBTOR gets 403;
  - on a FINANCED receivable, the partner of record gets 200 and the other partner gets 403.

**Step 8: Test evidence**
- **Files:** `docs/test-results.md`.
- **Done when:** on a fresh `docker compose up -d`, `npm test` and `npm run test:e2e` both exit 0, and both outputs are saved to `docs/test-results.md`.

**Step 9: Docs**
- **Files:** `README.md` (setup, env vars, run, tests, demo logins, curl samples, limitations, third-party and AI disclosure), `docs/postman/receivables.postman_collection.json`, `docs/postman/local.postman_environment.json`.
- **Done when:** on a fresh clone, the README commands alone bring the app up: copy the env files, set `JWT_SECRET` and `SEED_PASSWORD`, `docker compose up -d`, `npx prisma migrate reset --force`, `npm run start:dev`. Each README curl sample then returns the status shown, and the README links `docs/test-results.md`.

**Also due (separate documents):**
- `docs/architecture.md` (Task 1)
- `docs/delivery-plan.md` (Task 6)

Write both after Step 6, with a combined limit of one hour. Each is done when it covers every point the brief lists for its task.

**If time runs short, drop in this order** (each item says what to change so the doc and the code stay consistent):
1. **List pagination.** Remove `page` and `pageSize` from the §9 table and Step 5.
2. **Owner PATCH on originators and debtors.** Make PATCH ADMIN-only in the §9 table and the Step 4 test.

Possible-duplicate detection and the Postman collection are required scope and are not on this list.
