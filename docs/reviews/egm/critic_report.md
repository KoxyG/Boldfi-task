# Stage 7: Critic Review (round 1)

- **Target:** `docs/design/receivables-module-design.md`, lines 1-127 (FeatureRange, whole document)
- **Goldfish context:** `docs/assessment-brief.md`
- **Reviewers:** `egm-design` (feature-spec-standard), `egm-structural` (feature-spec-standard), `egm-style` (persona rules only)
- **Finding IDs:** `<reviewer>-<round>-<n>`: DES = design critic, STR = structural, STY = style.

## Round status

| Reviewer | Status | 🔴 | 🟡 | 🟢 |
|---|---|---|---|---|
| egm-design | completed | 2 | 12 | 7 |
| egm-structural | completed | 1 | 8 | 5 |
| egm-style | completed | 1 | 9 | 10 |

**Round 1 is not clean:** open Blocker and Major findings remain. Convergence needs two clean rounds in a row, with a cap of 5 rounds.

## Consolidated themes (deduplicated)

Each theme lists every raw finding that raises it, plus related findings from Stages 5 and 6. Severity is the highest any reviewer gave.

| # | Theme | Sev | Raw findings | Earlier stages |
|---|---|---|---|---|
| T1 | No "Alternatives Considered" section, which fails the feature-spec standard automatically | 🔴 | DES-1-01, STR-1-01 | none |
| T2 | Financing partners can read other partners' deals and run the OVERDUE, UNDER_RECOVERY and SETTLED transitions on them | 🔴 | DES-1-02, STY-1-04 (in part) | ZO-04, IC-01, C-06, C-07 |
| T3 | The doc claims "tamper-evident", but nothing built provides it, and the client supplies the document sha256 | 🔴 | DES-1-03, STY-1-01 | IC-02, C-01 |
| T4 | Financial and evidence rows can still be UPDATEd: the triggers block only DELETE on business tables, and Verification and DocumentReference rows are unprotected | 🟡 | DES-1-04 | none (new) |
| T5 | Race condition: a document upload or PATCH that read the old status can commit after a transition. The compare-and-set protects only the status column | 🟡 | DES-1-05 | none (new) |
| T6 | Some states are dead ends or never finish: DRAFT has no cancel, unfinanced APPROVED has no exit, UNDER_RECOVERY has no write-off | 🟡 | DES-1-06 | ZO-07 (related) |
| T7 | Debtor uniqueness and creator are undefined. A duplicated debtor record lets the same invoice through the hard-duplicate check. No UNIQUE key on originator | 🟡 | DES-1-07 | C-08 (related) |
| T8 | Duplicate rules: stripping separators makes different numbers collide ("1/23" and "12/3" both become "123"), and renumbering by the same originator is not flagged | 🟡 | DES-1-08 | IC-03 |
| T9 | The "flagged approval needs an ADMIN reason" rule adds nothing, because every transition already needs a reason | 🟡 | DES-1-09, STY-1-07 | ZO-02, IC-03, C-05 |
| T10 | The DRR has "same access as the receivable", which leaks the admin-only duplicate match through the audit history and shows debtors the partner's commercial terms | 🟡 | DES-1-10 | none (new) |
| T11 | Integration design (Task 4.7) is missing, and so is an architecture section | 🟡 | DES-1-11, STR-1-04 | ZO-08 |
| T12 | The doc doesn't say who creates debtors, partners and admin or debtor users, or who can update an originator profile | 🟡 | DES-1-12 | ZO-03, C-08 |
| T13 | No endpoint inventory. Security controls are buried under "API & errors" | 🟡 | STR-1-08 | ZO-03, C-09 |
| T14 | Risks section: no mitigations, no scalability limits (DRR audit history unpaginated, marketplace list, missing indexes, flooding of `security_event`), and risks are mixed with open questions | 🟡 | DES-1-13, STR-1-05 | IC-05 (flooding) |
| T15 | Separation of duties: one ADMIN can push a receivable through every step | 🟡 | DES-1-14 | none (new) |
| T16 | No problem statement, and Goals/Non-goals are not laid out as checkable lists | 🟡 | STR-1-02, STR-1-03, DES-1-15 | C-12 |
| T17 | The state machine renders as one paragraph because the lines have no list markers or code fence | 🟡 | STR-1-06 | none (new) |
| T18 | The data model is only a list of entity names: no fields, relationships or ER diagram | 🟡 | STR-1-07 | none |
| T19 | No links. Scenarios A–D are undefined, and "no rows written" in D is ambiguous. The Postman path is missing | 🟡 | STR-1-09, STY-1-08, STY-1-10 | C-02 |
| T20 | Wording contradicts itself: "never from request body" versus ADMIN passing `financingPartnerId`, and the financing payload lists "partner" although partner identity comes from the JWT | 🟡 | STY-1-02, STY-1-05 | none |
| T21 | "Denial" is undefined, so it's unclear which responses write `security_event`. 403 vs 404 is not decided. Security events can be lost when a transaction rolls back | 🟡 | STY-1-03, DES-1-18 | C-10 |
| T22 | "SUBMITTED / APPROVED or later" is ambiguous because the lifecycle branches | 🟡 | STY-1-04 | C-06 |
| T23 | No mapping from receivable status to `verification_status`, and "cannot drift" overstates the guarantee | 🟡 | STY-1-06, DES-1-16 (in part) | C-03, ZO-06 |
| T24 | Security values are not given: the JWT lifetime appears only in §11, and the throttle limits never appear | 🟡 | STY-1-09 | C-14 |
| T25 | Transition table rows leave out the source state, and "VC" is never defined | 🟢 | STR-1-10, STY-1-12, STY-1-13, DES-1-16 | C-04 |
| T26 | Money: input format and rounding are undefined, and Decimal(18,2) doesn't fit currencies like JPY or KWD | 🟢 | DES-1-17 | none |
| T27 | When the DB constraint catches a duplicate race (P2002), the handler must also write `DUPLICATE_REJECTED` | 🟢 | DES-1-19 | IC-06 |
| T28 | Financing bounds: advance > 0 and the fee-rate range and unit are not given | 🟢 | DES-1-20 | C-11 |
| T29 | The test plan doesn't cover the integrity claims (triggers, concurrency, partner isolation, frozen documents) | 🟢 | DES-1-21 | none |
| T30 | Formatting and wording nits: paragraphs merge when rendered, mixed snake_case and camelCase, mixed British and American spelling, symbol shorthand, misplaced test-reset text, no metadata block, overclaiming words | 🟢 | STR-1-11..14, STY-1-11, STY-1-14..20 | none |

