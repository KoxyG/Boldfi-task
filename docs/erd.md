# Entity-relationship diagram

Written by hand from `prisma/schema.prisma`. Table names are the Postgres names. Audit and
security-event rows reference entities by type and id, with no foreign keys (design §4, §7).

```mermaid
erDiagram
  originator        ||--o{ receivable         : "issues"
  debtor            ||--o{ receivable         : "owes"
  receivable        ||--o{ document_reference : "has"
  receivable        ||--o{ verification       : "has"
  receivable        ||--o| financing          : "financed by"
  financing_partner ||--o{ financing          : "provides"
  receivable        ||--o| settlement         : "settled by"
  receivable        ||--o{ recovery_action    : "has"
  receivable        |o--o{ receivable         : "possible duplicate of"
  originator        ||--o{ app_user           : "employs"
  debtor            ||--o{ app_user           : "employs"
  financing_partner ||--o{ app_user           : "employs"

  originator { uuid id PK
    string company_name
    string registration_number "UK with country"
    char2 country
    string contact_name
    string contact_email
    string contact_phone }
  debtor { uuid id PK
    string company_name
    string registration_number "UK with country"
    char2 country }
  financing_partner { uuid id PK
    string company_name
    string registration_number "UK with country"
    char2 country }
  app_user { uuid id PK
    string email UK
    string password_hash
    enum role
    bool is_active
    uuid originator_id FK
    uuid debtor_id FK
    uuid financing_partner_id FK }
  receivable { uuid id PK
    uuid originator_id FK
    uuid debtor_id FK
    string invoice_number
    string invoice_number_normalized "UK with originator, debtor"
    decimal amount "> 0"
    char3 currency
    date issue_date
    date due_date ">= issue_date"
    enum status
    bool possible_duplicate
    uuid duplicate_of_id FK }
  document_reference { uuid id PK
    uuid receivable_id FK
    enum type
    string uri
    char64 sha256
    uuid uploaded_by_id FK }
  verification { uuid id PK
    uuid receivable_id FK
    enum outcome
    string findings
    string source
    uuid verified_by_id FK }
  financing { uuid id PK
    uuid receivable_id FK "UK"
    uuid financing_partner_id FK
    decimal advance_amount "> 0"
    decimal fee_rate "0..1"
    string reference }
  settlement { uuid id PK
    uuid receivable_id FK "UK"
    decimal amount_paid
    timestamptz paid_at
    string payer_reference }
  recovery_action { uuid id PK
    uuid receivable_id FK
    string action
    string notes }
  audit_log { uuid id PK
    string entity
    uuid entity_id
    enum action
    jsonb changes
    uuid actor_id
    enum actor_role
    string reason }
  security_event { uuid id PK
    enum type
    uuid user_id
    string email
    string method
    string path
    string ip
    jsonb details }
```
