# Architecture: Digital Receivables Management Module

Task 1. It covers what the prototype in this repository implements and the target architecture it grows into. Details of the data model, lifecycle and API live in the [design doc](design/receivables-module-design.md) and the [ERD](erd.md).

| Brief requirement | Section |
|---|---|
| 1. Overall architecture | §1 |
| 2. Frontend, backend, database, supporting services | §2 |
| 3. How modules communicate | §4 |
| 4. Major entities and relationships | §5 |
| 5. Future integrations | §6 |
| 6. Scaling with volume | §7 |
| 7. Technologies and justification | §8 |
| Deliverable: key architectural decisions | §9 |

## 1. Overall architecture

A **modular monolith**: one NestJS API with clear internal modules and one PostgreSQL database that is the single source of truth. Asynchronous work (notifications, partner events, scheduled jobs) runs in a worker fed by a transactional outbox. A monolith fits a small team and a domain whose core rule, "a status change and its audit row commit together", needs one database transaction. Modules can be split out later along the boundaries in §3.

```mermaid
flowchart LR
  subgraph Clients
    WEB["Web portal (React / Next.js)<br/>originator · debtor · partner · admin"]
    EXT["Partner systems<br/>(API clients)"]
  end
  subgraph Edge
    LB["Load balancer / API gateway<br/>TLS · WAF · rate limits"]
  end
  subgraph App["Application tier (stateless, N instances)"]
    API["NestJS API /api/v1<br/>auth · parties · receivables · DRR · audit"]
    WRK["Worker<br/>outbox relay · overdue job · notifications"]
  end
  subgraph Data
    PG[("PostgreSQL<br/>primary")]
    RR[("Read replica")]
    REDIS[("Redis<br/>throttle · queues · cache")]
    S3[("Object storage<br/>invoice documents")]
  end
  subgraph Integrations
    KYB["KYB / verification providers"]
    BANK["Banks / payment feeds"]
    MAIL["Email / notifications"]
  end
  WEB --> LB
  EXT --> LB
  LB --> API
  API --> PG
  API -. reads .-> RR
  API --> REDIS
  API -- presigned URLs --> S3
  WEB -- direct upload --> S3
  PG -- outbox rows --> WRK
  WRK --> REDIS
  WRK --> MAIL
  WRK -- events / webhooks --> EXT
  KYB -- results --> API
  BANK -- signed webhooks --> API
```

**Built in the prototype:** the API, PostgreSQL (with integrity triggers), Swagger and Postman. **Target only:** the web portal, worker, Redis, object storage, read replica and integrations.

## 2. Components

| Layer | Component | Role | Prototype |
|---|---|---|---|
| Frontend | Web portal (React + Next.js, TypeScript) | One app with role-based views: originator (register invoices, upload documents), debtor (confirm and see invoices), partner (financing queue, settle), admin (verification, approval, audit) | Not built; Swagger and Postman stand in |
| Backend | NestJS API | REST/JSON, JWT auth, role guards, validation, state machine, DRR, audit | Built |
| Backend | Worker (same codebase, separate process) | Outbox relay, overdue detection, notifications, retries | Designed |
| Database | PostgreSQL 16 | System of record; CHECK constraints and triggers enforce integrity and append-only audit | Built |
| Supporting | Object storage (S3-compatible) | Invoice and supporting documents, uploaded by presigned URL, hashed server-side | Reference only (URI + SHA-256) |
| Supporting | Redis | Shared login throttle, job queues (BullMQ), short-lived cache | In-memory throttle |
| Supporting | Secrets manager | JWT key, DB credentials, provider keys | `.env` locally |
| Supporting | Observability | Structured logs, metrics, traces (OpenTelemetry), alerting on security events | Nest logger |

## 3. Module breakdown

| Module | Owns | Depends on |
|---|---|---|
| `auth` | Login, JWT issue and validation, role guard, login throttling | `users`, `audit` |
| `users` | User provisioning, linked to exactly one organisation (ADMIN excepted) | `prisma` |
| `parties` (`originators`, `debtors`) | Organisation records; contact-only self-service edits | `audit` |
| `receivables` | Create and edit, documents, verifications, **state machine** (`receivable-state-machine.ts`), transitions with preconditions, duplicate detection, visibility rules, **DRR** | `audit`, `parties` |
| `audit` | `audit_log` and `security_event` writes in the caller's transaction; admin read APIs | `prisma` |
| `idempotency` | `Idempotency-Key` header parsing, request fingerprint, claim-and-replay inside the write's transaction | `prisma` |
| `common` | Money and date types, validators, error filter (`{statusCode, error, message, details}`), pagination | — |
| `prisma` | DB client, `withLockedReceivable` row-lock helper | — |

Rules: modules call each other only through exported services. No module touches another module's tables directly, except through `audit`. The state machine is a pure table with no I/O, so it is unit-tested exhaustively.

## 4. How modules communicate

1. **Client → API:** HTTPS REST/JSON under `/api/v1`, Bearer JWT, OpenAPI contract at `/docs`.
2. **Inside the API:** synchronous in-process calls through Nest dependency injection. A write runs in **one database transaction**: claim the `Idempotency-Key` if one was sent (a retry returns the saved response here), lock the receivable row (`SELECT … FOR UPDATE`), check the rules, change the data, write the audit row, save the response for the key, commit. Either everything is recorded or nothing is.
3. **API → asynchronous consumers (target):** the same transaction inserts an `outbox` row. The worker relays it to a queue, then to notifications and partner webhooks, with retries and idempotency keys. No event is sent for a change that rolled back, and none is lost for one that committed.
4. **Integrations → API (target):** signed webhooks (bank or payment settlement, verification results). Each is checked for its signature, stored by provider event id so a replay is ignored, then applied through the same transition service as a `SYSTEM` actor.