---

## Raw findings: egm-design

**Verdict:** does not pass.

- **DES-1-01 🔴 (whole doc; 13-17). No Alternatives Considered section.**
  - **Problem:** The standard fails a spec that proposes one path with no rejected options. Decisions with no stated alternative:
    - one status column plus derived `verification_status`, versus two state machines
    - triggers, versus role grants, versus trigger-written audit rows
    - audit rows written by the app, versus by triggers
    - compare-and-set, versus `FOR UPDATE` or a version column
    - hard 409 on a normalised match, versus flag-for-review
    - stateless JWT, versus sessions or refresh tokens
    - marketplace visibility, versus offer-based visibility
  - **Fix:** For each decision, list one or two rejected options with a concrete cost, complexity or scale trade-off.
- **DES-1-02 🔴 (24, 60-63, 122-123). Partners can read and change other partners' deals.**
  - **Problem:** Any partner sees FINANCED, SETTLED and UNDER_RECOVERY receivables financed by others, including advance, fee and settlement data. The →OVERDUE, →UNDER_RECOVERY and →SETTLED transitions have no ownership check, so Partner B can mark Partner A's deal SETTLED. This is Scenario C one layer up.
  - **Fix:** Partners see APPROVED receivables plus those where `financing.partner_id` matches the JWT partner. Require the same match for post-FINANCED transitions. Write a security event on a mismatch, and add an E2E test.
