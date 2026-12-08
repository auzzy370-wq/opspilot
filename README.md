# OpsPilot — AI-assisted customer support & operations platform

[![CI](https://github.com/auzzy370-wq/opspilot/actions/workflows/ci.yml/badge.svg)](https://github.com/auzzy370-wq/opspilot/actions/workflows/ci.yml)

OpsPilot is a multi-tenant support desk for support and operations teams.
Customer messages arrive through the app or an email/webhook endpoint, a
background worker triages each ticket (category, priority, suggested reply),
SLA clocks are tracked automatically, and managers get an operations KPI
dashboard.

**Live demo (static, read-only):** https://auzzy370-wq.github.io/opspilot/

## Screenshots

![Operations dashboard](docs/screenshots/dashboard.png)

| Ticket detail with AI triage and SLA | Ticket queue |
|---|---|
| ![Ticket detail](docs/screenshots/ticket-detail.png) | ![Tickets](docs/screenshots/tickets.png) |

| Settings: team, SLA policies, API keys | Sign in |
|---|---|
| ![Settings](docs/screenshots/settings.png) | ![Login](docs/screenshots/login.png) |

## Features

- **Multi-tenant organizations** with users who can belong to several workspaces and switch between them.
- **Authentication** with bcrypt-hashed passwords and opaque session tokens in `httpOnly` cookies (only the token hash is stored).
- **Role-based access control**: Owner, Admin, Agent, Viewer.
- **Ticket ingestion** via `POST /api/v1/inbound` with per-organization API keys and idempotency for retried webhook deliveries.
- **AI triage** with OpenAI when `OPENAI_API_KEY` is set, and a deterministic keyword rules engine otherwise or on failure. Output is validated before it's saved.
- **SLA tracking**: first-response and resolution clocks per priority, with On track / At risk / Breached / Met states refreshed by a scheduled job.
- **Postgres-backed job queue** using `FOR UPDATE SKIP LOCKED`, retries with exponential backoff, and stale-job recovery.
- **KPI dashboard** with charts: volume per day, open tickets by priority, category mix, SLA compliance, median response times, and a "needs attention" list.
- **Seed data** for two demo organizations.

## Stack

| Layer | Technology |
|---|---|
| App & API | Next.js 15 (App Router, route handlers), React 19, TypeScript |
| Database | PostgreSQL, Prisma ORM, SQL migrations |
| Validation | Zod |
| Background jobs | Custom Postgres job queue + Node worker process |
| AI | OpenAI Chat Completions (optional) + rules-engine fallback |
| Charts | Recharts |
| Styling | Tailwind CSS 4 |
| Testing | Vitest (+ coverage), real Postgres for integration tests |
| Infra | Docker, docker-compose, GitHub Actions |

## Run locally with Docker

```bash
docker compose up --build
```

This starts Postgres, applies migrations, seeds demo data, and runs the web app
and the background worker. Open http://localhost:3000.

## Run locally without Docker

Requires Node 22+ and PostgreSQL 14+.

```bash
npm ci
cp .env.example .env          # set DATABASE_URL
npx prisma migrate deploy
npm run db:seed
npm run dev                   # web app on http://localhost:3000
npm run worker                # in a second terminal: triage + SLA scan jobs
```

### Demo accounts

Password for all: `demo-password`

| Role | Email |
|---|---|
| Owner (member of both demo orgs) | `owner@demo.opspilot` |
| Admin | `admin@demo.opspilot` |
| Agent | `agent@demo.opspilot` |
| Viewer (read-only) | `viewer@demo.opspilot` |

## Try ticket ingestion

Create an API key in **Settings → Inbound API keys**, then:

```bash
curl -X POST http://localhost:3000/api/v1/inbound \
  -H "Authorization: Bearer $OPSPILOT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "externalId": "email-0001",
    "channel": "email",
    "fromEmail": "customer@example.com",
    "fromName": "Chris Customer",
    "subject": "URGENT: production outage",
    "body": "Our production API is down and returning 500 errors."
  }'
```

Sending the same `externalId` again returns `"action": "duplicate"`. Add
`"ticketNumber": 1061` to append the message to an existing ticket.

## API overview

| Method | Path | Purpose | Minimum role |
|---|---|---|---|
| POST | `/api/auth/register` | Create user + organization | public |
| POST | `/api/auth/login` / `logout` | Session cookie | public |
| GET | `/api/auth/me` | Current user, org, role, permissions | signed in |
| POST | `/api/auth/switch-org` | Change active organization | member |
| GET / POST | `/api/tickets` | List (filters, search, pagination) / create | Viewer / Agent |
| GET / PATCH | `/api/tickets/:id` | Detail / update status, priority, category, assignee | Viewer / Agent |
| POST | `/api/tickets/:id/messages` | Agent reply or internal note | Agent |
| POST | `/api/tickets/:id/triage` | Queue a fresh triage | Agent |
| POST | `/api/v1/inbound` | Email/webhook ingestion | API key |
| GET | `/api/dashboard?days=14` | KPI summary and chart data | Viewer |
| GET / POST | `/api/members` | Team members | signed in / Admin |
| GET / POST | `/api/api-keys`, DELETE `/api/api-keys/:id` | Inbound API keys | Admin |
| GET / PUT | `/api/sla-policies` | SLA targets per priority | signed in / Admin |
| GET | `/api/health` | Liveness + DB check | public |

## Tests

```bash
npm test               # unit + integration
npm run test:coverage
```

Integration tests need a Postgres database in `DATABASE_URL` (or `TEST_DATABASE_URL`).
They reset the data, so use a test database.

## Static demo

The `demo/` folder is a read-only static version of the dashboard, ticket list
and ticket detail built from a snapshot of the seeded database
(`demo/export-data.ts`), plus an interactive "Try AI triage" page that runs the
same keyword rules engine in the browser. It is published to GitHub Pages by
`.github/workflows/pages.yml`.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — diagrams, data model, design decisions and trade-offs.
- [LEARN.md](LEARN.md) — plain-English walkthrough for explaining the project in interviews.

## Known limitations

- No outbound email: replies are stored on the ticket but not sent.
- SLA clocks run on calendar time, not business hours.
- The static GitHub Pages demo is a read-only snapshot; it can't sign in or save changes.
