/**
 * Seed a realistic demo workspace.
 *
 * Two organizations show tenant isolation. Tickets are spread over the last
 * 14 days with varied priorities, statuses and response times so the KPI
 * dashboard and SLA badges have something meaningful to show.
 *
 * Demo logins (password: demo-password):
 *   owner@demo.opspilot   OWNER   (member of both orgs)
 *   admin@demo.opspilot   ADMIN
 *   agent@demo.opspilot   AGENT
 *   viewer@demo.opspilot  VIEWER
 */
import { PrismaClient, type Priority, type TicketCategory, type TicketSource, type TicketStatus } from "@prisma/client";
import { hashPassword, generateToken, hashToken } from "../src/lib/auth/password";
import { computeDueDates, DEFAULT_SLA_TARGETS, evaluateTicketSla } from "../src/lib/sla/sla";
import { RulesTriageProvider } from "../src/lib/triage/rules";

const prisma = new PrismaClient();
const DEMO_PASSWORD = "demo-password";

// Small deterministic PRNG so screenshots and tests are reproducible.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(42);
const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];

const SAMPLES: { subject: string; body: string; category: TicketCategory }[] = [
  { subject: "Charged twice for my subscription", body: "Hi, I was charged twice this month for the Pro plan. Can you refund the duplicate payment?", category: "BILLING" },
  { subject: "Invoice shows wrong company name", body: "Our latest invoice lists our old company name. Could you reissue it?", category: "BILLING" },
  { subject: "Production API is down", body: "URGENT: our production integration is returning 500 errors on every request since 9am. We are fully blocked.", category: "TECHNICAL" },
  { subject: "Dashboard loads very slowly", body: "The analytics dashboard takes over a minute to load since yesterday.", category: "TECHNICAL" },
  { subject: "Webhook deliveries failing", body: "We stopped receiving webhook events this morning. Our endpoint logs show nothing arrived.", category: "TECHNICAL" },
  { subject: "Can't log in after password reset", body: "I reset my password but I'm still locked out. The reset email link says expired.", category: "ACCOUNT" },
  { subject: "Enable SSO for our team", body: "How do I set up SSO for our organization? We use Okta.", category: "ACCOUNT" },
  { subject: "Feature request: CSV export", body: "It would be great if we could export the ticket list as CSV for our weekly ops review.", category: "FEATURE_REQUEST" },
  { subject: "Suggestion for mobile app", body: "Please add push notifications to the mobile app when a ticket is assigned to me.", category: "FEATURE_REQUEST" },
  { subject: "Question about data retention", body: "How long do you keep deleted tickets? We need this for our compliance review.", category: "OTHER" },
  { subject: "Onboarding call scheduling", body: "We'd like to schedule an onboarding session for our new support team next week.", category: "OTHER" },
  { subject: "Refund for unused seats", body: "We downgraded from 20 to 10 seats but were billed for 20. Please refund the difference.", category: "BILLING" },
];

const CUSTOMERS = [
  ["Maya Chen", "maya.chen@example.com"],
  ["Jordan Patel", "jordan.patel@example.com"],
  ["Sam Rivera", "sam.rivera@example.com"],
  ["Lena Fischer", "lena.fischer@example.com"],
  ["Tom Okafor", "tom.okafor@example.com"],
  ["Priya Nair", "priya.nair@example.com"],
];

async function reset() {
  // Order matters because of foreign keys; cascades handle most of it.
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();
  await prisma.job.deleteMany();
}

async function createOrg(name: string, slug: string) {
  return prisma.organization.create({
    data: {
      name,
      slug,
      slaPolicies: {
        create: Object.entries(DEFAULT_SLA_TARGETS).map(([priority, t]) => ({ priority: priority as Priority, ...t })),
      },
    },
  });
}

function startOfUtcDay(d: Date) {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

// Days-ago weights: steady volume with a mild weekend dip. Index 0 = today.
const DAY_WEIGHTS = [0.8, 1.1, 1.2, 1.2, 1.0, 0.6, 0.5, 1.1, 1.2, 1.2, 1.1, 1.0, 0.6, 0.5];

// Allocate `count` tickets across the 14 days proportionally to the weights
// (largest-remainder method), then shuffle so statuses don't cluster by day.
function shuffledDays(count: number) {
  const total = DAY_WEIGHTS.reduce((a, b) => a + b, 0);
  const exact = DAY_WEIGHTS.map((w) => (w / total) * count);
  const alloc = exact.map(Math.floor);
  let left = count - alloc.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k++, left--) alloc[order[k % order.length][1]]++;
  const days = alloc.flatMap((n, i) => Array<number>(n).fill(i));
  for (let i = days.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [days[i], days[j]] = [days[j], days[i]];
  }
  return days;
}

