# Stage 5: Initial Zoom Out Review

- **Target:** `docs/design/receivables-module-design.md` (full file, lines 1-127)
- **Goldfish context:** `docs/assessment-brief.md`
- **Reviewers:** `egm-zoom-out` (standard: zoom-out-standard), `egm-inventive-catalyst` (Mode: REVIEW)
- **Review mode:** Interactive, feature spec only (no implementation plan section in the doc; Stage 9 will not run)

## Where the reviewers overlap or disagree

These summaries point to the full findings below. They do not replace them.

| Topic | Zoom Out | Inventive Catalyst | Note |
|---|---|---|---|
| Partner visibility | ZO-04: partners see APPROVED plus their own financed deals; only the financing partner can make post-FINANCED transitions | IC-01: a reduced marketplace view at APPROVED; FINANCED and later restricted to the financing partner | **Both agree.** The current "APPROVED or later for all partners" leaks one partner's financing terms to competing partners. |
| Soft duplicates | ZO-02: remove from the build (scope creep); the approval rule repeats an existing rule | IC-03: keep the check but turn it into a gate that blocks approval until an admin records a decision; extend it to the same originator | **Both agree** that "approving needs an ADMIN reason" adds nothing, because §5 already requires a reason for every transition. **They disagree** on the fix: cut the feature, or strengthen it. |
| Immutability triggers / test reset | ZO-05: drop TRUNCATE and business-table DELETE triggers so tests can truncate | Not flagged: "unique data per test is a sound approach" | **They disagree.** You decide. |
| `verification_status` stored | ZO-06: compute it when serialising instead of storing it | Not flagged: "already solves the problem of the two statuses drifting apart" | **They disagree.** Minor. |
| Tamper evidence | ZO's "keep" list approves deferring hash-chaining to production | IC-02: §1 promises "tamper-evident", but nothing in the build provides it | **They disagree** on framing. At minimum, the goal's wording and the build should match. |

---

## Part A: Zoom Out (simplicity and scope)

**Reuse search:** the repo has only `README.md` (one heading) and the two docs. There is no code to reuse. The stack is standard and avoids custom building blocks.

### Verdict: Revise

The objective is clear (the context check passes). The core design is sound: one state machine, a status-guarded update for concurrency, DB constraints for Scenario D, and the audit row written in the same transaction. But several features go beyond the brief. The brief suggests 6-8 hours of work, and the design adds two features it does not ask for and a test-infrastructure cost. It also leaves out the API surface the brief lists as a deliverable.

### ZO-01: Major. Originator onboarding adds a second state machine nobody asked for
- **Location:** §3 lines 30-33; §4 line 47
- **Problem:** The brief (Task 2A) asks for originator registration, profile retrieval and update. The design adds:
  - PENDING_REVIEW / ACTIVE / SUSPENDED states
  - an ADMIN-only status-change endpoint that needs a reason and an audit entry
  - a "cannot submit unless ACTIVE" rule on receivable submission

  That is a second lifecycle, with its own permissions, audit and tests. No brief scenario uses it. It also makes the demo harder: a newly registered originator cannot submit until an admin activates it, which adds an extra step before the "receivable registration" demo.
- **Recommendation:** Create originators as ACTIVE. Drop the status field and the admin status endpoint. Add one line to §11 saying KYC/onboarding review is a future gate in front of submission.

### ZO-02: Major. Cross-originator soft-duplicate detection is scope creep, and one of its rules repeats an existing rule
- **Location:** §6 lines 83-87
- **Problem:** Scenario A is about the same originator sending the same invoice twice. The hard-duplicate rule (lines 80-82) fully covers it: normalised key, 409, audit record that survives the rollback, and a DB unique constraint as the final guard. The soft-duplicate path adds:
  - a cross-tenant query
  - a `possible_duplicate` flag plus a stored matched id
  - admin-only visibility rules that the DRR and audit serialisation must respect
  - an extra approval rule

  That approval rule adds nothing new. Line 65 already requires a non-empty reason on every transition, and line 59 already makes APPROVED ADMIN-only. So "approving a flagged receivable requires an ADMIN reason" is already true for every approval.
