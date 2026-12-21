# Technical delivery plan: receivables module v2 (4 weeks)

Task 6. Team: 2 full-stack developers (**FS1**, **FS2**), 1 backend developer (**BE**), 1 frontend developer (**FE**), 1 QA engineer (**QA**), plus me as technical manager (**TM**). Goal: v2 ready for internal testing at the end of week 4 (day 20).

## Scope of v2

Starting point: this prototype, which already has the API, data model, state machine, DRR, audit and tests.

| # | Feature | Why |
|---|---|---|
| F1 | Web portal: originator, debtor, partner and admin views | Internal testers need a UI, not Postman |
| F2 | Document upload to object storage, server-side hashing | Replaces client-supplied URIs (design §13) |
| F3 | Four-eyes approval for APPROVED and FINANCED | One admin can currently run the whole flow |
| F4 | Outbox, worker and email notifications | Status changes reach the parties |
| F5 | Scheduled OVERDUE detection | OVERDUE is set by hand today |
| F6 | Platform hardening: token revocation, Redis throttle, non-owner DB role, staging environment and CI/CD | Production-shaped base |

**Out of v2:** bank and KYB integrations (adapters stubbed), multi-currency scale rules, mobile.

## A. Task allocation

**How the work is divided.** Into vertical feature slices (backend + UI + tests), so each one is demoable alone, plus one platform track. The full-stack developers each own a slice end to end; BE owns shared backend infrastructure; FE owns the portal foundation and shared components; QA owns test strategy and regression from day 1.

**Responsibility matrix (RACI).** R = responsible, A = accountable, C = consulted, I = informed.

| Deliverable | TM | FS1 | FS2 | BE | FE | QA |
|---|---|---|---|---|---|---|
| v2 API contract (OpenAPI changes) | A | C | C | R | C | C |
| CI/CD pipeline and staging environment | A | I | I | R | I | C |
| F6 hardening (token version, Redis throttle, DB role) | A | I | I | R | I | C |
| F4 outbox, worker, notifications | A | C | I | R | I | C |
| F5 overdue job | A | I | I | R | I | C |
| F2 document upload (API + upload UI) | A | R | I | C | C | C |
| F1 originator and debtor views | A | R | I | I | C | C |
| F3 four-eyes approval (API + admin UI) | A | I | R | C | C | C |
| F1 partner and admin views, DRR and audit viewer | A | I | R | I | C | C |
| F1 portal shell: auth, routing, design system, generated API client | A | C | C | I | R | I |
| Test plan, E2E UI tests, API regression in CI, UAT scripts | A | C | C | C | C | R |
| Architecture decisions, code review of money and auth paths, reporting | R/A | C | C | C | C | C |

**What is built first, and why.**

1. **API contract and CI/staging (days 1–3).** Everything else depends on them.
2. **Portal shell and generated API client.** UI slices plug into it.
3. **F3 four-eyes and F2 upload backends.** They change the data model, so they must land before the UI is built on top.
4. **F4 and F5 worker features.** They depend on the outbox table.
5. **UI slices.**
6. **Hardening and regression.**

**Managing dependencies.**

- **Contract first.** OpenAPI changes are agreed by day 3; FE generates a typed client and works against a mock server until the endpoint lands.
- **Feature flags** for F2–F5, so incomplete work merges to `main` daily without blocking anyone.
- **One migration owner (BE)** reviews every schema change to avoid conflicting migrations.
- A **dependency board** column; any blocked item older than 24 hours is escalated (see C).

## B. Four-week roadmap

| Week | Focus | Work | Milestone (end of week) | Testing and review |
|---|---|---|---|---|
| 1 | Foundations | Contract agreed (day 3); CI (lint, typecheck, unit, E2E, newman) and auto-deploy to staging; portal shell with login against staging; designs for F2, F3, F4 reviewed; migrations for F2 and F3 | **M1:** `main` deploys to staging automatically; a user logs in on the portal; v2 contract signed off | QA writes the test plan and acceptance criteria per feature; design reviews for F2, F3, F4 |
| 2 | Core backend | F2 upload API; F3 four-eyes API; F4 outbox and worker; F5 overdue job; F6 token version and Redis throttle; originator create/list screens | **M2:** all v2 backend features on staging behind flags, each with E2E tests | QA's API regression (Postman/newman) runs in CI; every PR has one review, and money or auth PRs have two (TM + one peer) |
| 3 | Portal | Originator (register, upload, submit), admin (verify, approve with second approver), partner (finance, settle), debtor views; DRR and audit viewer; notifications wired | **M3:** the full DRAFT → SETTLED flow works through the UI on staging. **Feature freeze** on day 15 | QA runs exploratory and UI E2E tests (Playwright); bug triage every day |
| 4 | Hardening and release | Bug fixing; load test (k6) on list, DRR and transitions; security checklist (OWASP ASVS L1, dependency audit, secrets scan); non-owner DB role; UAT scripts; runbook and release notes | **M4 (day 20):** release candidate tagged and deployed to the internal-test environment; UAT scripts handed to testers | Full regression; no open P1/P2 bugs; go/no-go meeting on day 19 |