// Completion time as a fraction of the SLA window: ~90% on time (some of them
// comfortably early), ~10% late.
function pickRatio() {
  const r = rand();
  if (r < 0.9) return 0.08 + rand() * 0.82;
  return 1.05 + rand() * 0.6;
}

// Templates the triage engine rates LOW or MEDIUM.
const CALM_SAMPLES = SAMPLES.filter((s) =>
  ["Invoice shows wrong company name", "Dashboard loads very slowly", "Enable SSO for our team", "Feature request: CSV export", "Suggestion for mobile app", "Question about data retention", "Onboarding call scheduling", "Refund for unused seats"].includes(s.subject),
);

async function seedTickets(organizationId: string, agents: string[], count: number, now: Date, maxOpenBreaches = 2) {
  const days = shuffledDays(count);
  let openBreaches = 0;
  const triage = new RulesTriageProvider();
  for (let i = 0; i < count; i++) {
    // Recent days draw from the calmer templates (questions, feature requests,
    // billing corrections) so the open backlog is mostly low/medium priority
    // and isn't full of urgent outages that would already be past SLA.
    const pool = days[i] <= 3 ? CALM_SAMPLES : SAMPLES;
    const sample = pool[i % pool.length];
    const [customerName, customerEmail] = pick(CUSTOMERS);
    const tri = await triage.triage({ subject: sample.subject, body: sample.body });
    const priority: Priority = tri.priority;
    const resWindowH = DEFAULT_SLA_TARGETS[priority].resolutionMinutes / 60;
    const frWindowMin = DEFAULT_SLA_TARGETS[priority].firstResponseMinutes;

    // Place each ticket on a day in the last 14 days with a roughly steady
    // daily volume, then derive a realistic outcome from its age: older
    // tickets are almost all resolved, recent ones are a mix. Only a few
    // low/medium tickets are left open long enough to breach, so the backlog
    // looks like a healthy team with a handful of misses.
    const day = days[i];
    const dayStart = startOfUtcDay(now) - day * 86_400_000;
    const dayEnd = Math.min(dayStart + 86_400_000, now.getTime());
    let createdMs = dayStart + rand() * (dayEnd - dayStart);
    // A few hours on the clock for anything created moments ago.
    if (now.getTime() - createdMs < 20 * 60_000) createdMs = now.getTime() - (20 + rand() * 40) * 60_000;
    const createdAt = new Date(createdMs);
    const ageHours = (now.getTime() - createdAt.getTime()) / 3_600_000;

    // Decide from how far the ticket is through its own resolution window.
    // Recent work is still open; older tickets are resolved. A couple of
    // low/medium tickets are deliberately left open past their deadline so the
    // dashboard shows real breaches.
    const progress = ageHours / resWindowH;
    let status: TicketStatus;
    if (progress < 1.0) {
      status = rand() < 0.6 ? "OPEN" : "PENDING";
    } else if (
      openBreaches < maxOpenBreaches &&
      (priority === "LOW" || priority === "MEDIUM") &&
      progress < 3 &&
      rand() < 0.5
    ) {
      status = rand() < 0.5 ? "OPEN" : "PENDING";
      openBreaches++;
    } else {
      status = rand() < 0.85 ? "RESOLVED" : "CLOSED";
    }
    const closed = status === "RESOLVED" || status === "CLOSED";

    const frRatio = pickRatio();   // first-response time as a fraction of its SLA window
    const resRatio = pickRatio();  // resolution time as a fraction of its SLA window

    let resolvedAt: Date | null = null;
    if (closed) {
      const resMs = resRatio * resWindowH * 3_600_000;
      resolvedAt = new Date(Math.min(createdMs + resMs, now.getTime() - 10 * 60_000));
      if (resolvedAt.getTime() <= createdMs) resolvedAt = new Date(createdMs + 5 * 60_000);
    }

    // First response: ~90% within target. Open tickets that are still inside
    // their resolution window get a reply (or are young enough to be waiting
    // within the first-response target), so only the deliberate breaches show.
    let firstRespondedAt: Date | null = null;
    const ageMin = ageHours * 60;
    const waitingOk = !closed && !firstRespondedAt && ageMin < frWindowMin * 0.7;
    const noReply = waitingOk || (!closed && progress >= 0.9 && frRatio > 1 && rand() < 0.5);
    if (!noReply) {
      let frMs = (closed || progress < 0.9 ? Math.min(frRatio, 0.85) : frRatio) * frWindowMin * 60_000;
      const limit = (resolvedAt ? resolvedAt.getTime() : now.getTime()) - createdMs;
      if (frMs > limit) frMs = limit * 0.8;
      firstRespondedAt = new Date(createdMs + frMs);
    }
    if (closed && !firstRespondedAt) firstRespondedAt = new Date(createdMs + 60_000);

    const due = computeDueDates(createdAt, DEFAULT_SLA_TARGETS[priority]);

    const sla = evaluateTicketSla({ createdAt, status, ...due, firstRespondedAt, resolvedAt }, now);
    const assigneeId = rand() < 0.75 ? pick(agents) : null;
    const source: TicketSource = pick<TicketSource>(["EMAIL", "EMAIL", "WEBHOOK", "MANUAL"]);

    await prisma.ticket.create({
      data: {
        organizationId,
        number: 1001 + i,
        subject: sample.subject,
        body: sample.body,
        customerEmail,
        customerName,
        status,
        priority,
        category: sample.category,
        source,
        assigneeId,
        createdAt,
        ...due,
        firstRespondedAt,
        resolvedAt,
        ...sla,
        aiSummary: tri.summary,
        aiSuggestedReply: tri.suggestedReply.replace("there", customerName.split(" ")[0]),
        aiConfidence: tri.confidence,
        aiProvider: "RULES",
        triagedAt: new Date(createdAt.getTime() + 20_000),
        messages: {
          create: [
            { kind: "CUSTOMER_MESSAGE", body: sample.body, fromEmail: customerEmail, createdAt },
            ...(firstRespondedAt
              ? [{ kind: "AGENT_REPLY" as const, body: tri.suggestedReply.replace("there", customerName.split(" ")[0]), authorId: assigneeId ?? agents[0], createdAt: firstRespondedAt }]
              : []),
          ],
        },
      },
    });
  }
}

