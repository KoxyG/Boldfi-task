# Stage 8: Intermediate Zoom Out Review

- **Target:** `docs/design/receivables-module-design.md`, lines 1-127 (unchanged since Stage 5)
- **Goldfish context:** `docs/assessment-brief.md`, `zoom_out_report.md`, `comprehension_report.md`, `critic_report.md`
- **Reviewer:** `egm-zoom-out` (standard: zoom-out-standard)
- **Reuse search:** the repo has only `README.md` and the docs. There is no code to reuse. There is also no Task 1 architecture doc, which matters for F-07.

## Verdict: Revise. Accept a minimum set of the proposals and reject most of them.

The objective is clear, so the context check passes. The core design is still sound. The risk has moved: Stages 6 and 7 raised about 30 themes on top of Stage 5. Applying all of them would roughly triple the document. It would also add new states, a review gate, two read projections, a hash chain, token versioning, more triggers and an outbox, for a prototype the brief sizes at 6-8 hours.

Most real gaps close with one line each. The biggest simplification is to cut two features: soft duplicates and originator status. That removes about six downstream findings without writing any new text for them.

**Category tags:**
- **E**: essential for a graded requirement or scenario.
- **C**: cheap clarification.
- **L**: record as a limitation, don't build.
- **X**: reject.

## Findings

### F-01: Major. Soft duplicates: cut them (ZO-02 wins over IC-03, DES-1-08 and DES-1-09)
- **Location:** §6 lines 83-87.
- **Problem:** Stage 7 piles more onto a feature the brief does not ask for:
  - a `duplicate_review` gate
  - a `duplicateOverride` flag
  - four-eyes approval
  - same-originator matching
  - per-role audit filtering (DES-1-10)

  Scenario A is fully met by the hard-duplicate rule: 409, an audit record that survives rollback, and the DB unique constraint.
- **Recommendation (X, then L):** Delete the soft-duplicate paragraph. That closes C-05, T9, the audit-leak half of T10, and the soft-duplicate table scan in DES-1-13. Add one §11 line: "Cross-originator and renumbered-invoice double financing (same debtor, amount and date) is not detected. A future control is a review flag before APPROVED."

### F-02: Major. Originator status: cut it (ZO-01); this also removes C-13
- **Location:** §3 lines 30-33; §4 line 47.
- **Problem:** C-13 asks for more rules about suspended originators and admin overrides. That is a sign the extra lifecycle costs more than it is worth. Meanwhile the fields the brief does require are missing: a unique identifier, country and contact (brief lines 84-89; STR-1-07).
- **Recommendation (X for the status, E for the fields):** Create originators as ACTIVE. Add `registration_number` (UNIQUE), `country` and `contact` to Originator. Add one §11 line saying KYC review is a future gate in front of submission.

### F-03: Major. Partner access: use one ownership predicate, not two projections (ZO-04 wins over IC-01)
- **Location:** §3 line 24; §5 lines 61-63; §11 item 5.
- **Problem:** All stages agree this is a real hole: partner B can read partner A's deals and also mark them SETTLED. IC-01's reduced "marketplace view" and DES-1-10's field-level redaction add two serialisers plus a test matrix. At APPROVED there is no financing data yet, so a reduced view protects almost nothing.
- **Recommendation (E):** Replace "or later" with explicit status sets for each role. This also covers C-06 and STY-1-04.
  - **Partners:** APPROVED, plus any receivable where `financing.partner_id` matches the JWT partner.
  - **Post-FINANCED transitions:** need the same match.
  - **DEBTOR:** reads the receivable resource only, not the DRR. This removes the leak of financing terms without redaction logic.

  Add one E2E test: a partner is denied another partner's deal.

### F-04: Major. The API surface, how actors are created, and debtor identity are essential and cheap (ZO-03, C-08, C-09, T12, T13, DES-1-07)
- **Location:** §9; §3.
- **Problem:** The brief requires endpoints as a deliverable (lines 153-154), and the demo needs debtors and partner users to exist. DES-1-12 proposes a separate onboarding table with an "audit action" column. That is more than needed. DES-1-07's fuzzy debtor matching is bloat.
- **Recommendation (E):**
  - Add one endpoint table with columns Method | Path | Roles, using the actual `/api/v1` prefix.
  - Add one sentence on provisioning: "ADMIN creates debtors and partners; DEBTOR, FINANCING_PARTNER and ADMIN users are seeded or created by admin."
  - Add `UNIQUE(registration_number, country)` on Debtor.
  - Profile updates: owner or ADMIN.
  - Reject fuzzy matching.

