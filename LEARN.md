# LEARN — how OpsPilot works, in plain English

Use this to explain the project in an interview.

## The one-sentence pitch
"OpsPilot is a support desk for teams: it takes in customer tickets, uses AI to
sort and prioritize them and draft a reply, keeps track of response-time
deadlines (SLAs), and shows managers a dashboard of how the team is doing."

## The main pieces

1. **Web app (Next.js + React).** The screens: dashboard, ticket list, ticket
   detail, settings. Next.js also hosts the **API** (the `/api/...` routes), so
   one codebase serves both the pages and the backend.
2. **Database (PostgreSQL + Prisma).** Stores organizations, users, tickets,
   messages, SLA rules, API keys and background jobs. Prisma is the tool that
   lets TypeScript code read and write the database safely, and it manages
   migrations (versioned changes to the database structure).
3. **Worker (background process).** A separate program that picks up jobs from
   a queue in the database: "triage this ticket" and "re-check SLA deadlines".

## What happens when a customer emails support

1. The email provider calls `POST /api/v1/inbound` with an API key.
2. The app checks whether it has seen this message before (same `externalId`).
   If yes, it doesn't create a duplicate.
3. Otherwise it creates a ticket, gives it the next ticket number for that
   company, calculates the SLA due dates, and adds a **triage job** to the queue.
   All of this happens in one database transaction, so it's all-or-nothing.
4. The worker picks up the job and asks the AI to categorize it, set a priority,
   summarize it and draft a reply. If there's no AI key, or the AI fails, it uses
   a keyword-based rules engine instead.
5. An agent opens the ticket, clicks "Use AI suggestion", edits it, and replies.
   The first reply stops the "first response" SLA clock.

## Ideas worth explaining

### Multi-tenant
Many companies (tenants) use the same app and database, but each only sees its
own data. Every important table has an `organizationId`, and every query filters
by the signed-in user's active organization. There's a test proving one company
can't open another company's ticket.

### Roles (RBAC)
- **Viewer**: can look, can't change anything.
- **Agent**: works tickets — replies, changes status, assigns.
- **Admin**: also manages team members, SLA targets and API keys.
- **Owner**: everything.

### SLA clocks
Each ticket has two deadlines: first response and resolution. The deadline
depends on priority (urgent = 15 minutes to respond, 4 hours to resolve).
States: On track → At risk (75% of the time used) → Breached, or Met if done in
time. A scheduled job re-checks open tickets every minute because deadlines can
pass even if nobody touches the ticket.

### Job queue without Redis
Jobs are rows in a `Job` table. Workers grab the next job with
`FOR UPDATE SKIP LOCKED`, a Postgres feature that lets several workers grab
different jobs at the same time without collisions. If a job fails it retries
later, waiting longer each time (exponential backoff).

### Security basics
- Passwords are hashed with bcrypt — never stored in plain text.
- The login cookie holds a random token; the database stores only a hash of it.
- API keys are shown once and stored hashed.
- The AI prompt tells the model to ignore instructions inside customer messages.

### A real bug I found and fixed
Jobs weren't being picked up right away. Prisma stores timestamps in UTC, but
the SQL `NOW()` function used the database server's local time zone (Eastern),
so jobs looked like they were scheduled 5 hours in the future. The fix was to
compare against `NOW() AT TIME ZONE 'UTC'`.

## Likely interview questions

**Why Postgres for the queue instead of Redis/BullMQ?**
One less service to run, and I can add a job in the same transaction as the
ticket that caused it. For very high throughput a dedicated queue could be
better.

**What if the AI returns nonsense?**
The response is checked with a schema (Zod). If the category or priority isn't
one of the allowed values, or the call fails, the rules engine is used instead.

**How do you stop duplicate tickets from retried webhooks?**
Each inbound event has an external ID, and the pair (organization, external ID)
must be unique. A repeat delivery returns the existing ticket.

**How would you scale it?**
Run more web instances and more workers (the queue is safe for concurrent
workers), add indexes for common filters, and consider Postgres row-level
security for extra tenant isolation.

## Demo script (2 minutes)
1. Sign in as Owner → dashboard: point out SLA compliance and "needs attention".
2. Open Tickets → filter by "SLA breached".
3. Open a ticket → show the AI triage box and click "Use AI suggestion".
4. Settings → show roles, SLA policies, API keys.
5. Mention the worker, tests and CI in GitHub Actions.
