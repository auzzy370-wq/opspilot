# OpsPilot architecture

OpsPilot is a multi-tenant support desk: customer messages come in (manually or
through an email/webhook endpoint), a background worker triages them with AI
(or a rules engine), SLA clocks are tracked continuously, and managers see
operations KPIs on a dashboard.

## System diagram

```mermaid
flowchart LR
  subgraph Clients
    Browser["Browser (agents, managers)"]
    Provider["Email / webhook provider"]
  end

  subgraph Web["Next.js app (web container)"]
    UI["React pages: dashboard, tickets, settings"]
    API["REST API routes (/api/*)"]
    Inbound["POST /api/v1/inbound (API key)"]
  end

  subgraph Worker["Worker process (worker container)"]
    Poll["Job poller: FOR UPDATE SKIP LOCKED"]
    Triage["Triage handler"]
    SLA["SLA scan handler (every 60s)"]
  end

  subgraph DB["PostgreSQL"]
    Tables[("Organizations · Users · Memberships · Sessions<br/>Tickets · Messages · SLA policies<br/>API keys · Inbound events · Jobs · Audit log")]
  end

  LLM["OpenAI API (optional)"]

  Browser --> UI --> API
  Provider --> Inbound
  API --> Tables
  Inbound --> Tables
  Poll --> Tables
  Triage --> LLM
  Triage --> Tables
  SLA --> Tables
```

## Ticket lifecycle

```mermaid
sequenceDiagram
  participant P as Email/webhook provider
  participant I as /api/v1/inbound
  participant DB as Postgres
  participant W as Worker
  participant L as LLM / rules
  participant A as Agent (browser)

  P->>I: POST message + Bearer API key
  I->>DB: check idempotency (org, externalId)
  I->>DB: BEGIN: create ticket (#number, SLA due dates) + enqueue triage job; COMMIT
  I-->>P: 201 { ticketNumber }
  W->>DB: claim job (SKIP LOCKED)
  W->>L: categorize, prioritize, draft reply
  L-->>W: result (validated JSON)
  W->>DB: save category, priority, summary, suggested reply
  loop every 60s
    W->>DB: SLA scan: recompute ON_TRACK / AT_RISK / BREACHED
  end
  A->>DB: reply to customer (first reply stops the response clock)
```

## Data model

```mermaid
erDiagram
  Organization ||--o{ Membership : has
  User ||--o{ Membership : has
  User ||--o{ Session : has
  Organization ||--o{ Ticket : owns
  Organization ||--o{ SlaPolicy : defines
  Organization ||--o{ ApiKey : issues
  Organization ||--o{ InboundEvent : receives
  Ticket ||--o{ TicketMessage : contains
  User ||--o{ Ticket : "assigned"

  Membership { string role "OWNER | ADMIN | AGENT | VIEWER" }
  Ticket {
    int number "per-organization sequence"
    string status
    string priority
    string category
    datetime firstResponseDueAt
    datetime resolutionDueAt
    string firstResponseSla
    string resolutionSla
  }
  Job { string type "triage_ticket | sla_scan"; string status; int attempts }
```

## Design decisions

### Multi-tenancy: shared database, `organizationId` on every row
Every business table carries `organizationId`, and every service function takes
it as its first argument, so queries are always scoped to the caller's active
organization. A user can belong to several organizations (`Membership`) and
switch between them; the active organization is stored on the session.
Integration tests check that one tenant cannot read or update another's tickets.

*Alternative considered:* schema-per-tenant. Stronger isolation, but far more
migration overhead than a portfolio-scale app needs.

### Authentication: opaque session tokens in an httpOnly cookie
On login the server creates a random 256-bit token, stores only its SHA-256
hash, and sets the raw token in an `httpOnly`, `SameSite=Lax` cookie. Stolen
database rows can't be replayed as cookies, and sessions can be revoked
server-side. Passwords are hashed with bcrypt (cost 12). Login returns the same
error for unknown emails and wrong passwords to avoid account enumeration.

### Role-based access control
Permissions are explicit strings (`ticket:reply`, `sla:manage`, …) mapped to
roles in `src/lib/rbac.ts`. API routes call `assertCan(role, permission)`; the UI
uses `can()` to hide controls. One source of truth for both.

