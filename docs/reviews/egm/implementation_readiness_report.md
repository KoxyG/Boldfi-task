# Stage 9: Implementation Readiness Test (round 1)

- **Target:** `docs/design/receivables-module-design.md`, DetailedRange lines 329-397 (`## 14. Implementation plan`). Reviewers could read lines 1-328 to check the plan against the spec.
- **Goldfish context:** `docs/assessment-brief.md`. The repo has no application code yet (only `README.md` and `docs/`).
- **Reviewers:** `egm-implementation-readiness` (implementation-readiness-standard), `egm-codebase-details` (implementation-readiness-standard), `egm-style` (persona rules only)
- **Finding IDs:** IR = implementation readiness, GF = codebase details, S9 = style.

## Round status

| Reviewer | Status | 🔴 | 🟡 | 🟢 |
|---|---|---|---|---|
| egm-implementation-readiness | completed | 3 | 10 | 4 |
| egm-codebase-details | completed | 2 | 17 | 7 |
| egm-style | completed | 0 | 6 | 9 |

**Round 1 is not clean.** Both technical reviewers say the plan is **not ready to implement**.

## Consolidated themes (deduplicated)

| # | Theme | Sev | Raw findings |
|---|---|---|---|
| R1 | No exact file paths, and no Create/Modify markers. Most steps name components instead of files, so the implementer has to design the module layout | 🔴 | IR-01, GF-01, GF-03 |
| R2 | No dependency list or pinned versions. The Prisma major version decides the setup (config file, driver adapter, ESM client, whether reset runs the seed); `@nestjs/throttler` v5+ takes milliseconds | 🔴 | IR-02, GF-02 |
| R3 | The Prisma schema is left to the implementer: `@@map` to the snake_case names the triggers and tests use, `@db.Uuid`, `@db.Date`, enum values, `feeRate` scale, User fields and the one-link CHECK, FinancingPartner fields, `uploadedAt`, `Verification.source` | 🔴 | IR-03, GF-07 |
| R4 | The P2002 rule conflicts with the duplicate audit. A global filter can't write `DUPLICATE_REJECTED` (no actor or payload). The aborted transaction can't be reused. With driver adapters, the constraint name is not in `meta.target`. The `DUPLICATE_REJECTED` row's `entityId` and `changes` are undefined | 🟡 | IR-05, GF-04, GF-19 |
| R5 | CHECK and trigger violations, P2003 and P2025 are unmapped, so they return 500. The money regex accepts `"0"`, which hits the CHECK and returns 500 instead of 400 | 🟡 | GF-05 |
| R6 | `Prisma.Decimal` serialises `1500.00` as `"1500"`. A single `toFixed(2)` mapper is needed | 🟡 | GF-06 |
| R7 | **TRUNCATE bypasses the DELETE triggers on financial tables.** Statement-level TRUNCATE guards are needed on receivable, financing and settlement. The trigger SQL and the `--create-only` migration procedure are missing. App-only vs DB-enforced invariants are unstated | 🟡 | IR-04, GF-08 |
| R8 | Locked-write helper: no signature, raw SQL, `::uuid` cast, timeout or 404 behaviour, and the ownership check must run inside the lock. **The concurrency test as written can pass legitimately twice** (FINANCED→OVERDUE then →SETTLED); it must send the same transition twice | 🟡 | IR-06, GF-17 |
| R9 | The order of checks (401→403→404→403→400→409) is undefined. It's unclear who writes security events and how the type reaches them. `TOKEN_INVALID` needs `handleRequest` overridden. Global guard and `@Public()` setup, JWT claims, `algorithms: ['HS256']`, constant-time login | 🟡 | IR-07, GF-10 |
| R10 | Login throttle: no library or IP+email tracker, a 429 shape and security-event rule are needed, and **it will trip inside E2E** when tests log in repeatedly from 127.0.0.1 | 🟡 | GF-09 |
| R11 | Request and response contracts: DTO fields, the transition body that changes shape by `toStatus`, `exceptionFactory` flattening, `whitelist` vs "ignored" ownership fields, the `dueDate >= issueDate` validator, date format, pagination defaults and envelope, audit endpoint filters | 🟡 | IR-08, GF-16, GF-19 |
| R12 | Env vars and config are not listed. The mechanism that points E2E at the test DB is missing (`.env.test`, `globalSetup`, `dotenv-cli`) | 🟡 | IR-09, GF-13, GF-14 |
| R13 | **Seed passwords would be committed, which the brief forbids.** Seed contents, idempotency, the runner, and whether the reset runs the seed are all unstated. No test login helper | 🟡 | IR-10, GF-15 |
| R14 | Steps aren't independently testable: all tests are deferred to Step 8. Step 3's `ROLE_DENIED` check is impossible because no role-restricted route exists yet. "Done when" checks are vague ("works end to end", "holds", "every error", "working demo") | 🟡 | IR-11, GF-11, GF-12, S9-01..04, S9-08..11, S9-13 |
| R15 | Test plan gaps: `security_event` and financial-table triggers, PATCH re-check and `DUPLICATE_CLEARED`, documents after UNDER_VERIFICATION, the OVERDUE date, `advance > amount`, `amountPaid ≠ amount`, missing `acknowledgeDuplicate`, the P2002 race, `TOKEN_INVALID`, debtor DRR denial, money format, duplicate fields leaking into `changes` | 🟡 | IR-12 |
| R16 | Role-based response shaping (duplicate fields, financing hidden from the receivable resource) needs one named presenter or serializer | 🟡 | GF-18 |
| R17 | The ER diagram is promised in §4 but no step produces it | 🟡 | IR-13 |
| R18 | The drop-order fallbacks don't say which spec lines, tests and §13 rows to change. "Keep only the §13 risk row" would make that row false | 🟡 | S9-05, S9-14, IR-16 |
| R19 | "Before push" names tools without commands, and the voice switches to "you". The Task 1 and Task 6 docs have no paths or done-when | 🟡 | S9-06, IR-17, GF-26 |
| R20 | `verificationStatus` arrives in Step 6 but reads are built in Step 5. The source of the DRR status-change timestamps is undefined | 🟢 | IR-14, IR-15 |
| R21 | Wiring details: scaffold with the Nest CLI, `setGlobalPrefix` vs the Swagger path, helmet CSP vs Swagger UI, the 1 MB body limit (the default is 100 kb) and the 413 shape, terminus for `/health`, exact commands, pinned PG image, test output and Postman paths | 🟢 | GF-20..25, S9-12 |
| R22 | Wording: "Files" lists behaviours, "reviewed commit", "time-box: ~1 hour" | 🟢 | S9-07, S9-13, S9-15 |