- **Recommendation:** Remove the soft-duplicate path from the build. Move "cross-originator double-financing detection (same debtor + amount + date)" to §11 as a named risk and future control. If you keep it, cut it down to the flag plus the audit row, and delete the redundant approval rule.

### ZO-03: Major. The API surface and how users are created are not defined
- **Location:** §9 lines 106-110; §3 table (lines 19-25)
- **Problem:** Task 2 lists "API endpoints for creating, retrieving and updating originators, debtors and receivables" as a deliverable. The design only says "REST under /api/v1". A fresh reader cannot tell:
  - who registers Debtors (originator? admin?)
  - how DEBTOR, FINANCING_PARTNER and ADMIN users and their linked entities come into existence (seed only?)
  - what the transition endpoint looks like (one `POST /receivables/:id/transitions` or one route per action)
  - how documents are attached

  These are architecture-level interface decisions, not weeds. They also decide which ownership checks have to exist.
- **Recommendation:** Add a short endpoint table: resource, method, path, allowed roles. Add one sentence on how the non-originator actors are provisioned. "Seeded; admin-only create endpoints" is enough.

### ZO-04: Major. Financing partner visibility and write scope are wider than the ownership model elsewhere
- **Location:** §3 line 24; §5 table lines 60-63; §11 item 5
- **Problem:** "APPROVED or later" lets every partner see receivables that another partner financed, including financing terms, settlement and recovery data in the DRR. The OVERDUE, UNDER_RECOVERY and SETTLED transitions are open to any FINANCING_PARTNER, not just the one that financed the receivable. This breaks the ownership principle the design enforces strictly for originators (and the spirit of Scenario C). The §11 open question only covers the APPROVED marketplace view, not post-financing access.
- **Recommendation:** Partners see APPROVED receivables (marketplace) plus receivables where `financing.partner_id` equals their JWT partner. Only that partner (or ADMIN) may make post-FINANCED transitions. This is one ownership predicate, applied the same way as for originators.

### ZO-05: Major. Immutability triggers are wider than the demo needs and force a workaround in testing
- **Location:** §7 lines 94-97
- **Problem:** The design puts triggers on:
  - audit_log and security_event, for UPDATE and DELETE (row level) and TRUNCATE (statement level)
  - receivable, financing and settlement, for DELETE

  This then forces a non-standard test strategy: a one-time `migrate reset` plus unique data per test, because tables cannot be truncated between tests. The brief only asks the candidate to *explain* how unauthorised modification or deletion is prevented. An append-only audit log is the valuable, demonstrable part. The business-table DELETE triggers protect against a path the design already removes ("No DELETE endpoints exist").
- **Recommendation:** Keep the append-only trigger on `audit_log` (and `security_event` if you want), but limit it to UPDATE and DELETE. Without a TRUNCATE trigger, the test suite can still truncate. Drop the DELETE triggers on business tables and keep them in the "production hardening" paragraph next to the restricted DB role. If you keep the full set, at least list the test-isolation cost as a conscious trade-off.

### ZO-06: Nit. `verification_status` is stored even though it is fully derived
- **Location:** §5 lines 66-67
- **Problem:** The design says the value is derived and written only by the state machine "so the two statuses cannot drift". Storing a derived value is exactly what creates a chance of drift. It also adds a second write on every transition.
- **Recommendation:** Compute `verification_status` from `status` plus the latest Verification outcome when serialising (receivable response and DRR). The brief's "current verification status" field is still met.

### ZO-07: Nit. The rejected-invoice rule creates a known dead end without naming the exit
- **Location:** §6 lines 88-89; §4 line 45
- **Problem:** The plain unique constraint includes REJECTED rows. So in the prototype a receivable rejected for a fixable reason, such as a wrong document, can never be resubmitted. Also, the soft-duplicate check ignores REJECTED rows but the hard check does not, which is inconsistent.
- **Recommendation:** This is acceptable for a prototype. Add one line naming the future mechanism, for example a partial unique index that excludes REJECTED rows or a `supersedes_id` link.

