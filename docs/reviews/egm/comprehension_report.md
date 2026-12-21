# Stage 6: Comprehension Test

- **Target:** `docs/design/receivables-module-design.md`
- **FeatureRange:** lines 1-127 (whole document)
- **DetailedRange:** N/A. The document has no implementation plan section, so there is no detailed paraphrase.
- **Reviewer:** `egm-comprehension`. No document standard and no context files were supplied: this stage tests whether the doc can be understood on its own.

---

## Paraphrase (FeatureRange)

### What this proposes
This is a backend-only prototype for BoldFi, built with NestJS, Prisma and Postgres. It tracks invoices ("receivables") that businesses ("originators") are owed by their customers ("debtors"). The invoices can be financed by third parties ("financing partners").

- **Lifecycle:** each receivable moves through one state machine: draft, submitted, admin verification, approved, financed, then settled, overdue or under recovery. Each move is restricted by role and needs a reason. Concurrent moves are blocked with a conditional UPDATE.
- **Duplicates:** the same invoice number from the same originator to the same debtor is a hard duplicate and is refused. A matching debtor, amount and issue date from a different originator is a soft duplicate: it is accepted but flagged, and only admins can see the flag.
- **Audit:** every change is written to an append-only audit log in the same transaction. Postgres triggers stop anyone editing or deleting audit rows or financial records. Permission denials go to a separate security-event table.
- **DRR:** one endpoint returns a "Digital Receivable Record", a single JSON document holding everything known about a receivable, including its full audit history.

### How the existing system works, per this document
The document does not describe any existing system. It reads as a greenfield prototype for a "BoldFi assessment", made up of "Tasks 2–5". The only existing things it implies are seed data ("seeded originators are ACTIVE") and the assessment itself, and neither is described. There is no statement of what BoldFi is, or of what Task 1 or the assessment brief contains.

---

## Findings

### C-01: Major. "Tamper-evident" DRR has no mechanism behind it
- **Affected Scope:** §1 line 8; §7 lines 98-99; §8
- **Description:** The goal promises a tamper-evident DRR, but I cannot link that promise to any mechanism. §8 describes the DRR as plain canonical JSON, with no hash, signature or version. §7 says hash-chaining audit rows is "documented, not built". The only integrity controls described are triggers that block UPDATE and DELETE. That makes records tamper-resistant against the application role, not tamper-evident to someone reading a DRR.
- **What a reader needs:** What exactly makes the DRR tamper-evident in this prototype? For example, the document sha256 hashes plus append-only triggers. Or, if it is only tamper-resistant, the goal should say so. Also: who computes the document sha256, the client or the server? If the client supplies the hash, it proves nothing.

### C-02: Major. "Scenarios A–D" are never defined
- **Affected Scope:** §10 lines 113-114
- **Description:** The E2E plan rests on Scenarios A to D, but none of them is described anywhere. Scenario D "asserts no rows were written". That seems to contradict line 28 (every denial writes a `security_event`) and line 81 (a rejected duplicate still writes an audit row). I cannot guess what Scenario D does.
- **What a reader needs:** A one-line description of each scenario, or a link to the assessment brief that defines them.

### C-03: Major. How `verification_status` maps to receivable status is not given
- **Affected Scope:** §5 lines 66-67
- **Description:** The document says `verification_status` (NOT_STARTED / IN_PROGRESS / VERIFIED / FAILED) is derived by the state machine, but it never gives the derivation. Open cases:
  - Does REJECTED from SUBMITTED, before any verification has happened, give FAILED or NOT_STARTED?
  - Is VERIFIED set at VERIFICATION_COMPLETED, or only at APPROVED?
  - The Verification outcome is "PASSED" (line 59) while the status says "VERIFIED". That is two vocabularies for one idea.
- **What a reader needs:** A mapping table from receivable status (and Verification outcome) to `verification_status`.

### C-04: Major. The Verification entity and its workflow are undefined
- **Affected Scope:** §4 line 39; §5 line 59
- **Description:** It is not stated who creates a Verification, through which endpoint, what fields it holds, or what outcome values exist besides PASSED. It is also unclear whether one receivable can have several Verifications ("verification history" on line 103 suggests it can). If so, which one decides APPROVED? "VC" is an abbreviation that is never expanded; I assume it means VERIFICATION_COMPLETED.
- **What a reader needs:** The fields of a Verification, its outcome values, how it is created, and which Verification decides approval. Spell out "VC".

### C-05: Major. Soft-duplicate "ADMIN reason" rule adds nothing new
- **Affected Scope:** §6 lines 86-87, against §5 line 65
- **Description:** Line 65 says every transition already needs a non-empty reason, and only ADMIN can approve. So "approving a flagged receivable requires an ADMIN reason" adds no visible extra control. Either it means something else, or the double-financing risk is not actually mitigated.
- **What a reader needs:** What is extra for flagged receivables? Possible answers: a separate acknowledgement field, an explicit override flag, or a specific audit action.