## Orchestrator notes (not from the reviewers)

- **How strict the standard is.** The implementation-readiness standard uses a "Zero-Decision Rule": the plan must name every file, dependency and schema field. Meeting R1-R3 in full would mean pasting the whole `schema.prisma`, a dependency table and a file table into the design doc. For a 6-8 hour assessment, a cheaper fix that still works is to make Step 1 and Step 2 *produce* those artefacts (pinned `package.json`, full `schema.prisma`) as their first output, and state the module layout and naming rule once. That is your call.
- **Highest-value findings.** These would cause wrong behaviour or failing tests on the first try: R4 (P2002 and the audit row), R5 (500s from CHECK and trigger errors), R6 (Decimal formatting), R7 (TRUNCATE bypass), R8 (the concurrency test is wrong), R10 (the throttle breaks E2E), R13 (committed seed passwords).
- **Unverified claims.** GF-02's statements about Prisma 7 (required `prisma.config.ts` and driver adapter, ESM client, seed no longer run on reset) are hedged by the reviewer ("as far as I know"). Check them against the Prisma release notes for the version you pin before you rely on them.
- **The "Before push" line (R19)** comes from your own workflow rules. If the doc is for assessors, consider moving that line out of the doc and into your own notes, rather than expanding it.

---

## Raw findings: egm-implementation-readiness