### F-05: Major. "Tamper-evident": change the wording, don't build a hash chain (IC-02, C-01, DES-1-03, STY-1-01)
- **Location:** §1 line 8; §7 line 99.
- **Recommendation (C, then L):** Use STY-1-01's rewrite ("append-only, trigger-enforced"). Keep hash-chaining under production hardening. Add one limitation: the document sha256 is client-supplied and not verified, which is consistent with the non-goal of real document storage. Reject the per-receivable chain (X).

### F-06: Major. Triggers: go narrower, not wider (ZO-05 wins over DES-1-04; IC's "sound" view is set aside)
- **Location:** §7 lines 94-97.
- **Problem:** DES-1-04 wants extra UPDATE triggers on receivable columns, and on financing, settlement, verification and document_reference. That goes the opposite way from ZO-05. The brief only asks the candidate to *explain* how modification is prevented (line 203).
- **Recommendation (C):** Keep the UPDATE/DELETE triggers on `audit_log` and `security_event` only. State that business rows are protected by the API: there are no update or delete endpoints for financing, settlement, verification or documents, and PATCH works only in DRAFT. DB-level protection for business tables then goes under production hardening. Without the TRUNCATE trigger, tests can truncate normally, so the reset paragraph can go (this also covers STY-1-19).

### F-07: Major. Alternatives, problem statement and architecture: keep them short (T1, T11, T16, STR-1-04, DES-1-11)
- **Problem:** The 🔴 "missing Alternatives" finding comes from a feature-spec standard. Still, brief Task 1.7 does ask the candidate to justify their choices, so a short version earns marks. DES-1-01 lists 7 decisions, and STR-1-01 adds the stack. A section per decision is overhead.

  DES-1-11 proposes a provider interface, webhooks and an outbox. That is building integration, which the brief explicitly says need not be implemented (lines 245-246).

  Also, no Task 1 architecture doc exists in the repo, so a "link to the architecture doc" has no target yet.
- **Recommendation (C):**
  - **Alternatives:** a table of 4-5 rows, one line each: stack; compare-and-set vs `FOR UPDATE`; app-written audit vs triggers; marketplace vs offer-based visibility; stateless JWT vs sessions.
  - **Problem statement:** 2-3 sentences plus a link to the brief.
  - **Integration:** one paragraph naming the seams (Verification `source`, Settlement creation as the hook for payment callbacks). Don't build it.
  - **Task 1:** either confirm the Task 1 doc is planned, or add a short module and data-flow paragraph here.

### F-08: Major. Verification and `verification_status` need definitions (C-03, C-04, T23, T25); ZO-06 vs Stage 5 IC is resolved toward ZO-06
- **Problem:** The brief requires the verification status and findings to be recorded (lines 43, 121). Right now the doc gives no mapping and no Verification fields.
- **Recommendation (E/C):**
  - Verification = {outcome PASSED|FAILED, findings text, created by ADMIN}. The latest Verification decides APPROVED.
  - Add a mapping table of about 5 rows. REJECTED with no Verification maps to NOT_STARTED.
  - Compute `verification_status` when reading instead of storing it. This removes the "cannot drift" overclaim.
  - Spell out "VC".

### F-09: Nit. One-line fixes that close real correctness gaps (C)
- Define "denial" as 401/403, written to `security_event` in a separate transaction. This reuses the existing pattern for the duplicate audit and fixes DES-1-18. Pick either 403 or 404 for cross-tenant reads and state it.
- Precondition failures return 409, and payload failures return 400 (C-10).
- A P2002 constraint violation produces the same 409 plus the `DUPLICATE_REJECTED` audit row (IC-06, DES-1-19; all stages agree).
- PATCH and document insert check the status inside the same row-locked transaction (DES-1-05). Use one sentence; no new mechanism.
- Rewrite "never from request body" to resolve the conflict with the ADMIN `financingPartnerId` rule (STY-1-02, STY-1-05).
- Fee rate is a fraction (e.g. 0.025), and advance > 0 (C-11, DES-1-20).
- Money input is a decimal string (DES-1-17). This matters for Scenario D.
- Put the JWT TTL and the throttle values in §9 (STY-1-09).