### C-06: Major. "Or later" is ambiguous on a branching state machine, and this affects access control
- **Affected Scope:** §3 lines 23-24
- **Description:** "SUBMITTED or later" (DEBTOR) and "APPROVED or later" (FINANCING_PARTNER) assume a straight line, but the lifecycle branches. REJECTED can be reached from SUBMITTED, UNDER_VERIFICATION or VERIFICATION_COMPLETED. It is unclear whether a debtor sees REJECTED receivables, or whether a partner does.
- **What a reader needs:** An explicit list of the visible statuses for each role.

### C-07: Major. Partner rights after financing are not scoped
- **Affected Scope:** §5 lines 61-63; §11 item 5
- **Description:** Any FINANCING_PARTNER can see every APPROVED receivable (marketplace model). After APPROVED→FINANCED, the document does not say whether only the financing partner can move it to OVERDUE, UNDER_RECOVERY or SETTLED, or whether any partner can. Line 27's service-layer ownership rule covers originators and debtors, but the partner rule is never written down.
- **What a reader needs:** A statement of which partner may perform the post-financing transitions and read post-financing data.

### C-08: Major. How debtor, partner and admin accounts come to exist is not described
- **Affected Scope:** §1 line 6; §3 lines 30-33; §4 line 47
- **Description:** Only originator self-registration is described. The document never says how Debtor records are created, by whom or through what endpoint, or how DEBTOR, FINANCING_PARTNER and ADMIN users come into being. "Seeded" is mentioned once, but the seed contents are never described. Someone trying to run the prototype cannot reach most roles.
- **What a reader needs:** How each entity and user type is created (endpoint, or seed script plus what it seeds), and who is allowed to create it.

### C-09: Major. The API surface is missing
- **Affected Scope:** §9; §5
- **Description:** Only `POST /auth/register` and `GET /receivables/:id/drr` are named. The document does not say whether transitions are one generic endpoint with a target status or one endpoint per action, and does not give the endpoints for documents, financing, settlement or recovery. The paths are also inconsistent: §9 says "REST under /api/v1", but the paths given leave the prefix out, and Swagger is at `/docs`.
- **What a reader needs:** An endpoint list, even a short table, and the actual path prefix.

### C-10: Nit. Status codes for precondition and validation failures are not given
- **Affected Scope:** §5 lines 65, 71-76; §9 line 108
- **Description:** Only 409 (invalid transition, duplicate, concurrency) and 403 (wrong role) are stated. The code is not given for these failures:
  - submitting with no document
  - advance greater than amount
  - a currency mismatch
  - OVERDUE before the due date
  - `amountPaid` not equal to the invoice amount
  - adding a document after UNDER_VERIFICATION

  It is also unclear whether a 409 or a 401 writes a security event, or only a 403.
- **What a reader needs:** The status code for each precondition failure, and which failures are recorded as security events.

### C-11: Nit. Financing payload fields are underspecified
- **Affected Scope:** §5 line 60; §4 line 40
- **Description:** "Fee rate" has no unit: percent or fraction, flat or annualised. "Assignment" in "holds assignment to a partner" has a specific legal meaning in factoring that is not explained; I cannot tell whether it means more than "which partner financed it".
- **What a reader needs:** The financing fields with their units, and a one-line definition of "assignment" in this design.

### C-12: Nit. Project context is assumed
- **Affected Scope:** Line 3; §1
- **Description:** BoldFi, the assessment, and what Tasks 1 to 5 contain are never explained or linked. Originator, debtor and financing partner are defined only by what they can see (§3), not by who they are in the business.
- **What a reader needs:** One or two sentences on what BoldFi does and the business role of each actor, plus a link to the assessment brief.

### C-13: Nit. Suspended originators and admin overrides are unclear
- **Affected Scope:** §3 lines 31-33; §5 line 58
- **Description:** It is unclear whether ADMIN can submit on behalf of a PENDING_REVIEW or SUSPENDED originator, given that "owner ORIGINATOR, ADMIN" are both allowed. It is also not stated what happens to a suspended originator's receivables that are already in flight.
- **What a reader needs:** A statement of whether originator status gates ADMIN actions and in-flight receivables.

### C-14: Nit. Small vague phrases
- **Affected Scope:** Line 16; line 102; line 109
- **Description:** The 15-minute JWT lifetime appears only in §11, not in §9. The throttling limits are never given. "Identification" as a DRR section has undefined contents.
- **What a reader needs:** Concrete values, or a pointer to where they are configured.

---

## Summary
There are no Blockers: the reviewer could paraphrase the whole document. There are 9 Major and 5 Nit findings.

## Cross-stage notes (added by the orchestrator, not by the reviewer)
- **Confirmed again by a reader who saw only the doc:**
  - C-01 repeats IC-02 ("tamper-evident" has no mechanism).
  - C-05 repeats ZO-02 and IC-03 (the soft-duplicate reason rule adds nothing).
  - C-07 repeats ZO-04 and IC-01 (partner rights after financing).
  - C-08 and C-09 repeat ZO-03 (account provisioning and API surface).
- **C-02 and C-12** come partly from this stage's isolation rule: Scenarios A–D and the BoldFi context are defined in `docs/assessment-brief.md`, which this reviewer was not given. The fix is still cheap: link the brief from the doc and add one line per scenario.

## Failed reviewers
None.