**Verdict:** not ready (3 🔴, 10 🟡, 4 🟢).

- **IR-01 🔴 No exact file list** (333-384).
  - **Problem:** Steps 3-8 name components, not paths. There is no Jest config, `test/` layout, Swagger setup or Postman filenames.
  - **Fix:** For each step, add a `path | create/modify | purpose` table. The reviewer gave example paths under `src/common/`, `src/auth/`, `src/receivables/`, `prisma/migrations/`, `test/` and `docs/postman/`.
- **IR-02 🔴 Dependencies not chosen or pinned.** Choices left open:
  - validation library
  - JWT approach
  - bcrypt vs bcryptjs
  - throttler
  - helmet, swagger, config
  - test tooling
  - decimal library
  - ERD tool
  - Node, PG, Nest and Prisma versions

  **Fix:** add a dependency table, `.nvmrc`/`engines`, and the PG image tag.
- **IR-03 🔴 Schema left to the implementer.** Undecided items:
  - User fields and how the "exactly one link" rule is enforced
  - FinancingPartner fields
  - contact column names
  - enum names and values (including audit actions)
  - `@@map` for snake_case (the triggers depend on it)
  - date column types (they decide the OVERDUE comparison)
  - `entityId` type
  - `uploadedAt`, `Verification.source`
  - audit index for DRR reads

  **Fix:** put the full `schema.prisma`, or a field-by-field table, in the plan.
- **IR-04 🟡 `integrity_guards` has no SQL or procedure.**
  - **Problem:** No `--create-only` steps, no trigger or function names. Unclear whether `advance ≤ amount` (two tables), `feeRate` 0-1, `amountPaid = amount` and the User single-link rule are DB- or app-enforced.
  - **Fix:** give the full SQL, or list every constraint and trigger, and say which rules are app-only.
- **IR-05 🟡 P2002 vs the duplicate audit.**
  - **Problem:** A global filter can't write `DUPLICATE_REJECTED`. The row's `entityId`, `changes` and `reason` are undefined, and so is the reason on create and PATCH.
  - **Fix:** the receivables service catches P2002 on the named index, writes the audit row outside the rolled-back transaction, and throws 409. The filter is only a fallback.
- **IR-06 🟡 The locked-write helper has no contract.**
  - **Fix:** define `withLockedReceivable<T>(id, allowedStatuses, fn)` with the exact `$queryRaw`, the transaction options, and the 404/409 behaviour.
- **IR-07 🟡 Order of checks and error codes undefined.**
  - **Problem:**
    - A DEBTOR asking for DRAFT→FINANCED: 403 or 409?
    - Validation before ownership skips the security event.
    - A missing id: 404 or 403?
    - The 429 shape and security event are undefined.
    - Who writes security events is undefined.
  - **Fix:** fix the order: 401 → 403 role → 404 → 403 ownership → 400 → 409 → 409. Write events in the filter from a `ForbiddenWithEvent(type)` exception.
- **IR-08 🟡 Request and response contracts missing.**
  - **Problem:** No DTOs or response shapes for login, me, users, receivables, documents, verifications and transitions. The list envelope, pagination defaults and sort order are missing, and so are the audit endpoint filters. Date validation (past or future, format) is undefined; E2E needs a past `dueDate` to reach OVERDUE.
  - **Fix:** a DTO table and response shapes for each endpoint.
- **IR-09 🟡 Config and env vars not defined.**
  - **Problem:** No variable list, no E2E switch to `:5433`, no fail-fast on a missing secret.
- **IR-10 🟡 Seed credentials and test fixtures undecided.**
  - **Problem:** Seed emails and passwords aren't given; the brief says not to commit passwords. E2E depends on the seed. Unclear whether reset runs the seed. There is no login helper.
- **IR-11 🟡 Checkpoints can't be verified.**
  - **Problem:** Step 3's `ROLE_DENIED` check has no role-restricted route to test. All automated tests are deferred to Step 8. The output path is unnamed.
  - **Fix:** each step adds its own specs and "done" means those specs pass.
