# Test results

Run on 2026-12-21 against commit `8927cfd` (branch `feat/drr`, Steps 1–7).

| | |
|---|---|
| OS | macOS (Darwin 25.6) |
| Node | v22.14.0 |
| Database | PostgreSQL 16.15 (`postgres:16-alpine`), throwaway tmpfs container on port 5433, recreated before the run |

## How to reproduce
```bash
docker compose up -d postgres-test
npm test            # unit tests, no database needed
npm run test:e2e    # resets boldfi_test (migrate reset + seed), then runs the E2E suites one at a time
```
The E2E command needs `.env.test` (copy `.env.test.example` and set `JWT_SECRET` and `SEED_PASSWORD`).

## Summary
| Suite | Kind | Tests | Result |
|---|---|---|---|
| `src/audit/field-changes.spec.ts` | unit | 4 | passed |
| `src/auth/login-throttler.guard.spec.ts` | unit | 6 | passed |
| `src/common/dates.spec.ts` | unit | 24 | passed |
| `src/receivables/drr.service.spec.ts` | unit | 4 | passed |
| `src/receivables/invoice-number.spec.ts` | unit | 5 | passed |
| `src/receivables/receivable-state-machine.spec.ts` | unit | 12 | passed |
| `src/receivables/receivable.presenter.spec.ts` | unit | 6 | passed |
| `test/auth.e2e-spec.ts` | E2E | 16 | passed |
| `test/drr.e2e-spec.ts` | E2E | 14 | passed |
| `test/integrity.e2e-spec.ts` | E2E | 38 | passed |
| `test/lifecycle.e2e-spec.ts` | E2E | 13 | passed |
| `test/organisations.e2e-spec.ts` | E2E | 47 | passed |
| `test/receivables.e2e-spec.ts` | E2E | 28 | passed |
| **Total** | | **217** | **all passed** |

Unit: 61/61 in 7 suites. E2E: 156/156 in 6 suites. Both commands exited 0.

## Assessment scenarios
| Scenario | Where it is tested |
|---|---|
| A: duplicate invoice → 409 and an audit row | `receivables.e2e-spec.ts` › Receivables core (Step 5) Scenario A: hard duplicate rejects the same number written differently: 409 and a DUPLICATE_REJECTED row |
| A2: cross-originator possible duplicate is flagged, not blocked, and hidden from the originator | `receivables.e2e-spec.ts` › Receivables core (Step 5) Scenario A2: possible duplicate flags a match from another originator, visible to ADMIN only<br>`receivables.e2e-spec.ts` › Receivables core (Step 5) Scenario A2: possible duplicate a PATCH that removes the match clears the flag and writes DUPLICATE_CLEARED<br>`drr.e2e-spec.ts` › DRR and audit reads (Step 7) GET /receivables/:id/drr Scenario A2: the owner of a flagged receivable sees no flag, no matched id and no DUPLICATE_* rows<br>`drr.e2e-spec.ts` › DRR and audit reads (Step 7) GET /receivables/:id/drr after a flagged receivable is approved, the owner DRR still has no matched id or DUPLICATE_* rows |
| B: Draft → Financed rejected | `lifecycle.e2e-spec.ts` › Lifecycle (Step 6) Scenario B: DRAFT → FINANCED is 409, the status is unchanged, no audit row |
| C: cross-originator read → 403 and a security event | `receivables.e2e-spec.ts` › Receivables core (Step 5) Scenario C and visibility originator2 reading originator1's receivable: 403 and an ACCESS_DENIED event<br>`drr.e2e-spec.ts` › DRR and audit reads (Step 7) GET /receivables/:id/drr another originator gets 403 ACCESS_DENIED |
| C2: partner isolation | `lifecycle.e2e-spec.ts` › Lifecycle (Step 6) Scenario C2: partner2 can neither read nor settle partner1's financed receivable<br>`drr.e2e-spec.ts` › DRR and audit reads (Step 7) GET /receivables/:id/drr partners: any partner while APPROVED; after financing only the partner of record |
| D: negative amount or due date before issue date → 400 with field details, nothing saved | `receivables.e2e-spec.ts` › Scenario D: invalid financial data (7 cases) |
| Lifecycle: every valid move writes an audit row | `lifecycle.e2e-spec.ts` › Lifecycle (Step 6) happy path DRAFT → … → SETTLED writes one STATUS_CHANGED row per move<br>`lifecycle.e2e-spec.ts` › Lifecycle (Step 6) recovery path FINANCED → OVERDUE → UNDER_RECOVERY → SETTLED, on a past due date |
| State machine: every (from, to, role) combination | `receivable-state-machine.spec.ts` › receivable state machine (12 tests over 10 × 10 × 4 combinations) |
| Integrity: audit tables append-only, no hard deletes, frozen financial records | `integrity.e2e-spec.ts` › all 38 tests |
| Concurrency: parallel duplicate create; financing race | `receivables.e2e-spec.ts` › Receivables core (Step 5) Scenario A: hard duplicate two parallel creates of one invoice: one 201, one 409, one DUPLICATE_REJECTED row<br>`lifecycle.e2e-spec.ts` › Lifecycle (Step 6) two partners financing at once: one 200, one 409, one financing row |

