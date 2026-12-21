# Stage 8: Intermediate Zoom Out Review (re-audit after the author's revision)

- **Target:** `docs/design/receivables-module-design.md`, lines 1-374.
  - FeatureRange: lines 1-315.
  - DetailedRange: lines 316-374 (`## 14. Implementation plan`).
- **Goldfish context:** `docs/assessment-brief.md` and the earlier reports in `docs/reviews/egm/`.
- **Reviewer:** `egm-zoom-out` (standard: zoom-out-standard).
- **Previous Stage 8 report:** `intermediate_zoom_out_report_round1.md`. It reviewed the 127-line version.
- **Re-audit count:** 1 of 1. This was Stage 8's only allowed re-run.
- **Reuse search:** the repo has only `README.md` and the docs, so there is no code to reuse. The Task 1 and Task 6 documents do not exist yet.

## Verdict: Approve after a light revision. There are no Blockers.

The context check passes. The revision closes all three earlier 🔴 themes: Alternatives (T1), partner isolation (T2) and "tamper-evident" (T3). Each change was made with a line or a table, not a new mechanism, which is the right approach.

The author kept soft duplicates and the wider triggers. Both are now mostly coherent and justified. Three real problems remain:
- An admin-only data leak through the audit trail.
- A contradiction between the access table and the endpoint table.
- No plan for what to drop if time runs out. The spec now has about 19 endpoints, 8 tables, triggers, throttling, the DRR, Postman and a 9-step plan, and the Task 1 and Task 6 documents are still unwritten. The brief suggests 6-8 hours.

## 1. Previous minimum change set

| # | Item | Status | Evidence / comment |
|---|---|---|---|
| 1 | Partner ownership rule, explicit visible statuses per role, no DRR for DEBTOR | **Addressed** | L43-50, L121-124, L215-216, test C2 at L280. Leftover contradictions in Z-02 and Z-05. |
| 2 | Endpoint table, provisioning sentence, Originator id/country/contact, Debtor unique key | **Addressed** | L71-74, L97-99, L228-247. A small seed mismatch remains (Z-07). |
| 3 | Cut soft duplicates and originator status | **Originator status: addressed (cut). Soft duplicates: deliberately kept, mostly coherent.** | The kept version fixes the earlier problems. `acknowledgeDuplicate` gives approval a real check (closes C-05/T9). The flag is ADMIN-only and audit rows are filtered by role (L168-170). The lookup has an index (L81). The risk row is honest (L302). One leak path remains (Z-01). |
| 4 | Verification fields and verificationStatus computed on read | **Addressed** | L82-83, L138-149. The mapping is complete and matches the transition table. |
| 5 | Reword "tamper-evident", narrow the triggers, drop the reset paragraph | **Reword: addressed** (L200-201). **Triggers and reset: not done, by choice.** | The TRUNCATE trigger and the DELETE triggers on business tables stay (L188-190), and the reset strategy is now written down (L285-286). This holds together, but the reason for the business-table DELETE triggers is not stated (Z-06). |
| 6 | One-line fixes from F-09 | **Addressed** | 403 chosen (L52-54). 400/409 split (L114). P2002 path (L158-160). JWT vs body identity (L39-41). Money (L93-95). Fee unit (L84-85). Denial definition (L184-185). FOR UPDATE locking (L130-133). Security values (L249-254). |
| 7 | Scenarios A-D, brief link, three extra tests | **Addressed** | L7 and L274-283. It also adds A2 and C2, which is fine. |
| 8 | Alternatives table, problem statement, integration seams, Task 1 doc | **Mostly addressed** | Alternatives has 7 one-line rows (L288-297), which is fine. Problem statement at L10-16. §10 (L256-266) went past "name the seams" to add webhooks and an outbox, but it is marked "not built", so that is acceptable. **The Task 1 doc is still only "to be written"** (L6, L266); see Z-03. |
| 9 | §11 as a Risk / Handling table | **Addressed** | L299-314, three columns, includes every F-11 item. |
| 10 | Code-fence the state machine | **Addressed** | L102-112 |

## 2. Findings