- **DES-1-03 🟡 (8, 94-99, 103). "Tamper-evident" is not delivered.**
  - **Problem:** The app's DB role owns the triggers and can disable them. Hash-chaining is not built. The document sha256 is supplied by the client and never checked.
  - **Fix:** Reword to "append-only (trigger-enforced)", or build a per-row hash chain (`sha256(prev_hash || row)`) plus a DRR hash. State the client-asserted hash as a limit.
- **DES-1-04 🟡 (94-96). Financial rows can be updated after the fact.**
  - **Problem:** Only DELETE is blocked on receivable, financing and settlement. Amount, currency, debtor and dates can change after submission. Financing and settlement rows are mutable. DocumentReference and Verification rows are unprotected, although the brief asks how *modification* is prevented.
  - **Fix:** Reject UPDATE of financial columns on `receivable` when status is not DRAFT. Make financing, settlement, verification and document_reference append-only, or freeze them.
- **DES-1-05 🟡 (68-69, 74-76). Race on frozen documents and DRAFT-only PATCH.**
  - **Problem:** The compare-and-set covers only status. An upload or PATCH that read the old status can commit after a concurrent transition.
  - **Fix:** Use `SELECT ... FOR UPDATE`, or check status in the same statement or trigger. Document it and test it.
- **DES-1-06 🟡 (50-54). Dead-end states.**
  - **Problem:**
    - DRAFT has no exit, so an abandoned draft keeps its invoice number forever.
    - APPROVED, if never financed, has no exit.
    - UNDER_RECOVERY can only end in SETTLED with full payment, so there is no write-off.
  - **Fix:** Add CANCELLED/WITHDRAWN and WRITTEN_OFF, or record these as limits in §11 with how ops handles them.
- **DES-1-07 🟡 (39, 45, 79-81). Debtor uniqueness is undefined.**
  - **Problem:** If originators can create debtors, registering "ACME Ltd" twice lets the same invoice through the hard-duplicate check. Originator has no UNIQUE identifier (brief line 85).
  - **Fix:** Define natural keys and UNIQUE constraints, for example registration number plus country. State who creates debtors. Consider fuzzy debtor matching.
- **DES-1-08 🟡 (79, 83-84). Duplicate-rule false positives and a fraud gap.**
  - **Problem:** "1/23" and "12/3" both normalise to "123", so a legitimate invoice gets a hard 409. Renumbering by the same originator is not flagged.
  - **Fix:** Hard-reject only on an exact match after case and whitespace normalisation, and flag separator collisions for review. Apply the soft check to the same originator too.
- **DES-1-09 🟡 (65, 86-87). The flagged-approval control does nothing.**
  - **Fix:** Require a `duplicateOverride` acknowledgment that references the matched ID, or require four-eyes approval.
- **DES-1-10 🟡 (23, 85-86, 104). DRR access contradicts the admin-only duplicate data.**
  - **Problem:** The full audit history in the DRR includes `DUPLICATE_FLAGGED` with the other originator's receivable ID. Debtors would also see the partner's advance and fee.
  - **Fix:** Define field-level redaction per role, and filter audit actions by role.
- **DES-1-11 🟡 (3; brief Task 4.7). Integration design is missing.**
  - **Fix:** Add integration seams: a verification-provider interface, payment and settlement webhooks with idempotency, and an outbox or event publication on state change.
- **DES-1-12 🟡 (30-36; brief 80-99). Debtor and partner onboarding and profile updates are undefined.**
  - **Fix:** Add an onboarding table: entity, creator role, linking mechanism, audit action.
- **DES-1-13 🟡 (102-104, 116-127). No scalability limits.**
  - **Problem:**
    - the DRR's audit history is unpaginated
    - the marketplace list has no pagination
    - no indexes are listed beyond the unique key; the soft-duplicate lookup scans the table
    - an authenticated user can flood `security_event`, which cannot be truncated
  - **Fix:** Add pagination, list the indexes, rate-limit or sample repeated denials, and record these as limits.
- **DES-1-14 🟡 (25, 58-63). Separation of duties.**
  - **Problem:** One ADMIN can submit, verify, approve, finance and settle the same receivable.
  - **Fix:** Require four-eyes on APPROVED and FINANCED, or record it as a known risk with audit-based detection.