async function main() {
  await reset();
  const now = new Date();
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  const acme = await createOrg("Acme Support", "acme-support");
  const globex = await createOrg("Globex Operations", "globex-operations");

  const users = await Promise.all(
    [
      ["Olivia Owner", "owner@demo.opspilot"],
      ["Adam Admin", "admin@demo.opspilot"],
      ["Ava Agent", "agent@demo.opspilot"],
      ["Leo Agent", "leo@demo.opspilot"],
      ["Vera Viewer", "viewer@demo.opspilot"],
    ].map(([name, email]) => prisma.user.create({ data: { name, email, passwordHash } })),
  );
  const [owner, admin, agent, leo, viewer] = users;

  await prisma.membership.createMany({
    data: [
      { userId: owner.id, organizationId: acme.id, role: "OWNER" },
      { userId: admin.id, organizationId: acme.id, role: "ADMIN" },
      { userId: agent.id, organizationId: acme.id, role: "AGENT" },
      { userId: leo.id, organizationId: acme.id, role: "AGENT" },
      { userId: viewer.id, organizationId: acme.id, role: "VIEWER" },
      { userId: owner.id, organizationId: globex.id, role: "OWNER" },
    ],
  });

  // Demo inbound API key (shown in docs; only the hash is stored).
  const demoKey = "opk_demo_" + generateToken().slice(0, 24);
  await prisma.apiKey.create({
    data: { organizationId: acme.id, name: "Demo support inbox", prefix: demoKey.slice(0, 10), keyHash: hashToken(demoKey) },
  });

  await seedTickets(acme.id, [agent.id, leo.id, admin.id], 60, now);
  await seedTickets(globex.id, [owner.id], 8, now, 1);

  console.log("Seeded demo data.");
  console.log(`  Acme Support: 60 tickets · Globex Operations: 8 tickets`);
  console.log(`  Login: owner@demo.opspilot / ${DEMO_PASSWORD}`);
  console.log(`  Demo inbound API key: ${demoKey}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