### F-10: Nit. Tests and scenarios (C-02, T19, T29)
- **Recommendation (C):**
  - Add one line per Scenario (A-D) and link the brief.
  - Replace D's "no rows" with "no `receivable` or `audit_log` row".
  - Add three cheap tests: partner isolation, a concurrent transition (one 200 and one 409), and an UPDATE on `audit_log` raising an error.

  Don't spell out a full integrity test suite.

### F-11: Major. Record these as limitations, don't build them (L)
- JWT revocation via `token_version` (IC-04). There is no user-disable feature anyway.
- DB-backed throttling (IC-05).
- Computed `is_past_due` (IC-07).
- CANCELLED and WRITTEN_OFF states (DES-1-06). They also go beyond the brief's fixed list of 10 statuses.
- Four-eyes approval (DES-1-14).
- DRR audit pagination, an index list, and `security_event` flooding (DES-1-13). Only list endpoints should paginate.
- Decimal(18,2) not fitting JPY or KWD (DES-1-17).
- Separator collisions such as "1/23" vs "12/3" (DES-1-08), noted as an accepted trade-off.

Turn §11 into a two-column table: Risk | Prototype handling / future control. This gives the brief's "additional risks and preventive controls" (line 304) and "identify incomplete functionality" (line 392) for free. Skip the 5-column table with categories (STR-1-05).

### F-12: Nit. Formatting
- **Recommendation:** Put the state machine in a code fence (STR-1-06), and separate the lines that run together when rendered. Apply naming and spelling consistency only while editing those lines anyway.
- Skip: the H3 restructuring of §3, the metadata block, and the field-level data model in the doc. Use the Prisma schema or ER diagram deliverable for the data model, and add one line linking to it.

## Conflicts and how to resolve them

| Topic | Positions | Resolve toward |
|---|---|---|
| Soft duplicates | ZO-02 cut / IC-03 gate / DES-1-08 widen / DES-1-09 override | Cut (F-01) |
| Partner visibility | IC-01 two projections, DES-1-10 redaction / ZO-04 one predicate | One predicate, and no DRR for debtors (F-03) |
| Triggers | ZO-05 narrow / DES-1-04 widen / IC "fine as is" | Narrow, with API-level protection explained (F-06) |
| Stored `verification_status` | ZO-06 compute on read / IC fine / T23 mapping | Compute on read, and add the mapping (F-08) |
| Tamper evidence | IC-02 build a chain / STY-1-01 reword | Reword (F-05) |
| Integration | DES-1-11 interface + webhooks + outbox / ZO-08 one sentence | One paragraph naming the seams (F-07) |
| Originator status | ZO-01 cut / C-13 clarify | Cut (F-02) |
| Alternatives section | DES/STR full section / YAGNI | Compact 4-5 row table (F-07) |

## Minimum change set, in priority order
1. Partner ownership predicate, explicit visible statuses per role, and no DRR for DEBTOR (F-03).
2. Endpoint table plus one provisioning sentence; unique identifier, country and contact on Originator; unique key on Debtor (F-02, F-04).
3. Delete soft duplicates and originator status, and move both to §11 (F-01, F-02).
4. Verification fields and the `verification_status` mapping, computed on read (F-08).
5. Reword "tamper-evident"; narrow the triggers to the audit tables; drop the special test-reset paragraph (F-05, F-06).
6. The one-line fixes in F-09: denial definition, status codes, the P2002 audit path, body vs JWT identity, money input, fee unit, security values.
7. Define Scenarios A-D, link the brief, add three tests (F-10).
8. Compact alternatives table, problem statement, integration-seams paragraph, and confirm the Task 1 doc exists (F-07).
9. Rewrite §11 as a Risk | Handling table that includes the F-11 limitations.
10. Code-fence the state machine (F-12).

Everything else in Stages 6 and 7 is either covered by these 10 changes or should be rejected.

## Orchestrator notes (not from the reviewer)
- The reviewer's two biggest cuts are soft duplicates and originator status. Both are **design decisions that belong to you.** They make the design simpler, but they also take away fraud and onboarding controls that you may have added on purpose, for example to show risk awareness in an assessment. If you keep either one, the Stage 6 and 7 findings on it (C-05, C-13, T9, T10, DES-1-08) come back and need fixing instead.
- The trigger question also remains open: ZO-05 and F-06 say narrow them, DES-1-04 says widen them, and Stage 5 IC says they're fine as they are.

## Failed reviewers
None.