**Critical deliverables:** the v2 API contract (day 3), staging CI/CD (week 1), F3 four-eyes and F2 upload (week 2), the end-to-end UI flow (week 3), and the release candidate with UAT scripts (day 20).

**Critical path:** contract → F3/F2 backend → admin and originator UI → regression → release. FS1 and FS2 sit on it, so BE takes any shared backend work off them.

## C. Team management

**Monitoring performance.** I judge outcomes and team health, not activity:

- delivery against sprint commitments and milestones
- PR cycle time and review turnaround
- defects found by QA per feature, and any that escape to UAT
- quality of design notes and code reviews

Sources are the board, CI and GitHub, reviewed weekly, plus a weekly 1:1 with each engineer covering blockers, growth and workload. Metrics start conversations; they are never used as rankings.

**Missed deadlines.**

1. Make them visible early: every task has an estimate and a daily status. Anything slipping by more than a day is raised at stand-up, not on the due date.
2. Find the cause (an unclear spec, an underestimate, a blocker, or overload) and fix that, not the symptom.
3. Re-plan with explicit options: cut scope (move a should-have), add help (pair or reassign), or move the date. Never quietly cut testing.
4. If a milestone moves, management hears it the same day with the impact and options (see E).
5. If an individual keeps missing deadlines: a private conversation, smaller tasks with earlier check-ins, and support. Performance processes only if that does not work.

**Technical disagreements.**

1. Write the options down in a short ADR: context, options, trade-offs.
2. Timebox the discussion. Use evidence where it is cheap, such as a half-day spike or a benchmark.
3. The owner of the area decides; if the team is still split, I decide and record why.
4. Once decided, everyone commits ("disagree and commit"). The ADR is revisited only if new facts appear.
5. Non-negotiables are not debated per PR: data integrity, audit and security rules.

**Blockers.**

- 15-minute daily stand-up focused on blockers.
- A "Blocked" column on the board with an owner and a date.
- Rule: anything blocked for more than 4 hours is raised in chat; more than 24 hours escalates to me.
- I clear external blockers myself (access, decisions, other teams) and pair or reassign for technical ones.
- The weekly retro looks for recurring blockers and fixes the process.

## D. Technical risk register

| # | Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|
| R1 | Scope creep pushes the release past day 20 | High | High | Scope fixed at kickoff; change requests go through TM with a trade-off; feature freeze on day 15; flags let unfinished features ship dark | TM |
| R2 | A regression in money or state rules (double financing, wrong status) | Medium | High | DB constraints and triggers stay authoritative; the state-machine unit table and E2E scenarios A–D run on every PR; two reviewers on money paths; the concurrency test stays in CI | BE |
| R3 | Document upload opens security holes (malware, oversized or forged files) | Medium | High | Presigned URLs with size and type limits; server-side hashing; virus scan before a document counts; private bucket | FS1 |
| R4 | The portal is late because the backend contract keeps moving | Medium | Medium | Contract frozen on day 3; generated client; mock server; changes after the freeze need TM approval | FE |
| R5 | Key-person dependency (only BE knows the DB and worker) | Medium | High | Pairing on migrations and the worker; ADRs and runbooks; every PR reviewed by someone outside its author's track | TM |
| R6 | Staging or CI is unstable, so testing slips | Medium | Medium | Built in week 1 before features; infrastructure as code; seeded data reset by script; flaky tests quarantined within 24 hours | BE |
| R7 | Performance degrades as data grows (DRR, audit, lists) | Low | Medium | k6 test in week 4 on a volume-seeded DB; indexes reviewed; DRR audit history paginated; replica plan ready ([architecture §7](architecture.md#7-scaling-as-volumes-grow)) | BE |
| R8 | Four-eyes rule blocks testing when only one admin is available | Medium | Low | Test data with two admin accounts; documented in the UAT scripts | QA |

The register is reviewed weekly. New risks are added by anyone; TM owns the list.

## E. Reporting and communication

| What | Audience | When | Form |
|---|---|---|---|
| Stand-up | Team | Daily, 15 min | Progress, plan, blockers |
| Status report | Management | Weekly (Friday) | One page: RAG status per milestone, done and next, top risks with trend, decisions needed, resource needs |
| Demo | Management and stakeholders | End of each week | Working software on staging |
| Risk and decision log | Team and management | Continuous; reviewed weekly | Shared register and ADRs |
| Go/no-go | Management | Day 19 | Test results, open bugs by severity, known limitations, recommendation |
| Retrospective | Team | Weekly | Actions with owners |

**Delays.** Reported as soon as they are known, never held for the weekly report. Each delay comes with its cause, its impact on the milestone and the release date, and two or three options with a recommendation (cut scope, add resource, move the date). The decision is recorded in the status report.

**Resource needs.** Raised with the reason and the cost of not getting them, for example "a second QA for week 4 regression, or UAT starts two days late".

**RAG definitions.**

- **Green:** on track.
- **Amber:** at risk, recoverable within the week by the team.
- **Red:** the milestone will be missed without a management decision.