```mermaid
sequenceDiagram
  participant P as Partner
  participant API as Transitions service
  participant DB as PostgreSQL
  participant W as Worker
  P->>API: POST /receivables/:id/transitions {FINANCED, financing}
  API->>DB: BEGIN, SELECT … FOR UPDATE
  API->>API: access → state machine → payload → preconditions
  API->>DB: UPDATE status, INSERT financing, INSERT audit_log (+ outbox)
  API->>DB: COMMIT
  API-->>P: 200 receivable
  W->>DB: poll outbox
  W-->>P: webhook "receivable.financed" (target)
```

## 5. Major entities and relationships

Full diagram: [erd.md](erd.md).

| Entity | Relationship |
|---|---|
| Originator, Debtor, FinancingPartner | Organisations; each has many `app_user` rows |
| Receivable | Belongs to one originator and one debtor; unique on (originator, debtor, normalised invoice number); may point to a possible duplicate |
| DocumentReference, Verification, RecoveryAction | Many per receivable, insert-only |
| Financing | At most one per receivable, linked to one partner, insert-only |
| Settlement | At most one per receivable, insert-only |
| AuditLog, SecurityEvent | Append-only; reference any entity by type and id |

The **DRR** is not a table. It is assembled from these rows in one consistent snapshot (`REPEATABLE READ`), so it can never disagree with the records it summarises.

## 6. Future integrations

- **Versioned contract:** the `/api/v1` prefix and an OpenAPI spec generated from code. Breaking changes go to `/v2`, and the two run side by side during migration.
- **Ports and adapters:** verification providers, e-invoicing registries and banks sit behind interfaces (`VerificationProvider`, `PaymentFeed`). A new provider is a new adapter. The state machine and the DRR do not change.
- **Inbound:** signed, idempotent webhooks, as in §4.
- **Outbound:** domain events (`receivable.submitted`, `.approved`, `.financed`, `.settled`) through the outbox, to partner webhooks or a message bus.
- **Machine clients:** OAuth2 client-credentials for partner systems, scoped to the same roles and visibility rules as users.
- **Already in place:** every write path goes through services that audit it, so integrations inherit the audit trail and access rules automatically.

## 7. Scaling as volumes grow

| Pressure | Step |
|---|---|
| API load | Stateless instances behind the load balancer, scaled horizontally. Move the throttle store to Redis so limits hold across instances. |
| DB connections | PgBouncer in transaction-pooling mode |
| Read-heavy traffic (lists, DRR, audit search) | Read replica for list, DRR and audit reads; keep writes and lock-dependent reads on the primary. Composite indexes already cover the list filters. |
| Write contention | Locks are per receivable (row-level), so unrelated receivables never block each other. Transactions stay short, with no external calls inside them. |
| Audit growth | Partition `audit_log` and `security_event` by month; archive cold partitions to object storage (WORM); paginate DRR audit history |
| Documents | Object storage with direct client upload, so file bytes never pass through the API |
| Background work | More worker processes; queue-based back-pressure |
| Team and domain growth | Split along module boundaries when a module needs independent scaling or release (integrations and notifications first). The outbox events become the contract between services. |

## 8. Technology choices

| Choice | Why | Trade-off accepted |
|---|---|---|
| TypeScript end to end | One language across frontend, backend and tests; types shared through the generated OpenAPI client | — |
| NestJS | Modules, guards, pipes and filters map directly onto auth, roles, validation and error format; first-class Swagger | More framework than Express |
| PostgreSQL | ACID transactions, row locks, CHECK constraints, triggers, `numeric` for money, partitioning | Vertical write scaling; mitigated by §7 |
| Prisma | Typed queries, readable schema, versioned SQL migrations (raw SQL for triggers and CHECKs) | Some features need raw SQL |
| JWT (short-lived) + bcrypt | Stateless across instances; standard password hashing | Revocation needs a token version (planned) |
| class-validator | Declarative server-side validation on every DTO | — |
| Jest + Supertest + Postman/newman | Unit, HTTP-level E2E against a real Postgres, and an executable API collection | — |
| React + Next.js (target) | Large hiring pool; SSR and route-level auth; one app for all roles | — |
| Redis + BullMQ (target) | Shared throttle and reliable queues with retries | One more service to run |
| Docker Compose locally; containers on a managed platform (e.g. ECS or Cloud Run) with managed Postgres | Same image from laptop to production | — |

## 9. Key architectural decisions

1. **Modular monolith, not microservices.** Financial consistency needs single-transaction writes; the team is five engineers.
2. **The database enforces integrity, not only the application.** Unique indexes stop duplicates; CHECK constraints guard amounts and dates; triggers make audit and financial records append-only and forbid deletes. A bug or a bypassing script still cannot corrupt history.
3. **One central state machine.** Every status change goes through one table of allowed moves, with a required reason. 409 means an invalid move; 403 means a role that may not make it.
4. **Audit in the same transaction** as the change it describes, with actor and reason (design §12 explains why not triggers).
5. **Pessimistic row locks** for every write to a receivable, so concurrent financing cannot double-finance (design §12).
6. **Visibility rules enforced server-side** in queries (`visibleTo`), with every 401 and 403 logged as a security event.
7. **Outbox for side effects (target):** reliable events without distributed transactions.

Alternatives considered: design doc §12. Risks and limitations: design doc §13 and the README.