- **IR-12 🟡 The test plan doesn't cover the spec's promises.**
  - **Problem:**
    - The expected result for invalid pairs is not given.
    - The concurrency transition is unnamed.
    - No tests for the `security_event` triggers or financial-table DELETE.
    - None of the spec behaviours listed in R15 is tested.
  - **Fix:** list each test case by file, name, setup, request and assertions.
- **IR-13 🟡 The ER diagram is promised but not produced.**
  - **Fix:** name the tool, output path and command.
- **IR-14 🟢** `verificationStatus` arrives in Step 6, after reads are built in Step 5. Move the mapping into Step 5.
- **IR-15 🟢** The DRR status-change times have no stated source. Derive them from `audit_log` transition rows as `[{status, at}]`.
- **IR-16 🟢** The drop-order fallbacks don't list which spec lines, files and tests to change.
- **IR-17 🟢** The Task 1 and Task 6 docs have no paths or done-when. The review tools are unnamed, and the approver is unstated.

## Raw findings: egm-codebase-details

**Verdict:** not ready (2 🔴, 17 🟡, 7 🟢). The repo has nothing to reuse, and there are no references to files that don't exist.

- **GF-01 🔴 No exact file paths** (same as IR-01).
  - **Example layout:** `src/common/filters/all-exceptions.filter.ts`, `src/common/pipes/validation.factory.ts`, `src/auth/{...}.ts`, `src/prisma/{prisma.module,prisma.service}.ts`, `src/receivables/{..., locked-write.ts, duplicate-detector.ts, invoice-number.ts, receivable-state-machine.ts, drr.service.ts}`, `dto/*.dto.ts`, `test/jest-e2e.json`, `test/global-setup.ts`, `test/*.e2e-spec.ts`.
- **GF-02 🔴 No library versions.**
  - **Problem:** Prisma 7 changes the setup: `prisma.config.ts`, a driver adapter, an ESM client that conflicts with ts-jest CommonJS, seed config moving out of `package.json`, and possibly no automatic seed on reset (the reviewer is unsure). `@nestjs/throttler` v5+ uses `ttl` in ms. bcrypt and bcryptjs install differently.
  - **Fix:** a pinned dependency table (Nest 11, throttler 6, Prisma 6.x or 7.x with its setup spelled out, `tsx` for the seed, `postgres:16`), plus the Node version and a lockfile.
- **GF-03 🟡 No Create/Modify markers.** `app.module.ts` and `main.ts` change in Steps 3-7, and those changes are never listed.
- **GF-04 🟡 Global P2002→409 vs the duplicate audit.**
  - **Problem:** The interactive transaction is aborted after a unique violation, so the audit row can't be written through `tx`. With driver adapters, the constraint name is in `meta.driverAdapterError.cause.constraint`, not `meta.target`.
  - **Fix:** `ReceivablesService.create` and `update` catch P2002, identify the index by an explicit `map: "receivable_dup_key"`, write the audit row via the root client, and throw `ConflictException`. The filter maps other P2002s to a generic 409.
- **GF-05 🟡 CHECK (23514) and trigger (P0001) errors arrive as `PrismaClientUnknownRequestError` or P2010 and return 500.**
  - **Problem:** P2003 and P2025 are unmapped. The regex accepts `"0"` and `"0.00"`, which then hit the CHECK.
  - **Fix:** a positive-money validator, P2003→400, P2025→404, and unknown errors→500 in the §9 format with no SQL leaked.
- **GF-06 🟡 Decimal formatting.** `toJSON`/`toString` drop trailing zeros.
  - **Fix:** `src/common/money.ts` with `toMoney = d => d.toFixed(2)`, used by every mapper. State the `feeRate` scale.