| ID | Sev | Location | Problem | Recommendation |
|---|---|---|---|---|
| Z-01 | 🟡 | L168-172, L175-176, L213, L245 | **The kept soft-duplicate feature still leaks to the originator.** Only `DUPLICATE_*` rows are filtered for non-admins. Two other audit rows the originator can see carry the flag: (a) the create row's `changes` jsonb, which per L175 holds every field including `possibleDuplicate` and `duplicateOfId` (another originator's receivable id); (b) the APPROVED transition row, which records `acknowledgeDuplicate` (L171-172). The originator reads both through `/receivables/:id/audit` and the DRR. | Say that `possibleDuplicate` and `duplicateOfId` never go into `changes`; they live only in the `DUPLICATE_FLAGGED` row. Record the acknowledgement as its own `DUPLICATE_ACKNOWLEDGED` row, which the existing filter already hides. Extend test A2 to check that the originator's DRR and audit responses never contain the matched id. |
| Z-02 | 🟡 | L47-49 vs L213 vs L245 | **Audit history access contradicts itself.** The §3 table gives FINANCING_PARTNER "DRR / audit history: same set". §9 limits `GET /receivables/:id/audit` to ADMIN and the owning ORIGINATOR. Meanwhile the DRR already contains `auditHistory` for partners. So a partner can read the audit history through one endpoint and is refused through the other. | **YAGNI:** drop `GET /receivables/:id/audit`, because the DRR's `auditHistory` and the ADMIN-only `/audit-logs` already cover it. If you keep it, give it exactly the §3 roles. Either way, there is one read path with one access rule. |
| Z-03 | 🟡 | L6, L266, L316-374; brief L6 | **The scope has no fallback plan.** The spec plus the 9-step plan is a large build for 6-8 hours. The Task 1 architecture doc and the Task 6 delivery plan are graded deliverables, are not written, and are not in the plan. §10 points to Task 1 for context, so it depends on a document that does not exist yet. | Add a short "if time runs short" line to §14 that names the steps or features to drop first, for example: A2 soft duplicates, owner PATCH on originator and debtor, the Postman collection (Swagger covers the API docs), list pagination. Add Task 1 and Task 6 as explicit plan items with a time box. |
| Z-04 | 🟢 | L130-133 vs Step 5 (L346-350) and Step 6 (L353-355) | The spec says PATCH and document adds use the same `FOR UPDATE` transaction. The plan builds PATCH and documents in Step 5 but introduces the locked transaction in Step 6, so Step 5 code would need rework. | Move the "locked write" helper into Step 5, or say in Step 6 that it retrofits PATCH and documents. |
| Z-05 | 🟢 | L48 | DEBTOR has "financing fields omitted". The Receivable field list (L75-77) contains no financing fields, and DEBTOR has no DRR access. So either `GET /receivables/:id` embeds financing data, which means per-role field redaction (the thing the earlier report said to avoid), or the phrase does nothing. | Say that the receivable resource never embeds financing data, and delete "financing fields omitted". |
| Z-06 | 🟢 | L188-190, L285-286, L294 | The author chose to keep the wider triggers. That is fine, but the Alternatives row only compares triggers with role grants. It does not say why business tables get DELETE triggers when the API has no DELETE endpoint, or that this choice is what forces the one-time test reset. Goals (L24-25) also names the mechanism (UPDATE/DELETE/TRUNCATE) rather than the outcome. | Add one clause to L294, for example: "DELETE triggers on financial tables guard against non-API writes; cost: the test DB is reset once per run." In the Goal, say only "append-only, enforced by the database (§7)". |
| Z-07 | 🟢 | L98-99 vs L329-330 | Provisioning says "one user per role". The seed creates two originator users and two partner users, which tests C and C2 need. | Change L98-99 to point to the Step 2 seed list. |
| Z-08 | 🟢 | L260-262 vs L124 | The webhook seam runs →SETTLED "with the provider as the actor". The transition table allows only the financing partner of record or ADMIN, and `actorId` assumes a user. | Add half a sentence: the webhook acts as a system actor that the state machine would need to allow. This is design only and has no build cost. |
| Z-09 | 🟢 | L134-135 | PATCH re-runs the duplicate checks, but the doc doesn't say whether a PATCH that removes the match clears `possibleDuplicate` and `duplicateOfId`. | Add one line: re-evaluate the flag on PATCH (set or clear it), and audit it as `DUPLICATE_FLAGGED` or `DUPLICATE_CLEARED`. Or say the flag is sticky. |

**Altitude:** The document stays mostly at the architecture level. The regex, bcrypt cost, index list and separator set are concrete values a reviewer can test, not code weeds, so I leave them. §10's outbox and webhook idempotency are acceptable only because they are labelled "designed, not built". Don't let them move into the plan.

## 3. Earlier Blocker and Major findings still open

- **T10 / DES-1-10 (DRR audit leak):** partly open. See Z-01.
- **ZO-05 / F-06 (trigger width and test cost):** kept on purpose. The cost is handled (L285-286), but the reasoning is not written down (Z-06). Not a blocker.
- **STR-1-04 / F-07 (architecture section):** deferred to the unwritten Task 1 document (Z-03).
- **All other earlier 🔴 and 🟡 items are closed:** T1, T2, T3, T5, T7, T9, T11-T13, T16, T19-T24, C-02 to C-09, ZO-01 to ZO-04, ZO-06.

## 4. Remaining changes, in priority order

1. **Z-01:** keep the duplicate flag and the acknowledgement out of audit rows the originator can see, and extend test A2.
2. **Z-02:** drop `/receivables/:id/audit`, or give it the §3 roles.
3. **Z-03:** add a fallback list to §14, and plan and time-box the Task 1 and Task 6 documents.
4. **Z-04:** build the locked-write pattern in Step 5.
5. **Z-05 to Z-09:** one-line clarifications.

Stop revising after these. Any more additions would cost more than they add for this assessment.

## Orchestrator notes (not from the reviewer)
- The doc now has an implementation plan (lines 316-374), so Stage 9 (Implementation Readiness) can run.
- Z-04 is about the plan, not the feature spec. Stage 9 will look at it again.

## Failed reviewers
None.
