Status: resolved. The user replied "auto accept". All 20 PROPOSE FIX items were applied: §14 was replaced with Appendix A, and edits B1-B9 were made. One addition to Appendix A: Step 9 keeps the README contents list (setup, env vars, run, tests, demo logins, curl samples, limitations, third-party and AI disclosure) from the old §14. Skipped: ESCALATE Issue 19 ("Before push" line, unchanged, pending the user's decision (a) or (b)) and the DECLINE part of Issue 21 (`@nestjs/terminus`). After the edits, §14 starts at line 344 and the doc is 598 lines.

# Goldfish Annotated Review Report

**Target:** `docs/design/receivables-module-design.md` (DetailedRange lines 329-397, `## 14. Implementation plan`, plus the spec lines the plan depends on)
**Source findings:** `implementation_readiness_report.md` (Stage 9, round 1). The themes R1-R22 group the 58 raw findings (IR-*, GF-*, S9-*).

**Tally:** 20 PROPOSE FIX · 0 CONTEST · 1 ESCALATE · 1 DECLINE (part of a Nit theme)

**How the fixes are organised:** most findings are about §14, so the fix is a single **replacement of §14** (Appendix A). A few spec lines outside §14 change as well (Appendix B, edits B1-B9). Each finding below says which part of the appendices resolves it.

**Approach to the three Blockers (R1-R3):** the fix is concrete without pasting the whole schema into the doc:
- a pinned dependency table
- a module layout tree with file names
- a schema-conventions list that settles every decision the reviewers named

The full `schema.prisma` and `package.json` then become Step 1 and Step 2 outputs. If you want the full schema inline instead, say so; that is a bigger edit.

---

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** [Lines 329-397](../../design/receivables-module-design.md#L329-L397) (§14, every step)
*   **Discrepancy Description:** R1. There is no exact file list and no Create/Modify markers. Steps 3-8 name components ("the exception filter", "controller, service and DTOs", "the locked-write helper") rather than paths. `main.ts` and `app.module.ts` change in later steps without being listed. (IR-01, GF-01, GF-03)
*   **Rationale:** The standard requires exact repo-relative paths that can serve as a write allowlist. As written, the implementer has to design the module layout.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. One layout tree, plus per-step file lists that use it, removes the guesswork for little cost.
*   ***Proposed Edit:***
    *   Location: §14
    *   Change: Appendix A, §14.2 "Module layout" (a tree with every file) and the per-step **Files** lists. Each step says that `src/main.ts` and `src/app.module.ts` are modified whenever a module or global is added.

### [Issue 2] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** [Lines 329-337](../../design/receivables-module-design.md#L329-L337) (§14 Step 1)
*   **Discrepancy Description:** R2. No dependency list or versions. The Prisma major version decides the setup (Prisma 7: `prisma.config.ts`, a driver adapter, an ESM client, and how the seed runs on reset). `@nestjs/throttler` v5+ takes `ttl` in milliseconds. (IR-02, GF-02)
*   **Rationale:** Choosing a dependency is a design decision. Commands and reset behaviour differ by version.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The fix pins **Prisma 6** on purpose: classic `prisma-client-js` generator, CommonJS (works with ts-jest), and `migrate reset` runs the seed. This sidesteps the Prisma 7 questions the reviewer was unsure about. Majors are pinned where behaviour depends on them. Everything else is locked by `package-lock.json`.
*   ***Proposed Edit:***
    *   Location: §14
    *   Change: Appendix A, §14.1 "Toolchain and dependencies".

### [Issue 3] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** [Lines 71-93](../../design/receivables-module-design.md#L71-L93) (§4) and [338-345](../../design/receivables-module-design.md#L338-L345) (Step 2)
*   **Discrepancy Description:** R3. The schema is left to the implementer. Open decisions:
    *   `@@map` to the snake_case names that the triggers and tests use
    *   the `@db.Uuid` type (a plain `text` column breaks `::uuid` casts)
    *   date column types
    *   enum values, including audit actions
    *   the `feeRate` scale
    *   User fields and the "exactly one link" rule
    *   FinancingPartner fields
    *   `uploadedAt`
    *   `Verification.source`
    *   the audit index

    (IR-03, GF-07)
*   **Rationale:** Choosing a database schema is named as an automatic fail.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. Every decision the reviewers listed is settled in a conventions list. Writing the schema is then mechanical.
*   ***Proposed Edit:***
    *   Location: §14 and §4 line 71
    *   Change:
        *   Appendix A, §14.3 "Schema conventions".
        *   Appendix B, edit B1: the ER diagram becomes a Mermaid file kept in `docs/erd.md` (this also fixes R17).

### [Issue 4] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 158-165](../../design/receivables-module-design.md#L158-L165) (§6) and [348](../../design/receivables-module-design.md#L348) (Step 3)
*   **Discrepancy Description:** R4. A global P2002 → 409 mapping cannot write the `DUPLICATE_REJECTED` row, because it has no actor or payload. The interactive transaction is aborted after the violation. The constraint identification is unreliable. The row's `entityId`, `changes` and `reason` are undefined. (IR-05, GF-04, GF-19 in part)
*   **Rationale:** Scenario A requires the audit record in the race case as well.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The receivables service owns the catch and writes the row through the root client after the rollback. The global filter keeps a generic P2002 → 409 for other unique keys. With Prisma 6's classic engine, `meta.target` holds the field list. The Step 5 race test confirms the shape.
*   ***Proposed Edit:***
    *   Location: §6 lines 161-163; §14 Steps 3 and 5
    *   Change:
        *   Appendix B, edit B4.
        *   Appendix A: Step 3 (filter: generic P2002) and Step 5 ("Hard duplicate" behaviour and the race test).

### [Issue 5] [`egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 96-98](../../design/receivables-module-design.md#L96-L98) (§4 Money) and [348](../../design/receivables-module-design.md#L348)
*   **Discrepancy Description:** R5. These errors reach the client as 500:
    *   CHECK violations (23514)
    *   trigger exceptions (P0001 / P2010 / unknown)
    *   P2003 and P2025

    The regex accepts `"0"`, which then hits `CHECK amount > 0` and returns 500 instead of 400. (GF-05)
*   **Rationale:** Scenario D expects a 400 with field details.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §4 Money; §14 Step 3
    *   Change:
        *   Appendix B, edit B2: amounts must also be greater than 0.
        *   Appendix A, Step 3 filter mapping: P2003 → 400, P2025 → 404, unknown or raw errors → 500 with a generic message.

### [Issue 6] [`egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 96-97](../../design/receivables-module-design.md#L96-L97); Step 5
*   **Discrepancy Description:** R6. `Prisma.Decimal` serialises `1500.00` as `"1500"`. (GF-06)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §14
    *   Change: Appendix A, the `src/common/money.ts` (`toMoney = d => d.toFixed(2)`, `feeRate` `toFixed(4)`) entry in the layout. Step 5 requires every presenter to use it, and the Step 5 test checks that `"1500.5"` comes back as `"1500.50"`.

### [Issue 7] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 196-200](../../design/receivables-module-design.md#L196-L200) (§7) and [338-345](../../design/receivables-module-design.md#L338-L345)
*   **Discrepancy Description:** R7. TRUNCATE does not fire row-level DELETE triggers, so `TRUNCATE receivable CASCADE` wipes the financial tables. The plan gives no trigger SQL, no `--create-only` procedure, and no split between rules the database enforces and rules only the app enforces. (IR-04, GF-08)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §7 line 199; §14 Step 2 and §14.3
    *   Change:
        *   Appendix B, edit B3: add statement-level TRUNCATE guards on `receivable`, `financing` and `settlement`.
        *   Appendix A, Step 2 (`integrity_guards` procedure and trigger list).
        *   Appendix A, §14.3 "Invariants" (which rules the DB enforces and which only the app enforces).

### [Issue 8] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 133-136](../../design/receivables-module-design.md#L133-L136) (§5 Concurrency) and [296](../../design/receivables-module-design.md#L296) (§11)
*   **Discrepancy Description:** R8. The locked-write helper has no signature, SQL, `::uuid` cast, timeout or 404 behaviour, and the ownership check must run inside the lock. **The concurrency test as written can pass legitimately twice**, because FINANCED → OVERDUE and then → SETTLED are both valid moves. (IR-06, GF-17)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §11 line 296; §14 Step 5
    *   Change:
        *   Appendix B, edit B5: the concurrency test becomes two partners sending APPROVED → FINANCED for the same receivable at the same moment.
        *   Appendix A, Step 5: the `withLockedReceivable` contract.

### [Issue 9] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 131-132](../../design/receivables-module-design.md#L131-L132) (§5 Errors); §3 lines 54-56
*   **Discrepancy Description:** R9. The order of checks is undefined (403 vs 409, 400 vs 403, 404 vs 403). The doc doesn't say where security events are written or how their type gets there. `TOKEN_INVALID` needs `handleRequest` overridden. Also undefined: guard registration, `@Public()`, JWT claims, `algorithms: ['HS256']`, and constant-time login. (IR-07, GF-10)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The fix uses the order Nest gives with no extra work: guards, then pipes, then the handler. That means **401 → 403 role → 400 body → 404 → 403 ownership → 409**. It also states the one consequence: a cross-tenant request with an invalid body gets a 400 and no security event. Checking ownership before validation would need resource-loading guards, which is not worth building for a prototype.
*   ***Proposed Edit:***
    *   Location: §5 Errors bullet; §14 Step 3
    *   Change:
        *   Appendix B, edit B6 (check order).
        *   Appendix A, Step 3 (guards, `SecurityException`, filter writes the event, JWT options, dummy-hash login).

### [Issue 10] [`egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 263](../../design/receivables-module-design.md#L263) (§9) and Step 3
*   **Discrepancy Description:** R10. The throttle has no library or IP+email tracker. The 429 shape and its security-event rule are undefined. **It will trip inside E2E** when tests log in repeatedly from 127.0.0.1. (GF-09)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §9 security values; §14 Step 3 and Step 2 test harness
    *   Change:
        *   Appendix B, edit B7: the throttle limits come from env, and a 429 uses the §9 format and writes no security event.
        *   Appendix A: Step 3 adds `LoginThrottlerGuard` with a tracker of `ip|email`. `.env.test` raises the limit. The tracker key gets a unit test. `test/helpers/auth.ts` logs each user in once per spec file.

### [Issue 11] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** Steps 3-7
*   **Discrepancy Description:** R11. Request and response contracts are missing:
    *   ValidationPipe options and how `details` is flattened
    *   `whitelist` vs the "ignored" ownership fields in §3
    *   the transition body, which changes shape with `toStatus`
    *   the `dueDate >= issueDate` validator and the date format
    *   the pagination envelope and defaults
    *   filters for the audit endpoints

    (IR-08, GF-16, GF-19)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The fix states the rules once: pipe options, validators, date format, the pagination envelope, the transition DTO approach and the audit filters. The DTO fields themselves already appear in §4 and §5. A table per endpoint would repeat them.
*   ***Proposed Edit:***
    *   Location: §14
    *   Change: Appendix A, Step 3 (pipe), Step 5 (money, dates, list envelope), Step 6 (transition DTO) and Step 7 (audit filters).

### [Issue 12] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** Step 1; [lines 298-299](../../design/receivables-module-design.md#L298-L299)
*   **Discrepancy Description:** R12. Env vars are not listed, there is no fail-fast at startup, and nothing says how E2E gets pointed at `:5433`. (IR-09, GF-13, GF-14)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §11 lines 298-299; §14 Steps 1-2
    *   Change:
        *   Appendix A, Step 1 (env var list, `env.validation.ts`).
        *   Appendix A, Step 2 (`.env.test`, `test/global-setup.ts`, the `test:e2e` script run with `--runInBand`).
        *   Appendix B, edit B8.

### [Issue 13] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 342-343](../../design/receivables-module-design.md#L342-L343) (Step 2 Seed)
*   **Discrepancy Description:** R13. **The seed would commit passwords, which the brief forbids.** Seed contents, idempotency and the runner are unstated, and so is whether the reset runs the seed. There is no login helper for tests. (IR-10, GF-15)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §14 Step 2
    *   Change: Appendix A, Step 2:
        *   upserts keyed on email and on registration number plus country
        *   every seed password read from `SEED_PASSWORD` in env
        *   named demo emails
        *   `tsx` as the runner
        *   Prisma 6 reset runs the seed

### [Issue 14] [all three reviewers] - Severity: Major
*   **Affected Scope:** Every "Done when" in §14
*   **Discrepancy Description:** R14. Steps can't be tested on their own, because all tests wait until Step 8. Step 3's `ROLE_DENIED` check can't run, because no role-restricted route exists yet. Several checks are vague: "works end to end", "holds", "every error", "working demo", "run clean", "serve", "reviewed commit". (IR-11, GF-11, GF-12, S9-01..04, S9-08..11, S9-13)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §14
    *   Change: Appendix A.
        *   The test harness moves to Step 2.
        *   Each step names its spec file and the assertions that must pass.
        *   `POST /users` moves into Step 3, so a role-restricted route exists for the 403 check.
        *   Both lifecycle paths are named explicitly.
        *   Step 9's check becomes "README commands on a fresh clone bring the app up, and each curl sample returns the status shown".

### [Issue 15] [`egm-implementation-readiness`] - Severity: Major
*   **Affected Scope:** [Lines 281-299](../../design/receivables-module-design.md#L281-L299) (§11) and Step 8
*   **Discrepancy Description:** R15. The test plan doesn't cover:
    *   the triggers on `security_event` and the financial tables
    *   the PATCH re-check and `DUPLICATE_CLEARED`
    *   documents added after UNDER_VERIFICATION
    *   the OVERDUE date rule
    *   `advance > amount` and `amountPaid ≠ amount`
    *   approving without `acknowledgeDuplicate`
    *   the P2002 race
    *   `TOKEN_INVALID`
    *   a debtor being denied the DRR
    *   the money format
    *   duplicate fields leaking into `changes`

    (IR-12)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §11 Integrity row; §14 Steps 2-7
    *   Change:
        *   Appendix B, edit B5 (the Integrity row covers `security_event` and the financial tables).
        *   Appendix A: each listed case is assigned to the step that builds the behaviour, in a named spec file.

### [Issue 16] [`egm-codebase-details`] - Severity: Major
*   **Affected Scope:** Steps 5 and 7
*   **Discrepancy Description:** R16. Role-based response shaping needs one named presenter, so that every read path hides the same things: the duplicate fields, and financing data on the receivable resource. (GF-18)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §14 Steps 5 and 7
    *   Change: Appendix A, `receivable.presenter.ts` (`toReceivableResponse(r, viewer)`) and `visibleAuditRows(rows, viewer)`. Every read path must use them.

### [Issue 17] [`egm-implementation-readiness`] - Severity: Major
*   **Affected Scope:** [Line 71](../../design/receivables-module-design.md#L71)
*   **Discrepancy Description:** R17. The ER diagram is promised, but no step produces it. (IR-13)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** A hand-written Mermaid `erDiagram` avoids a generator dependency (the common ones pull in a headless browser).
*   ***Proposed Edit:***
    *   Location: §4 line 71; Step 2
    *   Change: Appendix B, edit B1, and Appendix A, Step 2 (`docs/erd.md`).

### [Issue 18] [`egm-style`, `egm-implementation-readiness`] - Severity: Major
*   **Affected Scope:** [Lines 390-394](../../design/receivables-module-design.md#L390-L394)
*   **Discrepancy Description:** R18. The drop-order fallbacks don't name the spec lines, tests and §13 rows they change. "Keep only the §13 risk row" would leave that row stating something false. (S9-05, S9-14, IR-16)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §14 "If time runs short"
    *   Change: Appendix A. Each drop item lists the sections, tests and §13 row to change.

### [Issue 19] [`egm-style`, `egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 387-388, 396-397](../../design/receivables-module-design.md#L387-L397)
*   **Discrepancy Description:** R19. "Before push" names tools with no commands, has an unexplained "(medium)", switches voice to "you", and gives no diff base. The Task 1 and Task 6 documents have no paths and no done-when. (S9-06, IR-17, GF-26)
*   ***AI Suggestion:*** **ESCALATE** for the "Before push" line. **PROPOSE FIX** for the Task 1 and Task 6 paths.
*   ***Justification:*** The "Before push" line copies your personal workflow rules (your global CLAUDE.md), which no reviewer could read. Whether that line belongs in a design doc that assessors will read is your decision, not a wording fix. Options:
    *   (a) delete it from the doc and keep it in your own workflow;
    *   (b) keep it, reworded as: "Before push: run the Claude Code `/code-review medium` and `/security-review` commands on the diff against `main`. The author decides which findings to fix and records rejected ones in the README limitations."

    The Task 1 and Task 6 paths are a plain gap, so they get a fix.
*   ***Proposed Edit:***
    *   Location: §14 end
    *   Change: Appendix A, "Also due": `docs/architecture.md` and `docs/delivery-plan.md`, with a done-when for each. The "Before push" line is **left as it is until you decide (a) or (b)**.

### [Issue 20] [`egm-implementation-readiness`] - Severity: Nit
*   **Affected Scope:** Steps 5-7; §8 line 221
*   **Discrepancy Description:** R20. `verificationStatus` arrives in Step 6, but reads are built in Step 5. The source of the DRR status-change times is not stated. (IR-14, IR-15)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** The fix is cheap and removes rework.
*   ***Proposed Edit:***
    *   Location: §14
    *   Change: Appendix A.
        *   The `verificationStatus` mapping moves into the Step 5 presenter.
        *   Step 7: status-change times come from the `STATUS_CHANGED` audit rows, as `[{status, at}]`.

### [Issue 21] [`egm-codebase-details`, `egm-style`] - Severity: Nit
*   **Affected Scope:** Steps 1, 8, 9
*   **Discrepancy Description:** R21. Wiring details that are missing:
    *   Nest CLI scaffold
    *   `setGlobalPrefix` and the Swagger path
    *   helmet's CSP blocking Swagger UI
    *   a 1 MB body limit (the default is 100 kb) and the 413 shape
    *   `@nestjs/terminus` for `/health`
    *   exact commands
    *   PG image tag
    *   test-output and Postman file paths

    (GF-20..25, S9-12)
*   ***AI Suggestion:*** PROPOSE FIX for everything except `@nestjs/terminus` (GF-23), which is **DECLINE**.
*   ***Justification:*** The CSP and body-limit items would cause real failures, and the rest cost one line each. Terminus adds a dependency to replace a one-line static health handler.
*   ***Proposed Edit:***
    *   Location: §14
    *   Change: Appendix A, Steps 1, 8 and 9. The health handler returns a static `{ status: "ok" }`.

### [Issue 22] [`egm-style`] - Severity: Nit
*   **Affected Scope:** [Lines 330, 360-363, 388](../../design/receivables-module-design.md#L330)
*   **Discrepancy Description:** R22. "Files" also lists behaviours. "Reviewed commit" and "time-box: ~1 hour" are loose wording. (S9-07, S9-13, S9-15)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Proposed Edit:***
    *   Location: §14
    *   Change: Appendix A separates **Files** from **Behaviour** and rewrites the intro and "Also due" lines.

---

## Appendix A: proposed replacement for §14 (lines 329-397, except the "Before push" line, which waits on Issue 19)

```markdown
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
  - Scenario A, A2, C and D pass with the §11 criteria;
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
  - `/audit-logs` and `/security-events` accept the filters `entity`, `entityId`, `action`, `actorId`, `from`, `to`, `page` and `pageSize`, sorted by `createdAt` descending.
- **Done when** *(test)*:
  - ADMIN gets every §8 section;
  - the owning originator gets no `DUPLICATE_*` rows and no matched id;
  - DEBTOR gets 403;
  - on a FINANCED receivable, the partner of record gets 200 and the other partner gets 403.

**Step 8: Test evidence**
- **Files:** `docs/test-results.md`.
- **Done when:** on a fresh `docker compose up -d`, `npm test` and `npm run test:e2e` both exit 0, and both outputs are saved to `docs/test-results.md`.

**Step 9: Docs**
- **Files:** `README.md`, `docs/postman/receivables.postman_collection.json`, `docs/postman/local.postman_environment.json`.
- **Done when:** on a fresh clone, the README commands alone bring the app up: copy the env files, set `JWT_SECRET` and `SEED_PASSWORD`, `docker compose up -d`, `npx prisma migrate reset --force`, `npm run start:dev`. Each README curl sample then returns the status shown, and the README links `docs/test-results.md`.

**Also due (separate documents):**
- `docs/architecture.md` (Task 1)
- `docs/delivery-plan.md` (Task 6)

Write both after Step 6, with a combined limit of one hour. Each is done when it covers every point the brief lists for its task.

**If time runs short, drop in this order** (each item says what to change so the doc and the code stay consistent):
1. **Possible-duplicate detection.** Remove the §6 "Possible duplicate" part, `acknowledgeDuplicate` from §5, test A2, and the (debtorId, amount, issueDate) index. Change the §13 "Double financing" row's prototype handling to "not built; documented risk only".
2. **Owner PATCH on originators and debtors.** Make PATCH ADMIN-only in the §9 table and the Step 4 test.
3. **The Postman collection.** Remove it from §9 and Step 9. Swagger at `/docs` and the README curl samples remain the API documentation.
4. **List pagination.** Remove `page` and `pageSize` from the §9 table and Step 5.

<"Before push" line: unchanged until Issue 19 is decided>
```

## Appendix B: spec edits outside §14

| # | Location | Current | Proposed |
|---|---|---|---|
| B1 | §4 line 71 | `The full field list lives in \`prisma/schema.prisma\`, and an ER diagram is generated from it.` | `The full field list lives in \`prisma/schema.prisma\` (conventions in §14.3), and a Mermaid ER diagram is kept in \`docs/erd.md\`.` |
| B2 | §4 line 97 | `Input is checked against \`^\d{1,16}(\.\d{1,2})?$\`.` | `Input is checked against \`^\d{1,16}(\.\d{1,2})?$\` and must be greater than 0, so a zero amount gets a 400, not a database error.` |
| B3 | §7 line 199 | `- **Financial tables:** triggers block DELETE on \`receivable\`, \`financing\` and \`settlement\`.` | `- **Financial tables:** triggers block DELETE (row level) and TRUNCATE (statement level) on \`receivable\`, \`financing\` and \`settlement\`. Row-level DELETE triggers do not fire on TRUNCATE, so both are needed.` |
| B4 | §6 lines 161-163 | `- The pre-check is only a fast path. The UNIQUE constraint is the real guard: a Prisma \`P2002\` on that index (the race case) goes through the same handler, giving the same 409 and the same audit row.` | `- The pre-check is only a fast path. The UNIQUE constraint is the real guard. The receivables service catches a Prisma \`P2002\` on that index (the race case). After the rollback, it writes the same \`DUPLICATE_REJECTED\` row through a separate client call, with \`entityId\` = the existing receivable, and returns the same 409. The global error filter can't do this because it has no actor or payload.` |
| B5 | §11 lines 295-296 | Integrity: `UPDATE, DELETE and TRUNCATE on \`audit_log\` via raw SQL`. Concurrency: `two parallel transitions from the same status` | Integrity: `UPDATE, DELETE and TRUNCATE on \`audit_log\` and \`security_event\`; DELETE and TRUNCATE on \`receivable\`, via raw SQL`. Concurrency: `two partners send APPROVED → FINANCED for the same receivable at the same moment` (different transitions from FINANCED can both succeed legitimately) |
| B6 | §5 lines 131-132 (Errors bullet), new sentence at the end | — | `Checks run in this order: 401 (authentication) → 403 \`ROLE_DENIED\` (role) → 400 (body validation) → 404 → 403 \`ACCESS_DENIED\` (ownership) → 409 (transition or precondition). As a result, a cross-tenant request with an invalid body gets a 400 and writes no security event.` |
| B7 | §9 line 263 | `- **Login throttle:** 5 attempts per 60 seconds per IP + email.` | `- **Login throttle:** 5 attempts per 60 seconds per IP + email (configurable through env). A 429 uses the §9 error format and writes no security event; the failed logins before it already did.` |
| B8 | §11 lines 298-299 | `The triggers block TRUNCATE and DELETE, so the E2E run resets the test database once (\`prisma migrate reset --force\`) and every test creates its own uniquely named data.` | `The triggers block TRUNCATE and DELETE, so \`test/global-setup.ts\` resets the test database (port 5433, \`.env.test\`) once per run with \`prisma migrate reset --force\`, which also runs the seed. Every test creates its own uniquely named data.` |
| B9 | §9 line 264 | `- **HTTP:** helmet headers, a CORS allow-list from env, request body limit 1 MB.` | `- **HTTP:** helmet headers (CSP relaxed so Swagger UI works), a CORS allow-list from env, request body limit 1 MB (Nest's default is 100 kb); an oversize body gets 413 in the §9 format.` |