- **GF-07 🟡 Prisma schema undecided.**
  - **Problem:** The default table name is `"AuditLog"`, not `audit_log`. `String @default(uuid())` without `@db.Uuid` is `text`, which breaks `::uuid` casts in raw SQL. Dates, enums, `feeRate` precision, `duplicateOfId` nullability, `Verification.source` and the User fields and CHECK are also undecided.
  - **Fix:** the full schema with `@@map`/`@map`, `@db.Uuid`, `@db.Decimal(18,2)`, `@db.Decimal(5,4)`, `@db.Date`, and named uniques and indexes.
- **GF-08 🟡 TRUNCATE bypasses the row-level DELETE triggers.** `TRUNCATE receivable CASCADE` wipes the financial tables without an error.
  - **Fix:** statement-level `BEFORE TRUNCATE` triggers on receivable, financing and settlement, one shared `raise_immutable()` function, and `prisma migrate dev --create-only --name integrity_guards`.
- **GF-09 🟡 Login throttle.**
  - **Problem:** The library is unnamed. The default tracker is `req.ip`, so IP+email needs a `getTracker` override. The guard runs before the ValidationPipe. The 429 format is undefined. E2E logins from 127.0.0.1 will hit 429.
  - **Fix:** `@nestjs/throttler` with a named `login` throttler `{ttl: 60_000, limit: 5}`, a `LoginThrottlerGuard`, a configurable limit, and one login per user per spec file in `beforeAll`.
- **GF-10 🟡 Security event mechanism.**
  - **Problem:** `AuthGuard('jwt')` drops `info` unless `handleRequest` is overridden. Undecided: where events are written, `APP_GUARD` plus `@Public()`, the JWT claims, `algorithms: ['HS256']`.
  - **Fix:** the guards throw exceptions carrying the `securityEvent` type, and the global filter writes one row through the root client. Claims `{sub, role, orgId, orgType}`. Compare against a dummy hash for unknown emails.
- **GF-11 🟡 Step 3's `ROLE_DENIED` check can't be tested.** Move `POST /users` into Step 3, or use a `RolesGuard` unit test.
- **GF-12 🟡 Testing deferred to Step 8.**
  - **Fix:** move the scenarios into the steps that build them: A, A2 and D in Step 5; B and concurrency in Step 6; C and C2 in Steps 5-6; integrity in Step 2. Give each step a command.
- **GF-13 🟡 Test DB setup unspecified.**
  - **Fix:** `.env.test` (`:5433`), `test/global-setup.ts` running `migrate reset --force` with seed behaviour stated for the pinned version, `jest-e2e.json` with `globalSetup`, and `test:e2e` via `dotenv -e .env.test`.
- **GF-14 🟡 Env vars.**
  - **Fix:** list `DATABASE_URL`, `JWT_SECRET` (at least 32 chars), `JWT_EXPIRES_IN=900s`, `CORS_ORIGINS`, `PORT`, `BCRYPT_COST`, `LOGIN_THROTTLE_LIMIT`, `LOGIN_THROTTLE_TTL_MS`, `SEED_PASSWORD`. Use `@nestjs/config` with `src/config/env.validation.ts`.
- **GF-15 🟡 The seed would commit passwords, which the brief forbids.**
  - **Fix:** `SEED_PASSWORD` from env, an idempotent `upsert`, `npx prisma db seed` run via `tsx`, and the seeded emails and orgs listed in the plan.