| Permission | Viewer | Agent | Admin | Owner |
|---|:-:|:-:|:-:|:-:|
| Read tickets & dashboard | ✓ | ✓ | ✓ | ✓ |
| Create/update tickets, reply, notes | | ✓ | ✓ | ✓ |
| Manage SLA policies, API keys, members | | | ✓ | ✓ |
| Manage organization | | | | ✓ |

### Ticket ingestion and idempotency
`POST /api/v1/inbound` accepts a normalized payload that an email provider's
inbound-parse webhook can be mapped to. Providers retry deliveries, so each
event carries an `externalId`; `(organizationId, externalId)` is unique, and a
repeat delivery returns the original ticket instead of creating a duplicate.
If `ticketNumber` is supplied, the message is appended to that ticket (a
customer replying to a thread).

API keys are random (`opk_…`), shown once, and stored hashed.

### Background jobs in Postgres
Instead of adding Redis + BullMQ, jobs live in a `Job` table. Workers claim work
with `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)`, so many workers
can run in parallel without processing a job twice. Enqueueing happens in the
same transaction as ticket creation, so a ticket never exists without its
triage job. Failures retry with exponential backoff up to `maxAttempts`. Jobs
stuck in `RUNNING` (crashed worker) are reclaimed after 5 minutes.

Creating a ticket also takes a per-organization advisory lock
(`pg_advisory_xact_lock`) so concurrent inserts get distinct ticket numbers.

**Time zones:** Prisma stores `DateTime` as `timestamp without time zone` in
UTC, while `NOW()` returns the server's local time. The claim query compares
against `NOW() AT TIME ZONE 'UTC'`; without this, jobs were delayed by the
server's UTC offset. (Found during local testing.)

### AI triage with a deterministic fallback
`TriageService` uses OpenAI when `OPENAI_API_KEY` is set. The model's JSON is
validated with Zod (category and priority must be known enum values). Any
failure — timeout, HTTP error, invalid JSON — falls back to a keyword rules
engine, so ingestion never depends on an external API. The prompt tells the
model to treat ticket text as untrusted data (prompt-injection mitigation).
The ticket shows which provider produced the triage and its confidence.

AI output is a suggestion: agents can edit the reply or override category and
priority. Triage doesn't override a priority after the first run.

### SLA tracking
Each ticket has two clocks: **first response** and **resolution**. Due dates are
computed from creation time using the organization's policy for that priority
(defaults: urgent 15 min / 4 h, high 1 h / 8 h, medium 4 h / 24 h, low 8 h / 72 h).

| State | Meaning |
|---|---|
| ON_TRACK | Running, less than 75% of the window used |
| AT_RISK | Running, 75% or more of the window used |
| BREACHED | Finished late, or still running past the due time |
| MET | Finished at or before the due time |

SLA states are stored on the ticket so lists and dashboards can filter without
recomputing. They are refreshed (a) whenever a ticket changes (reply, status,
priority) and (b) by the periodic SLA scan job, because time passes even when
nobody touches a ticket. A `PENDING` ticket (waiting on the customer) is not
flagged *at risk*, but a hard breach still counts.

### KPIs
Computed on read from ticket timestamps for the selected organization and date
range: open/created/resolved counts, SLA compliance (share of finished SLA
clocks that were met), breached/at-risk open tickets, median first-response and
resolution times, daily volume, and breakdowns by category and priority.

## Testing
- **Unit tests**: SLA clock evaluation, rules triage, LLM fallback, RBAC matrix, KPI math.
- **Integration tests**: run against real PostgreSQL — ticket numbering,
  tenant isolation, reply/resolve/reopen flows, inbound idempotency, API key
  revocation, worker claiming (including two concurrent workers), retries, SLA scan.
- CI runs lint, type-check, tests with coverage, seed, production build, and a Docker build.

## Possible next steps
- Real email-provider adapters (Postmark/SendGrid inbound parse) and outbound email sending.
- Postgres row-level security as a second layer of tenant isolation.
- Cursor-based pagination for very large ticket lists.
- Per-organization business hours for SLA clocks.