## Full test list
Generated from Jest's JSON report (`--json`) for the run above.

<details><summary>Unit tests (61)</summary>

```text
PASS src/audit/field-changes.spec.ts
  ✓ fieldChanges keeps only fields whose value changes
  ✓ fieldChanges skips fields left out of the patch
  ✓ fieldChanges records a cleared value and a new value with null on the missing side
  ✓ fieldChanges compares dates by value

PASS src/auth/login-throttler.guard.spec.ts
  ✓ loginAccountKey is the lowercased, trimmed email, whatever the IP
  ✓ loginAccountKey maps a missing or non-string email to an empty key
  ✓ loginThrottleKey combines IP and lowercased, trimmed email
  ✓ loginThrottleKey treats the same email in different case as one key
  ✓ loginThrottleKey separates different IPs for the same email
  ✓ loginThrottleKey handles a missing or non-string email

PASS src/common/dates.spec.ts
  ✓ isDateOnly accepts 2026-01-10
  ✓ isDateOnly accepts 2024-02-29
  ✓ isDateOnly accepts 1900-01-01
  ✓ isDateOnly accepts 2199-12-31
  ✓ isDateOnly rejects 2026-02-30
  ✓ isDateOnly rejects 2025-02-29
  ✓ isDateOnly rejects 0000-01-01
  ✓ isDateOnly rejects 1899-12-31
  ✓ isDateOnly rejects 2200-01-01
  ✓ isDateOnly rejects 2026-1-10
  ✓ isDateOnly rejects 2026-01-10T00:00:00Z
  ✓ isDateOnly rejects 20260110
  ✓ isDateTimeWithZone accepts 2026-03-10T10:00:00Z
  ✓ isDateTimeWithZone accepts 2026-03-10T10:00Z
  ✓ isDateTimeWithZone accepts 2026-03-10T10:00:00.123+01:00
  ✓ isDateTimeWithZone accepts 2026-03-10T10:00:00-05:30
  ✓ isDateTimeWithZone rejects 2026-W10
  ✓ isDateTimeWithZone rejects 2026-069
  ✓ isDateTimeWithZone rejects 2026-03-10
  ✓ isDateTimeWithZone rejects 2026-03-10T10:00:00
  ✓ isDateTimeWithZone rejects 2026-13-40T10:00:00Z
  ✓ isDateTimeWithZone rejects 2026-02-31T00:00:00Z
  ✓ isDateTimeWithZone rejects 0000-01-01T00:00:00Z
  ✓ isDateTimeWithZone rejects yesterday

PASS src/receivables/drr.service.spec.ts
  ✓ visibleAuditRows ADMIN sees every row
  ✓ visibleAuditRows ORIGINATOR sees no DUPLICATE_* row
  ✓ visibleAuditRows FINANCING_PARTNER sees no DUPLICATE_* row
  ✓ visibleAuditRows DEBTOR sees no DUPLICATE_* row

PASS src/receivables/invoice-number.spec.ts
  ✓ normalizeInvoiceNumber inv-001 → INV001
  ✓ normalizeInvoiceNumber INV 001 → INV001
  ✓ normalizeInvoiceNumber a_b/c.d#e → ABCDE
  ✓ normalizeInvoiceNumber   x	-1  → X1
  ✓ normalizeInvoiceNumber keeps other characters

PASS src/receivables/receivable-state-machine.spec.ts
  ✓ receivable state machine every (to, role) from DRAFT matches §5
  ✓ receivable state machine every (to, role) from SUBMITTED matches §5
  ✓ receivable state machine every (to, role) from UNDER_VERIFICATION matches §5
  ✓ receivable state machine every (to, role) from VERIFICATION_COMPLETED matches §5
  ✓ receivable state machine every (to, role) from APPROVED matches §5
  ✓ receivable state machine every (to, role) from REJECTED matches §5
  ✓ receivable state machine every (to, role) from FINANCED matches §5
  ✓ receivable state machine every (to, role) from SETTLED matches §5
  ✓ receivable state machine every (to, role) from OVERDUE matches §5
  ✓ receivable state machine every (to, role) from UNDER_RECOVERY matches §5
  ✓ receivable state machine REJECTED and SETTLED are terminal
  ✓ receivable state machine a DEBTOR can never move a receivable

PASS src/receivables/receivable.presenter.spec.ts
  ✓ verificationStatus APPROVED with latest PASSED → VERIFIED
  ✓ verificationStatus VERIFICATION_COMPLETED with latest FAILED → FAILED
  ✓ verificationStatus UNDER_VERIFICATION with latest undefined → IN_PROGRESS
  ✓ verificationStatus SUBMITTED with latest undefined → NOT_STARTED
  ✓ toReceivableResponse formats money and dates
  ✓ toReceivableResponse shows the duplicate flag to ADMIN only
```
</details>

