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
- An append-only audit log records every change (old and new values, actor, time, reason).
  Database triggers block UPDATE, DELETE and TRUNCATE on it.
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
| DEBTOR | Debtor | where it is the debtor, all statuses except DRAFT; financing fields omitted | no |
| FINANCING_PARTNER | FinancingPartner | all APPROVED, plus any status where `financing.financingPartnerId` = own partner | same set |
| ADMIN | — | all | all |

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
AuditLog, SecurityEvent: append-only, reference entities by type + id
```
The full field list lives in `prisma/schema.prisma`, and an ER diagram is generated from it.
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
numbers. Input is checked against `^\d{1,16}(\.\d{1,2})?$`. Currency comes from an
allow-list of 2-decimal ISO 4217 codes (NGN, USD, EUR, GBP, KES, GHS, ZAR).

**Provisioning:** ADMIN creates originators, debtors and users (`POST /users` links a user
to one organisation). Financing partners and one user per role are created by the seed
script.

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
  status. A caller with the wrong role or partner gets 403 plus a security event.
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
- The pre-check is only a fast path. The UNIQUE constraint is the real guard: a Prisma
  `P2002` on that index (the race case) goes through the same handler, giving the same 409
  and the same audit row.
- Create and PATCH share this logic.
- REJECTED receivables keep their number, so a rejected invoice cannot be resubmitted (§12).

**Possible duplicate:** same debtor, amount and issue date as a receivable from a
*different* originator that is not REJECTED.
- The receivable is still created, with `possibleDuplicate = true` and `duplicateOfId`
  set, and an audit row `DUPLICATE_FLAGGED`.
- Nothing about it is shown to the originator, because that would reveal another
  originator's data. The flag and the matched id are visible to ADMIN only (receivable
  response, DRR and audit history; `DUPLICATE_*` audit rows are filtered out for other roles).
- Approving a flagged receivable needs `acknowledgeDuplicate: true`, which is recorded in the
  APPROVED audit row. So the approving admin has to act on the flag explicitly.

## 7. Audit trail and data integrity
**`audit_log` columns:** entity, entityId, action, changes (jsonb
`{ field: { old, new } }`), actorId, actorRole, reason, createdAt. Each row is written in the
same transaction as the change it records.

**Audited actions:** create, update, status transition, verification, financing,
settlement, recovery, document added, duplicate rejected, duplicate flagged.

**`security_event` columns:** type (`LOGIN_FAILED`, `TOKEN_INVALID`, `ACCESS_DENIED`,
`ROLE_DENIED`), userId, email, method, path, ip, details, createdAt.
- Every 401 and 403 writes one row. Validation (400) and conflict (409) errors do not.
- Rows are written outside the business transaction so a rollback can't lose them.

**Protection in the prototype:**
- **Audit tables:** row-level triggers raise an exception on UPDATE and DELETE of
  `audit_log` and `security_event`. A statement-level trigger also blocks TRUNCATE on both.
- **Financial tables:** triggers block DELETE on `receivable`, `financing` and `settlement`.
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
| GET, PATCH | /debtors/:id | ADMIN; ORIGINATOR (GET); own DEBTOR (PATCH: contact fields only) |
| POST | /receivables | ORIGINATOR (own), ADMIN |
| GET | /receivables?status=&debtorId=&page=&pageSize= | scoped per §3 |
| GET, PATCH | /receivables/:id | scoped per §3; PATCH: owning ORIGINATOR, ADMIN, DRAFT only |
| POST | /receivables/:id/documents | owning ORIGINATOR, ADMIN |
| POST | /receivables/:id/verifications | ADMIN |
| POST | /receivables/:id/transitions | per §5 |
| GET | /receivables/:id/drr | per §3 |
| GET | /receivables/:id/audit | ADMIN, owning ORIGINATOR |
| GET | /audit-logs, /security-events | ADMIN |
| GET | /health | public |

**Security values:**
- **Passwords:** bcrypt (cost 12), minimum 12 characters.
- **JWT:** HS256, lifetime 15 minutes, secret from env.
- **Login throttle:** 5 attempts per 60 seconds per IP + email.
- **HTTP:** helmet headers, a CORS allow-list from env, request body limit 1 MB.
- **Responses:** the password hash is never returned.

## 10. Integration points (designed, not built)
- **Verification providers** (KYB, invoice or debtor confirmation, e-invoicing registries):
  an adapter creates a Verification row with a `source` field. The state machine does not
  change.
- **Payments / bank feeds:** a webhook endpoint verifies the provider signature, stores the
  event keyed by the provider event id (so a repeated delivery is ignored), matches it to a
  receivable, and runs the →SETTLED transition with the provider as the actor.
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
| A2: possible duplicate | same debtor, amount, date, other originator | 201; flagged; flag hidden from the originator, visible to ADMIN |
| B: invalid transition | DRAFT → FINANCED | 409; status unchanged; valid moves each write an audit row |
| C: unauthorised access | originator 2 reads originator 1's receivable | 403; `ACCESS_DENIED` security event |
| C2: partner isolation | partner 2 reads, or settles, partner 1's financed receivable | 403; security event |
| D: invalid financial data | amount `-100`, or dueDate < issueDate | 400 with field details; no `receivable` and no `audit_log` row created |
| Integrity | UPDATE, DELETE and TRUNCATE on `audit_log` via raw SQL | database error |
| Concurrency | two parallel transitions from the same status | one 2xx, one 409 |

The triggers block TRUNCATE and DELETE, so the E2E run resets the test database once
(`prisma migrate reset --force`) and every test creates its own uniquely named data.

## 12. Alternatives considered
| Decision | Chosen | Rejected, and why |
|---|---|---|
| Stack | NestJS + Prisma + Postgres | Express + TypeORM: less built-in structure (modules, guards, pipes). Django: the team stack is TypeScript. Cost: triggers and CHECKs need raw SQL migrations. |
| Concurrency | `SELECT ... FOR UPDATE` on the receivable | Compare-and-set on status: protects only the status column, not PATCH or adding documents. Version column: same coverage, more client work. |
| Writing audit rows | In the service, in the same transaction | DB triggers: they don't know the actor or reason without session variables. Cost: a write path that bypasses the service would skip the audit, so all writes go through services. |
| Immutability | Triggers now, DB role grants in production | Grants only: the dev setup uses one owner role, so grants alone would not show anything. |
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
| `security_event` can be flooded | rows are small; login is throttled | sample or aggregate repeated denials |
| DB owner can disable triggers | documented | non-owner app role, hash chain, WORM |
| Document hash is client-supplied | documented | server-side upload and hashing |
| Decimal(18,2) does not suit 0- or 3-decimal currencies | currency allow-list | scale per currency |
| DRR audit history is not paginated | fine at prototype volume | paginate or cap |

## 14. Implementation plan
Each step is one reviewed commit and is done when its checks pass.

**Step 1: Scaffold**
- **Files:** package.json, tsconfig, nest-cli.json, src/main.ts, src/app.module.ts,
  src/config/, docker-compose.yml (postgres :5432, postgres-test :5433), .env.example,
  .gitignore.
- **Done when:** `docker compose up -d` and `npm run start:dev` serve `/api/v1/health` and
  `/docs`.

**Step 2: Database**
- **Files:** prisma/schema.prisma, the init migration plus an `integrity_guards` raw SQL
  migration (CHECKs, triggers), prisma/seed.ts.
- **Seed:** one admin, two originators (each with a user), one debtor (with a user), two
  financing partners (each with a user).
- **Done when:** migrate and seed run clean, and raw UPDATE, DELETE and TRUNCATE on
  `audit_log` fail.

**Step 3: Cross-cutting**
- **Files:** the exception filter (including mapping Prisma P2002 → 409), the validation pipe
  (field-level `details`), auth (login, JWT, RolesGuard, @CurrentUser), the login throttle,
  the SecurityEventService and AuditService.
- **Done when:** a bad login gives 401 plus `LOGIN_FAILED`, the wrong role gives 403 plus
  `ROLE_DENIED`, and every error matches the §9 format.

**Step 4: Users, originators, debtors**
- **Files:** src/users, src/originators, src/debtors (DTOs, ownership checks, audit diffs on
  PATCH).
- **Done when:** the §9 role table holds, and PATCH writes old and new values to the audit log.

**Step 5: Receivables core**
- **Files:** controller, service and DTOs, invoice-number util, duplicate detector, the
  documents endpoint, role-scoped queries, money as strings.
- **Done when:** a hard duplicate returns 409 and its audit row survives, and a possible
  duplicate is flagged and hidden from the originator.

**Step 6: State machine and lifecycle**
- **Files:** receivable-state-machine.ts (a pure table of roles, preconditions and payloads),
  the transitions endpoint, the verifications endpoint, financing, settlement and recovery
  writes (FOR UPDATE transaction), and the computed verificationStatus.
- **Done when:** DRAFT → … → SETTLED works end to end, and every step writes an audit row.

**Step 7: DRR and audit reads**
- **Files:** drr.service.ts, `/receivables/:id/drr`, `/receivables/:id/audit`,
  `/audit-logs`, `/security-events`, the role-based audit filter.
- **Done when:** the DRR has every §8 section and the access rules from §3.

**Step 8: Tests**
- **Files:** unit specs and the §11 E2E specs; the test DB is reset once per run.
- **Done when:** `npm test` and `npm run test:e2e` pass, and the output is saved for the README.

**Step 9: Docs**
- **Files:** README (setup, env vars, run, tests, demo logins, curl samples, limitations,
  third-party and AI disclosure), the Postman collection and environment.
- **Done when:** someone with a fresh clone can follow the README to a working demo.

**Before push:** run code-review (medium) and security-review on the full diff, and fix only
the findings you approve.
