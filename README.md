# BoldFi Digital Receivables Module

A NestJS + Prisma + PostgreSQL API for originating, verifying, financing and settling trade receivables. It has role-based access, a central lifecycle state machine, duplicate detection, an append-only audit trail and a Digital Receivable Record (DRR) per receivable.

- Design: [docs/design/receivables-module-design.md](docs/design/receivables-module-design.md) · ERD: [docs/erd.md](docs/erd.md) · Architecture: [docs/architecture.md](docs/architecture.md) · Delivery plan: [docs/delivery-plan.md](docs/delivery-plan.md)
- Test results: [docs/test-results.md](docs/test-results.md) (217 tests: 61 unit, 156 E2E)
- API docs: Swagger UI at `http://localhost:3000/docs` · Postman: [docs/postman/](docs/postman/)

## Contents

[What's in this repository](#whats-in-this-repository) · [Architecture](#architecture) · [Data model](#data-model) · [Lifecycle](#receivable-lifecycle) · [Status changes](#how-a-status-change-is-processed) · [Security](#access-control-and-security) · [Duplicates](#duplicate-detection) · [Audit](#audit-trail-and-data-integrity) · [DRR](#digital-receivable-record-drr) · [Errors](#error-format) · [Setup](#setup) · [Tests](#tests) · [Demo logins](#demo-logins) · [API](#api-overview-base-apiv1) · [curl](#curl-walkthrough) · [Demo script](#demo-script) · [Structure](#project-structure) · [Troubleshooting](#troubleshooting) · [Limitations](#known-limitations) · [AI disclosure](#third-party-code-and-ai-disclosure)

## What's in this repository

| Brief task | Where |
|---|---|
| 1. Architecture and technical design | [docs/architecture.md](docs/architecture.md), [design doc](docs/design/receivables-module-design.md) |
| 2. Database design and backend | [prisma/schema.prisma](prisma/schema.prisma), [migrations](prisma/migrations/) (triggers and CHECKs), [ERD](docs/erd.md), [src/](src/) |
| 3. Digital Receivable Record and audit trail | `GET /receivables/:id/drr` ([drr.service.ts](src/receivables/drr.service.ts)), [audit module](src/audit/) |
| 4. API design, security and access control | Swagger at `/docs`, [Postman](docs/postman/), [auth](src/auth/), [access rules](src/receivables/access.ts) |
| 5. Testing and exception handling | [test/](test/), [test results](docs/test-results.md), [error filter](src/common/filters/all-exceptions.filter.ts) |
| 6. Technical management and delivery plan | [docs/delivery-plan.md](docs/delivery-plan.md) |

## Architecture

This is the prototype as built: one NestJS API on one PostgreSQL database. Every request passes the same pipeline. The target architecture (web portal, worker, Redis, object storage, integrations) is in [docs/architecture.md](docs/architecture.md).

```mermaid
flowchart LR
  C["Client<br/>Swagger UI · Postman · curl"] -->|HTTPS JSON + Bearer JWT| H
  subgraph API["NestJS API  /api/v1"]
    direction LR
    H["helmet · CORS<br/>1 MB body limit"] --> T["Login throttler<br/>(login route)"]
    T --> J["JwtAuthGuard<br/>token + active user"]
    J --> R["RolesGuard<br/>deny by default"]
    R --> V["ValidationPipe<br/>whitelist · types · rules"]
    V --> CT["Controllers"]
    CT --> S["Services<br/>access · state machine · duplicates · DRR"]
    F["AllExceptionsFilter<br/>{statusCode, error, message, details}"]
  end
  S -->|"one transaction<br/>SELECT … FOR UPDATE"| DB[("PostgreSQL 16<br/>CHECKs · unique indexes<br/>append-only triggers")]
  J -. 401 .-> F
  R -. 403 .-> F
  F -. "401/403 → security_event" .-> DB
```

| Module | Responsibility |
|---|---|
| `auth` | Login, JWT, role guard, login throttling |
| `users` | Admin provisions users, each linked to one organisation |
| `originators`, `debtors` (`parties`) | Organisation records; contact-only self-service edits |
| `receivables` | Create and edit, documents, verifications, state machine, transitions, duplicate detection, DRR |
| `audit` | Audit log and security events, written inside the caller's transaction; admin read APIs |
| `common` | Money and date rules, validators, error format, pagination |

## Data model

The full ERD with columns is in [docs/erd.md](docs/erd.md). Money is `numeric(18,2)`, sent and returned as strings (`"150000.00"`); dates are `YYYY-MM-DD`; ids are UUIDs.

```mermaid
erDiagram
  originator        ||--o{ receivable         : issues
  debtor            ||--o{ receivable         : owes
  receivable        ||--o{ document_reference : has
  receivable        ||--o{ verification       : has
  receivable        ||--o| financing          : "financed by"
  financing_partner ||--o{ financing          : provides
  receivable        ||--o| settlement         : "settled by"
  receivable        ||--o{ recovery_action    : has
  receivable        |o--o{ receivable         : "possible duplicate of"
  originator        ||--o{ app_user           : employs
  debtor            ||--o{ app_user           : employs
  financing_partner ||--o{ app_user           : employs
```

`audit_log` and `security_event` refer to any entity by type and id, so they have no foreign keys. They are append-only.

## Receivable lifecycle

```mermaid
stateDiagram-v2
  [*] --> DRAFT: create (ORIGINATOR / ADMIN)
  DRAFT --> SUBMITTED: ORIGINATOR / ADMIN
  SUBMITTED --> UNDER_VERIFICATION: ADMIN
  UNDER_VERIFICATION --> VERIFICATION_COMPLETED: ADMIN
  VERIFICATION_COMPLETED --> APPROVED: ADMIN
  SUBMITTED --> REJECTED: ADMIN
  UNDER_VERIFICATION --> REJECTED: ADMIN
  VERIFICATION_COMPLETED --> REJECTED: ADMIN
  APPROVED --> FINANCED: PARTNER / ADMIN
  FINANCED --> OVERDUE: PARTNER / ADMIN
  OVERDUE --> UNDER_RECOVERY: PARTNER / ADMIN
  FINANCED --> SETTLED: PARTNER / ADMIN
  OVERDUE --> SETTLED: PARTNER / ADMIN
  UNDER_RECOVERY --> SETTLED: PARTNER / ADMIN
  REJECTED --> [*]
  SETTLED --> [*]
```

The whole table lives in one file, [receivable-state-machine.ts](src/receivables/receivable-state-machine.ts), and a unit test covers every (from, to, role) combination. Any move not on the diagram returns **409**.

| Move | Payload or precondition (409 if unmet, 400 if the payload is invalid) |
|---|---|
| → SUBMITTED | At least one document |
| → VERIFICATION_COMPLETED | At least one verification recorded |
| → APPROVED | Latest verification is `PASSED`; a possible duplicate needs `acknowledgeDuplicate: true` |
| → FINANCED | `financing` payload: advance ≤ invoice amount, same currency, fee rate 0–1; only the partner of record from then on |
| → OVERDUE | Today is after the due date |
| → UNDER_RECOVERY | `recovery` payload: action and notes |
| → SETTLED | `settlement` payload: amount paid = invoice amount, same currency, paid on or after the issue date and not in the future |

Invoice terms (amount, currency, dates, debtor, number) can only change while the receivable is DRAFT. A database trigger enforces this as well.

## How a status change is processed

`POST /receivables/:id/transitions` with `{ toStatus, reason, …payload }`. The `reason` is required and is stored on the audit row.

```mermaid
flowchart TD
  A[Request] --> B{"Valid JWT,<br/>role allowed on route?"}
  B -- no --> E401["401 / 403<br/>+ security_event"]
  B -- yes --> C{"Body shape valid?<br/>(reason, payload types)"}
  C -- no --> E400a[400 details]
  C -- yes --> L["BEGIN · lock receivable row<br/>SELECT … FOR UPDATE"]
  L --> D{"Can this user see / act<br/>on this receivable?"}
  D -- no --> E403["403 ACCESS_DENIED<br/>+ security_event"]
  D -- yes --> SM{"State machine:<br/>move allowed?"}
  SM -- "not in table" --> E409a["409 invalid move"]
  SM -- "role may not" --> E403b["403 ROLE_DENIED<br/>+ security_event"]
  SM -- yes --> P{"Payload rules<br/>(amounts, currency, dates)"}
  P -- no --> E400b[400 details]
  P -- yes --> PC{Preconditions}
  PC -- unmet --> E409b[409 message]
  PC -- met --> W["UPDATE status · insert financing / settlement / recovery<br/>INSERT audit_log STATUS_CHANGED (+ actor, reason)"]
  W --> OK["COMMIT → 200"]
```

Every error rolls back the whole transaction, so a failed request never leaves a partial record. Because of the row lock, when two partners finance the same receivable at the same time, one gets 200 and the other 409.

## Access control and security

| Role | Can see | Can do |
|---|---|---|
| ORIGINATOR | Its own receivables | Create and edit drafts, add documents, submit |
| DEBTOR | Receivables addressed to it, after DRAFT | Read; edit its own contact details |
| FINANCING_PARTNER | APPROVED receivables, plus the ones it financed | Finance, mark overdue, recovery, settle (its own only) |
| ADMIN | Everything, including duplicate flags | Manage organisations and users, verify, approve, reject, read audit logs and security events |

- **Authentication:** bcrypt password hashes (cost 12), HS256 JWT valid for 15 minutes. The user is re-read on every request, so a disabled account is locked out at once.
- **Brute force:** three login throttles (IP + email, per account, per IP). Every failed login is a `LOGIN_FAILED` security event.
- **Authorisation:** deny by default. Each route lists its roles, and ownership is checked inside the query, so a list never returns rows the caller may not see.
- **Security events:** `LOGIN_FAILED`, `TOKEN_INVALID`, `ACCESS_DENIED` and `ROLE_DENIED`, recorded with user, IP, path and time. Admins read them at `GET /security-events`.
- **Input:** every body and query is validated; unknown fields are stripped, so a non-admin can't set ownership fields. Money is a decimal string, never a float. There's a 1 MB body limit, plus helmet headers and a CORS allow-list.
- **Secrets:** only `*.example` env files are committed, and the app refuses to start without a strong `JWT_SECRET`.

## Duplicate detection

Invoice numbers are normalised before comparison: upper-cased, with spaces and `- _ / . #` removed. So `inv-001`, `INV 001` and `INV/001` are the same invoice.

```mermaid
flowchart TD
  N[New or edited receivable] --> H{"Same originator + debtor +<br/>normalised invoice number exists?"}
  H -- yes --> R["409 Conflict<br/>DUPLICATE_REJECTED audit row<br/>(kept after rollback)"]
  H -- no --> P{"Another originator has the same<br/>debtor + amount + issue date<br/>(not REJECTED)?"}
  P -- yes --> F["201 Created, flagged possibleDuplicate<br/>DUPLICATE_FLAGGED audit row<br/>flag visible to ADMIN only"]
  P -- no --> OK[201 Created]
  F --> AP["Approval needs acknowledgeDuplicate: true<br/>→ DUPLICATE_ACKNOWLEDGED"]
```

- A **hard duplicate** is enforced twice: an application check, then a unique index on `(originator, debtor, normalised number)`, which also catches two requests racing each other.
- A **possible duplicate** is a signal for review, not a block. It could be the same invoice sold by two originators, or a coincidence. The flag is hidden from originators, so one originator never learns about another's invoices.

## Audit trail and data integrity

Each change writes an `audit_log` row **in the same transaction**, recording who acted, their role, the action, the old and new values, the reason and the time.

| Action | Written when |
|---|---|
| `CREATED`, `UPDATED` | A receivable or organisation is created or edited (changed fields only) |
| `STATUS_CHANGED` | Every successful transition |
| `DOCUMENT_ADDED`, `VERIFICATION_ADDED` | A document or verification is recorded |
| `FINANCING_RECORDED`, `SETTLEMENT_RECORDED`, `RECOVERY_RECORDED` | A FINANCED, SETTLED or UNDER_RECOVERY move stores its payload |
| `DUPLICATE_REJECTED`, `DUPLICATE_FLAGGED`, `DUPLICATE_CLEARED`, `DUPLICATE_ACKNOWLEDGED` | Duplicate detection (admin-only) |

The database protects history even from code that bypasses the API:

| Table | Protection (trigger) |
|---|---|
| `audit_log`, `security_event` | No UPDATE, DELETE or TRUNCATE (append-only) |
| `receivable` | No DELETE or TRUNCATE; invoice terms are frozen once it leaves DRAFT |
| `financing`, `settlement` | No UPDATE, DELETE or TRUNCATE |
| `verification`, `document_reference`, `recovery_action` | Insert-only |

Nothing is ever hard-deleted. A wrong receivable is REJECTED, not removed. These protections are covered by [test/integrity.e2e-spec.ts](test/integrity.e2e-spec.ts).

## Digital Receivable Record (DRR)

`GET /receivables/:id/drr` returns the complete record of one receivable. It is built in a single `REPEATABLE READ` snapshot, so every section reflects the same moment.

| Section | Contents |
|---|---|
| `identification` | id, invoice number (raw and normalised), status, verification status; duplicate flag for ADMIN |
| `originator`, `debtor` | Company profile and contact |
| `invoice` | Amount, currency, issue and due dates |
| `documents` | Type, URI, SHA-256, who uploaded it and when |
| `verification` | Each verification: outcome, findings, verifier, time |
| `assignment` | Financing partner of record |
| `financing` | Advance amount, fee rate, reference, time, recorder |
| `settlement` | Amount paid, paid at, payer reference |
| `recovery` | Recovery actions and notes |
| `timestamps` | Created, updated, and every status change with its time |
| `auditHistory` | Every audit row for the receivable (`DUPLICATE_*` rows hidden from non-admins) |

Visible to the receivable's originator, its financing partner and ADMIN. Others get 403 and a security event.

## Error format

Every error uses the same shape. These are real responses:

```jsonc
// 400: POST /receivables with "amount": "-5.00" and dueDate before issueDate
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "details": [
    { "field": "amount", "message": "amount must be a decimal string greater than 0 with at most 2 decimal places, e.g. \"1500.00\"" },
    { "field": "dueDate", "message": "dueDate must be on or after issueDate" }
  ]
}
// 403: originator2 reads originator1's receivable
{ "statusCode": 403, "error": "Forbidden", "message": "You cannot access this receivable", "details": null }
// 409: DRAFT → FINANCED
{ "statusCode": 409, "error": "Conflict", "message": "Cannot move a receivable from DRAFT to FINANCED",
  "details": { "currentStatus": "DRAFT", "requestedStatus": "FINANCED" } }
```

| Status | Meaning |
|---|---|
| 400 | Validation failed; `details` lists each field (including an invalid `Idempotency-Key`) |
| 401 | Missing, expired or invalid token |
| 403 | Role or ownership forbids it (logged as a security event) |
| 404 | No such resource |
| 409 | Duplicate invoice, invalid status move, or unmet precondition |
| 422 | `Idempotency-Key` already used with a different request |
| 429 | Too many login attempts |

## Stack

Node 22 (`.nvmrc`), TypeScript 5.9, NestJS 11, Prisma 6.19, PostgreSQL 16, Jest 30, Supertest 7, JWT (passport-jwt), class-validator, bcrypt, helmet, @nestjs/throttler.

## Setup

Prerequisites: Node 22, Docker with Compose, and `openssl` and `jq` for the samples below.

```bash
git clone https://github.com/KoxyG/Boldfi-task.git && cd Boldfi-task
npm ci                                   # also runs `prisma generate`
cp .env.example .env
cp .env.test.example .env.test
```

In both `.env` and `.env.test`, set:

- `JWT_SECRET`: generate one with `openssl rand -base64 48` (at least 32 characters).
- `SEED_PASSWORD`: at least 12 characters. It becomes the password of every demo login.
- In `.env`, change `POSTGRES_PASSWORD` too, and use the same value in `DATABASE_URL`.

```bash
docker compose up -d postgres            # dev DB on 127.0.0.1:${POSTGRES_PORT:-5432}
npx prisma migrate reset --force         # applies migrations + triggers, then seeds demo data
npm run start:dev                        # http://localhost:3000/api/v1
```

> **Port already in use?** If something else holds 5432, set `POSTGRES_PORT=5434` (for example) in `.env` and use the same port in `DATABASE_URL`.
>
> **Warning:** `prisma migrate reset` drops and recreates the database named in `DATABASE_URL`.

## Environment variables

| Variable | Default (`.env.example`) | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | `test` is used by the E2E suite |
| `PORT` | `3000` | HTTP port |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `boldfi` / `change-me-local-only` / `boldfi` | Used by docker-compose |
| `POSTGRES_PORT` | `5432` | Host port of the dev DB |
| `DATABASE_URL` | `postgresql://…@localhost:5432/boldfi` | Prisma connection |
| `JWT_SECRET` | *(blank, required)* | HS256 signing key, at least 32 characters |
| `JWT_EXPIRES_IN` | `900s` | Access-token lifetime |
| `BCRYPT_COST` | `12` | Password hashing cost (10 in tests) |
| `LOGIN_THROTTLE_LIMIT` / `_TTL` | `5` / `60000` | Login attempts per IP + email, per window (ms) |
| `LOGIN_ACCOUNT_THROTTLE_LIMIT` / `_TTL` | `20` / `900000` | Login attempts per account, from any IP |
| `LOGIN_IP_THROTTLE_LIMIT` / `_TTL` | `30` / `60000` | Login attempts per IP, across accounts |
| `TRUST_PROXY` | `false` | Set to `true` only behind a trusted reverse proxy, so the real client IP is used |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated list of allowed origins |
| `SEED_PASSWORD` | *(blank, required)* | Password for all seeded demo users |

`.env` and `.env.test` are git-ignored. Only the `*.example` files are committed.

## Running

| Command | What it does |
|---|---|
| `npm run start:dev` | Watch mode |
| `npm run build && npm run start:prod` | Compiled build |
| `npm run typecheck` | Type check (`tsc --noEmit`) |
| `npm run db:migrate` / `db:seed` / `db:reset` | Prisma migrate dev, seed, reset |

`GET /api/v1/health` is public. Every other route needs `Authorization: Bearer <token>`.

## Tests

```bash
npm test                                 # unit tests (no DB)
docker compose up -d postgres-test       # tmpfs Postgres on 127.0.0.1:5433, database boldfi_test
npm run test:e2e                         # loads .env.test, resets boldfi_test, runs serially
```

The E2E global setup runs `prisma migrate reset` against **`boldfi_test` only**, the tmpfs container. It refuses to run unless `NODE_ENV=test`. Results and the scenario-to-test map are in [docs/test-results.md](docs/test-results.md).

| Brief scenario | Covered in |
|---|---|
| A: duplicate invoice → 409 plus audit row | `test/receivables.e2e-spec.ts` |
| A2: cross-originator possible duplicate is flagged, not blocked | `test/receivables.e2e-spec.ts` |
| B: DRAFT → FINANCED → 409 | `test/lifecycle.e2e-spec.ts` |
| C: cross-originator read → 403 plus security event | `test/receivables.e2e-spec.ts` |
| D: negative amount or due date before issue date → 400, nothing saved | `test/receivables.e2e-spec.ts` |

Retry safety (`Idempotency-Key`: replay, concurrent retries, 422, rollback hand-off) is covered in `test/idempotency.e2e-spec.ts`; header parsing and the request hash in `src/idempotency/idempotency.spec.ts`.

## Demo logins

Every account's password is the `SEED_PASSWORD` you set.

| Email | Role | Organisation |
|---|---|---|
| `admin@demo.local` | ADMIN | none |
| `originator1@demo.local` | ORIGINATOR | Demo Originator One Ltd (RC-ORIG-0001, NG) |
| `originator2@demo.local` | ORIGINATOR | Demo Originator Two Ltd (RC-ORIG-0002, NG) |
| `debtor1@demo.local` | DEBTOR | Demo Debtor Plc (RC-DEBT-0001, NG) |
| `partner1@demo.local` | FINANCING_PARTNER | Demo Capital Partners (RC-FP-0001, NG) |
| `partner2@demo.local` | FINANCING_PARTNER | Demo Credit Fund (RC-FP-0002, GB) |

## API overview (base `/api/v1`)

| Method and path | Roles |
|---|---|
| `POST /auth/login` | public |
| `GET /auth/me` | any |
| `POST /users` | ADMIN |
| `POST` / `GET /originators`, `GET` / `PATCH /originators/:id` | ADMIN; an ORIGINATOR may read and patch its own (contact fields only) |
| `POST /debtors`, `GET /debtors`, `GET` / `PATCH /debtors/:id` | ADMIN creates; ORIGINATOR lists and reads; DEBTOR reads and patches its own (contact fields only) |
| `POST /receivables`, `PATCH /receivables/:id`, `POST /receivables/:id/documents` | ORIGINATOR (own, DRAFT only for terms), ADMIN |
| `GET /receivables`, `GET /receivables/:id` | any, filtered by visibility |
| `GET /receivables/:id/drr` | ORIGINATOR, FINANCING_PARTNER, ADMIN |
| `POST /receivables/:id/verifications` | ADMIN |
| `POST /receivables/:id/transitions` | ORIGINATOR, FINANCING_PARTNER, ADMIN, per the state machine |
| `GET /audit-logs`, `GET /security-events` | ADMIN |

**Retries.** The four write `POST`s (create, documents, verifications, transitions) accept an optional `Idempotency-Key` header. A retry with the same key and body gets the first success response back and changes nothing, so a timed-out client can retry safely. Without the header, a retried create is rejected as a duplicate invoice and logged as one. Design: [docs/design/idempotency-keys-design.md](docs/design/idempotency-keys-design.md).

**Visibility.**

- An ORIGINATOR sees its own receivables.
- A DEBTOR sees receivables addressed to it, once they leave DRAFT.
- A FINANCING_PARTNER sees APPROVED receivables and the ones it financed.
- An ADMIN sees everything.

**Lifecycle and errors.** See [Receivable lifecycle](#receivable-lifecycle), [How a status change is processed](#how-a-status-change-is-processed) and [Error format](#error-format).

## curl walkthrough

These steps run against a freshly reset dev DB with the app running.

```bash
B=http://localhost:3000/api/v1
PW='<your SEED_PASSWORD>'
login() { curl -s -X POST $B/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1\",\"password\":\"$PW\"}" | jq -r .accessToken; }
O1=$(login originator1@demo.local); O2=$(login originator2@demo.local); ADMIN=$(login admin@demo.local)
DEBTOR=$(curl -s $B/debtors -H "Authorization: Bearer $O1" | jq -r '.items[0].id')
INV="INV-$(date +%s)"
BODY="{\"debtorId\":\"$DEBTOR\",\"invoiceNumber\":\"$INV\",\"amount\":\"150000.00\",\"currency\":\"NGN\",\"issueDate\":\"2026-12-01\",\"dueDate\":\"2027-02-28\"}"
```

| # | Request | Expected |
|---|---|---|
| 1 | `curl -s -o /dev/null -w '%{http_code}\n' $B/health` | `200` |
| 2 | `login` above (or `curl … /auth/login` with a wrong password) | `200` with `accessToken` (`401` for a wrong password, plus a `LOGIN_FAILED` security event) |
| 3 | `RX=$(curl -s -X POST $B/receivables -H "Authorization: Bearer $O1" -H 'Content-Type: application/json' -d "$BODY" \| jq -r .id)` | `201`, status `DRAFT` |
| 4 | Same POST again with `-w '%{http_code}'` (scenario A) | `409`, `details[0].field = "invoiceNumber"`, plus a `DUPLICATE_REJECTED` audit row |
| 5 | `curl -s -X POST $B/receivables/$RX/transitions -H "Authorization: Bearer $O1" -H 'Content-Type: application/json' -d '{"toStatus":"FINANCED","reason":"skip ahead","financing":{"advanceAmount":"100000.00","feeRate":"0.025","currency":"NGN","reference":"FIN-1"}}'` (scenario B) | `409`, `"Cannot move a receivable from DRAFT to FINANCED"`. The request shape is validated first, so without the `financing` payload you get `400` instead |
| 6 | `curl -s -w '%{http_code}' $B/receivables/$RX -H "Authorization: Bearer $O2"` (scenario C) | `403`, plus an `ACCESS_DENIED` security event |
| 7 | POST with `"amount":"-5.00"`, or `"dueDate":"2026-11-01"` (scenario D) | `400` with `details`; no row created |
| 8 | `curl -s "$B/audit-logs?entityId=$RX" -H "Authorization: Bearer $ADMIN"` | `200`, `CREATED` plus `DUPLICATE_REJECTED` rows |
| 9 | `curl -s "$B/security-events?type=ACCESS_DENIED" -H "Authorization: Bearer $ADMIN"` | `200`, includes the step 6 event |
| 10 | `curl -s $B/receivables/$RX/drr -H "Authorization: Bearer $O1"` | `200`, the DRR |

## Demo script

This follows the brief's demonstration list. Run the Postman collection folders in order, or use the curl walkthrough.

| # | Brief item | How |
|---|---|---|
| 1 | Setup and execution | [Setup](#setup), then `GET /health` |
| 2 | Originator and debtor creation | Postman folders 2–3 (admin `POST /originators`, `POST /debtors`) |
| 3 | Receivable registration | Folder 5, or curl step 3 |
| 4 | Status updates | Folder 6: DRAFT → SETTLED |
| 5 | DRR retrieval | Folder 8, or curl step 10 |
| 6 | Audit trail | Folder 9, or curl step 8 (`GET /audit-logs`) |
| 7 | Validation and exception handling | Folder 7, scenarios A, B and D; curl steps 4, 5 and 7 |
| 8 | API functionality | Swagger UI at `/docs` (Authorize with a token from `/auth/login`) |
| 9 | Security and access control | Folder 7, scenario C; curl steps 6 and 9; `GET /security-events` |

## Project structure

```
prisma/            schema.prisma · migrations (incl. triggers and CHECKs) · seed.ts
src/
  auth/            login, JWT strategy, guards, throttling
  users/           user provisioning
  parties/         shared originator/debtor logic
  originators/  debtors/
  receivables/     service, transitions, state machine, duplicate detector, DRR, access rules
  audit/           audit log, security events, admin read API
  idempotency/     Idempotency-Key header, request hash, replay inside the write's transaction
  common/          money/date rules, validators, error filter, pagination
  config/          env validation
test/              E2E suites (Supertest) + helpers; unit specs sit next to the code
docs/              design, ERD, architecture, delivery plan, test results, Postman, EGM reviews
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `port is already allocated` on `docker compose up` | Another Postgres uses 5432: set `POSTGRES_PORT` (and the port in `DATABASE_URL`) to a free port |
| App stops with `Invalid environment configuration` naming `JWT_SECRET` | Set it to at least 32 characters (`openssl rand -base64 48`) |
| Seed fails on `SEED_PASSWORD` | Set it to at least 12 characters |
| `npm run test:e2e` cannot connect | Run `docker compose up -d postgres-test` and check `.env.test` points to port 5433 |
| Login returns 429 | The login throttle is active; wait for the window (1 minute per IP + email, 15 minutes per account) |
| `DELETE`/`UPDATE` fails with "… is not allowed" in `psql` | Intended: the integrity triggers block it |

## Known limitations

- **No file storage.** A document is a reference: an `https://` or `s3://` URI plus a SHA-256 hash. The file itself is not uploaded.
- **Tokens.** Access tokens only: no refresh tokens and no server-side revocation. A disabled user's token is rejected, because the guard re-reads the user.
- **Throttling** is held in memory, so the limits apply per instance. The per-account login limit also lets someone who knows an email lock that account out for the window (§13 of the design doc).
- **Free-text `reason` and `findings` are visible** to every party who can see the receivable. Don't put confidential notes there.
- **Audit ordering.** Audit timestamps are the transaction start time (`now()`), so rows from one transaction share a timestamp. The id is the tie-breaker.
- **Single reads.** These return 404 for an unknown id and 403 for a known id you may not see. Ids are random UUIDs.
- **Triggers can be dropped.** The append-only and no-delete triggers block the application and accidental SQL. A database owner can still drop them. Production would use a separate, less-privileged app role.
- **Swagger is public.** `/docs` needs no authentication. Gate it or turn it off in production.
- **npm audit.** It reports 4 high findings, all in the Prisma **CLI** (`prisma` → `@prisma/config` → `effect`, `deepmerge-ts`). The CLI is a dev dependency; `@prisma/client` lists it as an optional peer, so `npm audit --omit=dev` still shows it, but the running app never loads it. The fix is Prisma 7, a major upgrade that is out of scope here. There are also 19 moderate findings in Jest and Nest CLI dev tooling.
- **Prisma deprecation warning.** Prisma warns that `package.json#prisma` (the seed config) is deprecated in favour of `prisma.config.ts`. The warning is harmless on 6.x.
- **Single currency per receivable.** There is no FX. Financing and settlement amounts must use the receivable's currency.
- **Idempotency keys never expire.** Every keyed write leaves a row with the saved response. Production would expire keys after 24 hours. A replay is not marked by a response header.

## Third-party code and AI disclosure

- Open-source libraries only, as listed in `package.json`. No code was copied from other projects.
- The design doc was reviewed with the EGM review plugin; its reports are in [docs/reviews/egm/](docs/reviews/egm/).
- I own the design decisions and trade-offs, and the final code.