### ZO-08: Nit. The integration seam the brief asks for is missing
- **Location:** §1 non-goals (lines 10-11); §11 item 4
- **Problem:** Task 4.7 asks how banking, payment and verification services would be integrated. The header scopes this doc to "Tasks 2-5 (code)", but nothing points to where that explanation lives, and the design does not say where a provider would plug in.
- **Recommendation:** Don't build an adapter interface (YAGNI). Add one sentence pointing to the architecture doc. Optionally note the natural seams: a Verification record with a `source` field for future KYC/debtor-confirmation providers, and Settlement creation as the hook for payment callbacks.

### What is already right (keep it)
- A single state machine with a role and precondition table, plus `UPDATE ... WHERE status=<expected>`. This is the simplest correct concurrency control.
- DB CHECK and UNIQUE constraints as the final guard behind validation (Scenario A and D).
- The rejected-duplicate audit written in a separate transaction. This directly meets "maintain an audit record of the attempt".
- Production hardening (restricted DB role, hash-chaining, WORM storage) is documented, not built.
- Non-goals and the §11 limitations are explicit.

**Zoom Out summary:** Cut ZO-01, ZO-02 and most of ZO-05. Add the endpoint table (ZO-03) and the partner ownership rule (ZO-04).

---

## Part B: Inventive Catalyst (false compromises)

**Verdict:** I found seven false compromises: three Major and four Nit.

### IC-01: Major. Partners see each other's deals
- **Affected scope:** §3 line 24; §11 item 5 (lines 122-123)
- **False compromise:** The design treats this as a choice between two options. Either partners can browse receivables (the marketplace model), or receivables stay confidential. "APPROVED or later" means partner B can read the FINANCED, OVERDUE, UNDER_RECOVERY and SETTLED records that partner A financed. That includes A's advance, fee rate, settlement and recovery notes, through the full DRR. That is a confidentiality leak between competing financiers.
- **Proposed resolution (Segmentation of the read model):**
  - **APPROVED:** every partner sees a reduced marketplace view: amount, currency, due date, debtor name or country, and verification outcome.
  - **FINANCED and later:** only the partner on the `Financing` row (plus ADMIN) can see the receivable and its full DRR.
  - Any other partner gets 404 or 403, and the attempt is logged as a security event.
  - Item 5 then stops being an open question.
- **Secondary liabilities:**
  - You maintain two projections of the receivable or DRR.
  - The access matrix needs more test cases.
  - Someone has to decide which fields count as "marketplace-safe".

### IC-02: Major. "Tamper-evident" is claimed, but the mechanism that provides it is deferred
- **Affected scope:** §1 line 8; §7 lines 94-99
- **False compromise:** The goal promises a "tamper-evident" DRR. But hash-chaining, the part that actually provides tamper evidence, is deferred to production. The triggers that block UPDATE and DELETE do prevent changes through the app's database role. But anyone with owner or superuser rights can disable the triggers and leave no trace. So the prototype prevents changes but cannot detect them. A global chain would force every audit insert to wait for the previous one, but a chain per receivable does not.
- **Proposed resolution (Segmentation):**
  - Give each receivable its own hash chain over its `audit_log` rows: `row_hash = sha256(prev_row_hash || canonical(row))`.
  - Compute it in the same transaction as the conditional `UPDATE ... WHERE status=<expected>`. That update already serialises writes for each receivable, so no new lock is needed.
  - Show the head hash in the DRR. Add a small "verify chain" check (a test or an admin endpoint).
  - The simpler alternative is to remove the word "tamper-evident" from §1.
- **Secondary liabilities:**
  - The JSON serialisation of each row must be stable (fixed key order, decimal and date formats).
  - Future `audit_log` column changes need a versioned hashing scheme.
  - Audit rows that don't touch a receivable (e.g. Originator status changes) need their own chain or must be left out explicitly.

### IC-03: Major. The double-financing control does nothing, and an obvious duplicate pattern is never flagged
- **Affected scope:** §6 lines 83-87, with §5 line 65
- **False compromise:** The admin-only flag handles the privacy limit well. Two things undercut it:
  1. **The reason requirement adds nothing.** "Approving a flagged receivable requires an ADMIN reason" changes nothing, because line 65 already requires a reason for every transition. Nothing forces anyone to actually look at the flag.
  2. **Renumbered invoices slip through.** The soft rule only matches across *different* originators. If an originator renumbers an invoice (`INV-001` becomes `INV-001A`), with the same debtor, amount and issue date, it is neither a hard nor a soft duplicate.
