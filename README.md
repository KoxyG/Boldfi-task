# BoldFi Digital Receivables Module

A NestJS + Prisma + PostgreSQL API for originating, verifying, financing and settling trade receivables. It has role-based access, a central lifecycle state machine, duplicate detection, an append-only audit trail and a Digital Receivable Record (DRR) per receivable.

- Design: [docs/design/receivables-module-design.md](docs/design/receivables-module-design.md) · ERD: [docs/erd.md](docs/erd.md)
- Test results: [docs/test-results.md](docs/test-results.md) (217 tests: 61 unit, 156 E2E)
- API docs: Swagger UI at `http://localhost:3000/docs` · Postman: [docs/postman/](docs/postman/)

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

**Visibility.**

- An ORIGINATOR sees its own receivables.
- A DEBTOR sees receivables addressed to it, once they leave DRAFT.
- A FINANCING_PARTNER sees APPROVED receivables and the ones it financed.
- An ADMIN sees everything.

**Lifecycle.**

```
DRAFT → SUBMITTED → UNDER_VERIFICATION → VERIFICATION_COMPLETED → APPROVED → FINANCED → SETTLED
SUBMITTED | UNDER_VERIFICATION | VERIFICATION_COMPLETED → REJECTED
FINANCED → OVERDUE → UNDER_RECOVERY;   OVERDUE | UNDER_RECOVERY → SETTLED
```

Every transition needs a `reason`. If the move is not in the table, the API returns **409**. If your role may not make the move, it returns **403**. FINANCED needs a `financing` payload, SETTLED a `settlement` payload, and UNDER_RECOVERY a `recovery` payload.

**Errors.** Every error has the shape `{ "statusCode", "error", "message", "details" }`. For validation errors, `details` is a list of `{ field, message }`.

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

## Third-party code and AI disclosure

- Open-source libraries only, as listed in `package.json`. No code was copied from other projects.
- **AI assistance:** I built this with **Claude Code** (Anthropic) as a pair programmer. Claude drafted the design doc, the code, the tests and this README in small steps. I reviewed each step and approved it before it was saved and committed.
- Claude's automated code and security review ran on each PR.
- The design doc was reviewed with the EGM review plugin; its reports are in [docs/reviews/egm/](docs/reviews/egm/).
- I own the design decisions and trade-offs, and the final code.