- **DES-1-15 🟢 (5-11). No problem statement.**
- **DES-1-16 🟢 (59-63). Table rows have no source states, and the `verification_status` mapping is missing,** including what happens after REJECTED from SUBMITTED.
- **DES-1-17 🟢 (43, 48). Money input format.**
  - **Problem:** JSON numbers lose precision. Rounding of 3-decimal input is undefined. Decimal(18,2) doesn't fit JPY or KWD.
  - **Fix:** Accept string input validated by regex. Use a currency allow-list, or store scale per currency.
- **DES-1-18 🟢 (27-28, 65). Security events lost to rollback; 403 vs 404 undefined.**
  - **Fix:** Write security events outside the business transaction. Decide 403 vs 404 for cross-tenant reads.
- **DES-1-19 🟢 (81-82).** The P2002 race path must also write `DUPLICATE_REJECTED`.
- **DES-1-20 🟢 (60, 71).** Add bounds for advance > 0 and the fee-rate range. State the settlement currency rule.
- **DES-1-21 🟢 (112-114). Tests for the integrity claims.**
  - UPDATE, DELETE and TRUNCATE on `audit_log` raise an error.
  - Concurrent transitions give one success and one 409.
  - One partner is denied another partner's receivable.
  - A document cannot be added after UNDER_VERIFICATION.

## Raw findings: egm-structural

**Verdict:** does not pass the Feature Specification Standard.

**Section coverage:**

| Required by the standard | In the doc |
|---|---|
| Problem Statement | missing |
| Goals & Non-Goals | partly (§1) |
| Proposed Architecture | missing |
| Alternatives Considered | missing |
| Risks & Mitigations | partly (§11) |

- **STR-1-01 🔴 (13-17).** No Alternatives Considered section. It lists the same decisions as DES-1-01, plus the stack (for example Express/TypeORM or Django).
- **STR-1-02 🟡 (5-8).** No Problem Statement; §1 describes the solution. **Fix:** add 2-4 sentences covering the actors, the workflow gap, and the integrity and traceability need (brief lines 26-48).
- **STR-1-03 🟡 (5-11).** "Goal" is singular and non-goals are inline. **Fix:** "## Goals & Non-Goals" with two bulleted lists of checkable deliverables.
- **STR-1-04 🟡 (13-17, 38-41, 106-110).** No Proposed Architecture section.
  - **Problem:** It doesn't show the module layout, the request→guard→service→state machine→transaction→audit flow, or the integration points that Task 4.7 needs.
  - **Fix:** Add the section, or link to an architecture doc that covers it.
- **STR-1-05 🟡 (116-127).** §11 mixes risks, limitations and open questions, and most items have no mitigation.
  - **Problem:** Security items are scattered across §6, §7 and §9. There are no scalability limits.
  - **Fix:** Split it into "Risks & Mitigations" (a table: Risk | Category | Impact | Prototype mitigation | Production mitigation) and "Open Questions".
- **STR-1-06 🟡 (50-54).** The state-machine lines render as one paragraph. **Fix:** use a code fence, a list, or a Mermaid `stateDiagram`.
- **STR-1-07 🟡 (38-48).** The data model is only names.
  - **Problem:** No fields, cardinalities or ER diagram (brief line 149). The originator's identifier, country and contact are missing.
  - **Fix:** Add H3 subsections: entities and relationships, key fields, money (merge lines 43 and 48), constraints.
- **STR-1-08 🟡 (106-110).** No endpoint inventory (brief lines 153-154), and security is tucked into the API section. **Fix:** an endpoint table (Method | Path | Roles | Purpose) and a separate "## Security" section.
- **STR-1-09 🟡 (3, 113-114).** No links. **Fix:**
  - Link the brief.
  - Define the scenarios inline: A = duplicate, B = invalid transition, C = unauthorised access, D = invalid financial data.
  - Give the Postman and Swagger paths.