- **Proposed resolution (a gate that forces an explicit decision):**
  - Give a flagged receivable an unresolved `duplicate_review` state.
  - APPROVED refuses (409) until an ADMIN records a decision (CLEARED or CONFIRMED_DUPLICATE) referencing the matched id. The decision is audited.
  - Extend the soft match to the same originator; that result can be shown to the originator, because nothing leaks.
  - Optionally, block financing while the matched receivable is FINANCED.
- **Secondary liabilities:**
  - One more admin step.
  - More false positives from legitimate repeat invoices to the same debtor on the same date.
  - More state machine and test matrix cases.

### IC-04: Nit. Disabled users keep access because JWTs cannot be revoked
- **Affected scope:** §11 item 6 (lines 124-125)
- **False compromise:** The design accepts that a disabled user keeps access for up to 15 minutes. For a FINANCING_PARTNER or ADMIN, that is enough to make financial changes. Every request already goes to Postgres for the ownership checks, so staying stateless buys almost nothing.
- **Proposed resolution (a version counter):**
  - Add `token_version` and `status` to `User`, and put `tv` in the JWT.
  - In the JWT strategy, look up the user by primary key and reject the token if the user is disabled or `tv` does not match.
  - Disabling a user or resetting a password increments `token_version`, which revokes every existing token at once. No denylist, no Redis.
- **Secondary liabilities:** one database read per request (caching it brings back a short staleness window); auth now depends on the database, which changes little.

### IC-05: Nit. Login throttling only works per instance
- **Affected scope:** §11 item 7 (lines 126-127); §3 lines 27-28
- **False compromise:** The design puts off shared throttling until Redis is added. But Postgres is already a shared store, and denials are already recorded in `security_event`, which nothing uses for active defence.
- **Proposed resolution:**
  - Log failed logins as security events, and count recent events per account and per IP within a time window for lockout or backoff.
  - Alternatively, keep `failed_login_count` and `locked_until` columns on `User`.
- **Secondary liabilities:**
  - Every failed login causes a DB write.
  - Attackers could lock out a victim's account. Key the limit on account plus IP and use backoff rather than a hard lock.
  - `security_event` is append-only and cannot be truncated, so a flood of bad logins grows it without limit. It needs a rate cap or aggregation, which also applies to the "every denial is logged" rule in §3.

### IC-06: Nit. The race path for duplicates may skip the audit record
- **Affected scope:** §6 lines 80-82; §5 lines 75-76
- **False compromise:** The text never says that a violation of the DB unique constraint (the race path) also produces the same 409 and `DUPLICATE_REJECTED` audit record. If it does not, the brief's audit requirement fails in exactly the concurrent case.
- **Proposed resolution:** Make the constraint violation the single trusted signal: insert or update first, catch Prisma `P2002` on the unique index, and turn it into the 409 plus the separate-transaction audit record. Keep the pre-check only as an optimisation. Create and PATCH share this one handler.
- **Secondary liabilities:** the code depends on Prisma error codes and on the constraint name.

### IC-07: Nit. OVERDUE depends on someone remembering to set it
- **Affected scope:** §5 lines 61, 73; §11 item 1 (line 117)
- **False compromise:** With no scheduler, a FINANCED receivable past due shows as FINANCED until a person moves it. That makes the brief's "monitored until settlement or recovery" view unreliable.
- **Proposed resolution (compute it when read instead of pushing it from a job):**
  - Add read-only `is_past_due` and `days_past_due`, calculated from `due_date` (UTC), on receivable and DRR responses and on list filters.
  - Keep the audited OVERDUE transition as the deliberate action that moves a receivable into recovery.
- **Secondary liabilities:**
  - Two related ideas to explain: "past due" (calculated) and OVERDUE (a workflow state). Clients may confuse them.
  - Date filtering on lists needs an index on `due_date`.

### Considered and not flagged
- Test reset strategy (§7 lines 96-97): unique data per test is a sound approach, not a compromise.
- Derived `verification_status` (§5 lines 66-67): already solves the problem of the two statuses drifting apart.
- Hiding soft-duplicate matches from originators (§6): a real privacy limit. Only the reason requirement attached to it is ineffective (IC-03).

---

## Failed reviewers
None.