- **GF-16 🟡 ValidationPipe and DTO design.**
  - **Problem:** Undecided: `details` flattening for nested fields; `whitelist` vs `forbidNonWhitelisted` (§3's "ignored" rules out forbidding); `@ValidateIf`, `@ValidateNested` and `@Type` for the transition body; a custom `dueDate >= issueDate` validator; strict ISO date-only; query coercion; pagination defaults and maximum.
  - **Fix:** `new ValidationPipe({ whitelist: true, transform: true, exceptionFactory })`, with defaults page=1, size 20, max 100.
- **GF-17 🟡 Locked write.**
  - **Problem:** It needs `$transaction(async tx => tx.$queryRaw\`SELECT ... FROM receivable WHERE id = ${id}::uuid FOR UPDATE\`)`. The status check must use the returned row. The helper needs 404 handling and `timeout`/`maxWait` (defaults 5 s and 2 s). The role and partner check must run inside the lock. **The concurrency test must send the same transition twice** (for example two partners both financing).
- **GF-18 🟡 Role-based response shaping.**
  - **Fix:** one presenter (`receivable.presenter.ts`, `toReceivableResponse(r, role)`) or `ClassSerializerInterceptor` with groups. Name the audit filter function.
- **GF-19 🟡 Audit endpoints and the `DUPLICATE_REJECTED` row.**
  - **Fix:** filters `entity, entityId, action, actorId, from, to, page, pageSize`, sorted by `createdAt desc`. The duplicate row has `entity='Receivable'`, `entityId` = the existing receivable, `changes={attempted:{...}}` and `reason='hard duplicate'`.
- **GF-20 🟢** Scaffold with `npx @nestjs/cli new . --package-manager npm --strict`.
- **GF-21 🟢** `setGlobalPrefix('api/v1')`. Swagger at `/docs` is not prefixed unless `useGlobalPrefix`. Check helmet's CSP against Swagger UI.
- **GF-22 🟢** The default body limit is 100 kb. Use `app.useBodyParser('json', { limit: '1mb' })` and map the 413 to the §9 format.
- **GF-23 🟢** Use `@nestjs/terminus` for `/health`, or say it is static.
- **GF-24 🟢** Give exact commands, and pin `postgres:16-alpine`.
- **GF-25 🟢** Name the test output file and the Postman file names.
- **GF-26 🟢** The review tools are unnamed, and the Task 1 and Task 6 paths are missing.

## Raw findings: egm-style

**Verdict:** no Blockers. The section is dry and direct. The problems are vague done-when checks and some overloaded wording.

- **S9-01 🟡 (371).** "DRAFT → … → SETTLED works end to end" hides which path is tested, and "step" is overloaded.
  - **Rewrite:** name both paths (the happy path, and FINANCED→OVERDUE→UNDER_RECOVERY→SETTLED). Each transition writes one audit row.
- **S9-02 🟡 (357).** "The §9 role table holds" can't be tested.
  - **Rewrite:** 2xx for the listed roles and 403 for all others; PATCH writes old and new values.
- **S9-03 🟡 (352).** "Every error matches" can't be checked at Step 3.
  - **Rewrite:** name the 400, 401, 403 and 409 cases.
- **S9-04 🟡 (385).** "Someone… working demo" has no pass or fail.
  - **Rewrite:** on a fresh clone, the README commands bring the app up and each curl sample returns the response shown.
- **S9-05 🟡 (391).** "Keep only the §13 risk row" is ambiguous, and dropping the feature makes that row false.
  - **Rewrite:** change the row's handling to "not built; documented risk only".
- **S9-06 🟡 (396-397).** Undefined tool names, an unexplained "(medium)", a voice switch to "you", and no diff base.
  - **Rewrite:** name the tools and the base (`main`), and say the author decides and records rejected findings.
- **S9-07 🟢 (360-363).** "Files" mixes files and behaviours. Split it into Files and Behaviour.
- **S9-08 🟢 (364-365).** "Survives" and "hidden" are looser than test A2. Reuse the exact A2 criteria.
- **S9-09 🟢 (376).** "The DRR has… access rules" uses the wrong verb.
- **S9-10 🟢 (344).** "Run clean" doesn't name the commands or what success means.
- **S9-11 🟢 (336-337).** "Serve" doesn't say what success means (200 / the Swagger UI loads).
- **S9-12 🟢 (380).** The test output location is unnamed.
- **S9-13 🟢 (330).** "Reviewed commit" and "its checks" are vague.
- **S9-14 🟢 (392-394).** Fallback items don't name the sections they change. Dropping pagination conflicts with the §9 query params.
- **S9-15 🟢 (388).** "time-box: ~1 hour" is a fragment.

## Failed reviewers
None.