- **STR-1-10 🟢 (56-63).** Mixed FROM→TO and →TO rows, "VC" undefined, and REJECTED has no precondition.
- **STR-1-11 🟢 (19-36).** §3 mixes visibility, onboarding and identity sourcing; use H3 subsections.
- **STR-1-12 🟢 (14-17, 43-48).** Lines run together when rendered; separate them with blank lines or bullets.
- **STR-1-13 🟢 (whole).** snake_case and camelCase are mixed, backtick use is inconsistent, and both `audit_log` and `AuditLog` appear.
- **STR-1-14 🟢 (3).** No author, date, version or reviewers.

## Raw findings: egm-style

**Verdict:** changes required.

- **STY-1-01 🔴 (8, 99). "Tamper-evident" is false for the prototype, and "complete" can't be measured.**
  - **Rewrite:** "...produce a DRR containing the fields listed in §8. Audit and financial rows are protected against UPDATE/DELETE by database triggers (§7). Tamper-evidence (hash-chaining) is not built."
- **STY-1-02 🟡 (27-28 vs 35-36). "Never from request body" is broken by the ADMIN `financingPartnerId` rule.**
  - **Rewrite:** "For non-ADMIN users, ownership and partner identity come only from the JWT; body or query values for these fields are ignored. ADMIN may pass `financingPartnerId` explicitly."
- **STY-1-03 🟡 (28). "Denial" is undefined.**
  - **Rewrite:** "Every 401 and 403 response writes one `security_event` row; validation (400) and state-conflict (409) errors do not."
- **STY-1-04 🟡 (23-24). "Or later" doesn't work on a branching lifecycle.**
  - **Rewrite:** list the status sets for each role explicitly. For partners: APPROVED (all); FINANCED and later only where the Financing row names this partner.
- **STY-1-05 🟡 (60 vs 35). The payload lists "partner" although identity comes from the JWT.**
  - **Rewrite:** "`advanceAmount` (≤ invoice amount, same currency), `feeRate` (decimal, e.g. 0.025 = 2.5%); `financingPartnerId` is required for ADMIN only."
- **STY-1-06 🟡 (66-67). No mapping, and "cannot drift" holds only for writes through the app.**
  - **Rewrite:** add the mapping, then: "Only the state machine writes `verification_status`; no endpoint accepts it."
- **STY-1-07 🟡 (86-87 vs 65). The flagged-approval rule is redundant.**
  - **Rewrite:** drop it, or require `duplicateOverride=true` and record the matched id in the audit row.
- **STY-1-08 🟡 (114). "No rows were written" doesn't say which rows.**
  - **Rewrite:** "no `receivable` or `audit_log` row is created for the rejected request."
- **STY-1-09 🟡 (109). "Short-lived" and "throttling" have no values.**
  - **Rewrite:** "JWT TTL 15 minutes; login throttled to N attempts per M seconds per IP and email (in-memory; see §11.7)."
- **STY-1-10 🟡 (113). "Full transition matrix" is vague and the scenarios are undefined.**
  - **Rewrite:** "every (from, to, role) combination…". Scenarios: A duplicate; B DRAFT→FINANCED; C cross-originator read; D negative amount or due date before issue date.
- **STY-1-11 🟢 (16-17).** "Strong module boundaries", "maps to future service split", "gives us" and "typed end to end" are subjective or overstated.
- **STY-1-12 🟢 (59).** "VC" is undefined.
- **STY-1-13 🟢 (56-63 vs 71-73).** The advance and due-date rules are duplicated, and the table rows have no source state.
- **STY-1-14 🟢 (73).** "UTC" is stated twice.
- **STY-1-15 🟢 (74).** "Frozen from … on" is informal, and the error code (409) is not given.
- **STY-1-16 🟢 (43, 48).** The money rules are split apart; merge them.
- **STY-1-17 🟢 (45/79, 109).** normalized / Normalised / serialised mix spellings.
- **STY-1-18 🟢 (10, 43, 66, 117).** "+" and "→" are used as words. Line 117 is circular.
- **STY-1-19 🟢 (96-97).** The test-reset procedure belongs in §10.
- **STY-1-20 🟢 (89, 102, 120, 123).**
  - "ADMIN-reviewed path (future)" describes something that doesn't exist in the present tense.
  - "Canonical" is undefined.
  - "(strong anti-fraud control)" is subjective.
  - "Marketplace model" is jargon.

## Failed reviewers
None.