<details><summary>E2E tests (156)</summary>

```text
PASS test/auth.e2e-spec.ts
  ✓ Auth, roles and users (Step 3) serves /health without a token
  ✓ Auth, roles and users (Step 3) POST /auth/login returns a Bearer token and the user without its password hash
  ✓ Auth, roles and users (Step 3) POST /auth/login accepts the email in any case
  ✓ Auth, roles and users (Step 3) POST /auth/login rejects a wrong password with 401 and logs LOGIN_FAILED
  ✓ Auth, roles and users (Step 3) POST /auth/login gives an unknown email the same response as a wrong password
  ✓ Auth, roles and users (Step 3) POST /auth/login rejects an invalid body with 400 and field details, and logs no security event
  ✓ Auth, roles and users (Step 3) token checks returns the current user from /auth/me
  ✓ Auth, roles and users (Step 3) token checks rejects a missing token with 401 and logs TOKEN_INVALID
  ✓ Auth, roles and users (Step 3) token checks rejects a malformed token with 401 and logs TOKEN_INVALID
  ✓ Auth, roles and users (Step 3) token checks stops accepting the token of a user who has been deactivated
  ✓ Auth, roles and users (Step 3) POST /users (ADMIN only) rejects a non-admin with 403 and logs ROLE_DENIED
  ✓ Auth, roles and users (Step 3) POST /users (ADMIN only) rejects an invalid body with 400 and field-level details
  ✓ Auth, roles and users (Step 3) POST /users (ADMIN only) creates a user linked to its organisation, audits it without the password, and lets it log in
  ✓ Auth, roles and users (Step 3) POST /users (ADMIN only) rejects a duplicate email with 409
  ✓ Auth, roles and users (Step 3) POST /users (ADMIN only) rejects an organisation that does not match the role with 400
  ✓ Auth, roles and users (Step 3) POST /users (ADMIN only) rejects an ADMIN with an organisation with 400

PASS test/drr.e2e-spec.ts
  ✓ DRR and audit reads (Step 7) GET /receivables/:id/drr ADMIN gets every §8 section on a settled receivable
  ✓ DRR and audit reads (Step 7) GET /receivables/:id/drr Scenario A2: the owner of a flagged receivable sees no flag, no matched id and no DUPLICATE_* rows
  ✓ DRR and audit reads (Step 7) GET /receivables/:id/drr after a flagged receivable is approved, the owner DRR still has no matched id or DUPLICATE_* rows
  ✓ DRR and audit reads (Step 7) GET /receivables/:id/drr DEBTOR gets 403 ROLE_DENIED
  ✓ DRR and audit reads (Step 7) GET /receivables/:id/drr another originator gets 403 ACCESS_DENIED
  ✓ DRR and audit reads (Step 7) GET /receivables/:id/drr partners: any partner while APPROVED; after financing only the partner of record
  ✓ DRR and audit reads (Step 7) GET /receivables/:id/drr ADMIN gets 404 for an unknown id
  ✓ DRR and audit reads (Step 7) GET /audit-logs and /security-events filters by entityId and action, newest first
  ✓ DRR and audit reads (Step 7) GET /audit-logs and /security-events filters by time range: from inclusive, to exclusive
  ✓ DRR and audit reads (Step 7) GET /audit-logs and /security-events security events filter by type and userId
  ✓ DRR and audit reads (Step 7) GET /audit-logs and /security-events rejects bad filters with 400
  ✓ DRR and audit reads (Step 7) GET /audit-logs and /security-events originator1@demo.local gets 403 on both
  ✓ DRR and audit reads (Step 7) GET /audit-logs and /security-events debtor1@demo.local gets 403 on both
  ✓ DRR and audit reads (Step 7) GET /audit-logs and /security-events partner1@demo.local gets 403 on both

PASS test/integrity.e2e-spec.ts
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records UPDATE audit_log is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records DELETE audit_log is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records TRUNCATE audit_log is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records UPDATE security_event is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records DELETE security_event is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records TRUNCATE security_event is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records DELETE receivable is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records TRUNCATE receivable CASCADE is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records UPDATE financing is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records DELETE financing is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records TRUNCATE financing is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records UPDATE settlement is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records DELETE settlement is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records TRUNCATE settlement is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records UPDATE verification is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records DELETE verification is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records TRUNCATE verification is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records UPDATE document_reference is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records DELETE document_reference is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records TRUNCATE document_reference is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records UPDATE recovery_action is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records DELETE recovery_action is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records TRUNCATE recovery_action is rejected by the database
  ✓ Integrity guards (database) append-only logs, insert-only evidence, undeletable financial records leaves the rows untouched after the attempts
  ✓ Integrity guards (database) receivable invoice terms are frozen after DRAFT rejects changing the amount of a non-DRAFT receivable
  ✓ Integrity guards (database) receivable invoice terms are frozen after DRAFT rejects moving a non-DRAFT receivable to another debtor
  ✓ Integrity guards (database) receivable invoice terms are frozen after DRAFT still allows editing a DRAFT receivable
  ✓ Integrity guards (database) receivable invoice terms are frozen after DRAFT still allows a status change on a non-DRAFT receivable
  ✓ Integrity guards (database) value checks rejects a zero amount
  ✓ Integrity guards (database) value checks rejects a due date before the issue date
  ✓ Integrity guards (database) value checks rejects a receivable flagged as a duplicate of itself
  ✓ Integrity guards (database) value checks rejects a lowercase country code
  ✓ Integrity guards (database) value checks rejects a fee rate above 1
  ✓ Integrity guards (database) value checks rejects a zero settlement amount
  ✓ Integrity guards (database) value checks rejects a sha256 that is not 64 lowercase hex characters
  ✓ Integrity guards (database) value checks rejects an email that is not lowercase
  ✓ Integrity guards (database) value checks rejects a user whose organisation link does not match its role
  ✓ Integrity guards (database) value checks accepts one correctly linked user per role

PASS test/lifecycle.e2e-spec.ts
  ✓ Lifecycle (Step 6) happy path DRAFT → … → SETTLED writes one STATUS_CHANGED row per move
  ✓ Lifecycle (Step 6) recovery path FINANCED → OVERDUE → UNDER_RECOVERY → SETTLED, on a past due date
  ✓ Lifecycle (Step 6) Scenario B: DRAFT → FINANCED is 409, the status is unchanged, no audit row
  ✓ Lifecycle (Step 6) Scenario C2: partner2 can neither read nor settle partner1's financed receivable
  ✓ Lifecycle (Step 6) OVERDUE before the due date → 409
  ✓ Lifecycle (Step 6) financing: advance above the amount or another currency → 400
  ✓ Lifecycle (Step 6) settlement: amountPaid other than the amount → 400
  ✓ Lifecycle (Step 6) settlement: paidAt as a week date or before the issue date → 400, nothing saved
  ✓ Lifecycle (Step 6) a move needs a reason, and its payload when the target requires one → 400
  ✓ Lifecycle (Step 6) preconditions → 409: no document, verification outside UNDER_VERIFICATION, FAILED verification
  ✓ Lifecycle (Step 6) the owner cannot approve its own receivable: 403 ROLE_DENIED
  ✓ Lifecycle (Step 6) a flagged receivable needs acknowledgeDuplicate to be approved
  ✓ Lifecycle (Step 6) two partners financing at once: one 200, one 409, one financing row

PASS test/organisations.e2e-spec.ts
  ✓ Originators and debtors (Step 4) post /originators as admin → 201
  ✓ Originators and debtors (Step 4) post /originators as originator1 → 403
  ✓ Originators and debtors (Step 4) post /originators as debtor1 → 403
  ✓ Originators and debtors (Step 4) post /originators as partner1 → 403
  ✓ Originators and debtors (Step 4) get /originators as admin → 200
  ✓ Originators and debtors (Step 4) get /originators as originator1 → 403
  ✓ Originators and debtors (Step 4) get /originators as debtor1 → 403
  ✓ Originators and debtors (Step 4) get /originators as partner1 → 403
  ✓ Originators and debtors (Step 4) get /originators/:own as admin → 200
  ✓ Originators and debtors (Step 4) get /originators/:own as originator1 → 200
  ✓ Originators and debtors (Step 4) get /originators/:own as originator2 → 403
  ✓ Originators and debtors (Step 4) get /originators/:own as debtor1 → 403
  ✓ Originators and debtors (Step 4) get /originators/:own as partner1 → 403
  ✓ Originators and debtors (Step 4) patch /originators/:own as admin → 200
  ✓ Originators and debtors (Step 4) patch /originators/:own as originator1 → 200
  ✓ Originators and debtors (Step 4) patch /originators/:own as originator2 → 403
  ✓ Originators and debtors (Step 4) patch /originators/:own as debtor1 → 403
  ✓ Originators and debtors (Step 4) patch /originators/:own as partner1 → 403
  ✓ Originators and debtors (Step 4) post /debtors as admin → 201
  ✓ Originators and debtors (Step 4) post /debtors as originator1 → 403
  ✓ Originators and debtors (Step 4) post /debtors as debtor1 → 403
  ✓ Originators and debtors (Step 4) post /debtors as partner1 → 403
  ✓ Originators and debtors (Step 4) get /debtors as admin → 200
  ✓ Originators and debtors (Step 4) get /debtors as originator1 → 200
  ✓ Originators and debtors (Step 4) get /debtors as debtor1 → 403
  ✓ Originators and debtors (Step 4) get /debtors as partner1 → 403
  ✓ Originators and debtors (Step 4) get /debtors/:own as admin → 200
  ✓ Originators and debtors (Step 4) get /debtors/:own as originator1 → 200
  ✓ Originators and debtors (Step 4) get /debtors/:own as debtor1 → 200
  ✓ Originators and debtors (Step 4) get /debtors/:own as debtor2 → 403
  ✓ Originators and debtors (Step 4) get /debtors/:own as partner1 → 403
  ✓ Originators and debtors (Step 4) patch /debtors/:own as admin → 200
  ✓ Originators and debtors (Step 4) patch /debtors/:own as debtor1 → 200
  ✓ Originators and debtors (Step 4) patch /debtors/:own as debtor2 → 403
  ✓ Originators and debtors (Step 4) patch /debtors/:own as originator1 → 403
  ✓ Originators and debtors (Step 4) patch /debtors/:own as partner1 → 403
  ✓ Originators and debtors (Step 4) records ACCESS_DENIED with the entity when an originator reads another originator
  ✓ Originators and debtors (Step 4) PATCH writes old and new values of the changed fields only to audit_log
  ✓ Originators and debtors (Step 4) a PATCH that changes nothing writes no audit row
  ✓ Originators and debtors (Step 4) an owner may not change non-contact fields: 403, event lists the fields, nothing saved
  ✓ Originators and debtors (Step 4) an owner may re-send unchanged non-contact fields alongside a contact change
  ✓ Originators and debtors (Step 4) duplicate (registrationNumber, country) on originators → 409, case-insensitive
  ✓ Originators and debtors (Step 4) duplicate (registrationNumber, country) on debtors → 409, case-insensitive
  ✓ Originators and debtors (Step 4) rejects invalid input with field messages and saves nothing
  ✓ Originators and debtors (Step 4) PATCH rejects null for a required field but allows clearing contactPhone
  ✓ Originators and debtors (Step 4) lists with pagination
  ✓ Originators and debtors (Step 4) admin gets 404 for an unknown id; a malformed id gets 400

PASS test/receivables.e2e-spec.ts
  ✓ Receivables core (Step 5) create creates a DRAFT for the caller's own originator, ignoring originatorId in the body
  ✓ Receivables core (Step 5) create an ADMIN must name an existing originator
  ✓ Receivables core (Step 5) create an unknown debtor gets 400 on debtorId
  ✓ Receivables core (Step 5) Scenario A: hard duplicate rejects the same number written differently: 409 and a DUPLICATE_REJECTED row
  ✓ Receivables core (Step 5) Scenario A: hard duplicate the same number for another debtor is not a duplicate
  ✓ Receivables core (Step 5) Scenario A: hard duplicate two parallel creates of one invoice: one 201, one 409, one DUPLICATE_REJECTED row
  ✓ Receivables core (Step 5) Scenario A2: possible duplicate flags a match from another originator, visible to ADMIN only
  ✓ Receivables core (Step 5) Scenario A2: possible duplicate the same originator twice is not flagged
  ✓ Receivables core (Step 5) Scenario A2: possible duplicate a PATCH that removes the match clears the flag and writes DUPLICATE_CLEARED
  ✓ Receivables core (Step 5) Scenario A2: possible duplicate a PATCH that creates a match flags it
  ✓ Receivables core (Step 5) Scenario C and visibility originator2 reading originator1's receivable: 403 and an ACCESS_DENIED event
  ✓ Receivables core (Step 5) Scenario C and visibility the debtor sees everything but DRAFT; partners see APPROVED
  ✓ Receivables core (Step 5) Scenario C and visibility lists only visible receivables, newest first, with filters
  ✓ Receivables core (Step 5) Scenario C and visibility ADMIN gets 404 for an unknown id; a malformed id gets 400
  ✓ Receivables core (Step 5) Scenario D: invalid financial data negative amount → 400 with field details, nothing saved
  ✓ Receivables core (Step 5) Scenario D: invalid financial data zero amount → 400 with field details, nothing saved
  ✓ Receivables core (Step 5) Scenario D: invalid financial data three decimals → 400 with field details, nothing saved
  ✓ Receivables core (Step 5) Scenario D: invalid financial data amount as a JSON number → 400 with field details, nothing saved
  ✓ Receivables core (Step 5) Scenario D: invalid financial data due date before issue date → 400 with field details, nothing saved
  ✓ Receivables core (Step 5) Scenario D: invalid financial data impossible date → 400 with field details, nothing saved
  ✓ Receivables core (Step 5) Scenario D: invalid financial data unsupported currency → 400 with field details, nothing saved
  ✓ Receivables core (Step 5) PATCH records old and new values as strings
  ✓ Receivables core (Step 5) PATCH a dueDate before the stored issueDate → 400
  ✓ Receivables core (Step 5) PATCH only in DRAFT, and only by the owner
  ✓ Receivables core (Step 5) documents the owner adds one in DRAFT: 201 and DOCUMENT_ADDED
  ✓ Receivables core (Step 5) documents from UNDER_VERIFICATION on → 409 (status set directly)
  ✓ Receivables core (Step 5) documents an invalid sha256 → 400
  ✓ Receivables core (Step 5) documents a uri with credentials → 400, nothing stored
```
</details>
