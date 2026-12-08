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

async function seedTickets(organizationId: string, agents: string[], count: number, now: Date) {
  const triage = new RulesTriageProvider();
  for (let i = 0; i < count; i++) {
    const sample = SAMPLES[i % SAMPLES.length];
    const [customerName, customerEmail] = pick(CUSTOMERS);
    const tri = await triage.triage({ subject: sample.subject, body: sample.body });
    const priority: Priority = rand() < 0.7 ? tri.priority : pick<Priority>(["LOW", "MEDIUM", "HIGH", "URGENT"]);
    const resWindowH = DEFAULT_SLA_TARGETS[priority].resolutionMinutes / 60;
    const frWindowMin = DEFAULT_SLA_TARGETS[priority].firstResponseMinutes;

    // Decide the outcome first, then place the ticket in time so the SLA
    // states look like a healthy team with a few misses.
    const roll = rand();
    let status: TicketStatus;
    if (roll < 0.62) status = "RESOLVED";
    else if (roll < 0.7) status = "CLOSED";
    else if (roll < 0.85) status = "PENDING";
    else status = "OPEN";
    const closed = status === "RESOLVED" || status === "CLOSED";

    let ageHours: number;
    if (closed) ageHours = resWindowH * (0.5 + rand() * 2) + 24 + rand() * 12 * 24;
    else if (status === "PENDING") ageHours = resWindowH * (0.3 + rand() * 1.0); // often waiting on the customer
    else {
      // Recent relative to the SLA window; low-priority tickets are allowed to
      // be a few days old so today's volume doesn't spike unrealistically.
      ageHours = priority === "LOW" || priority === "MEDIUM" ? rand() * 4 * 24 : resWindowH * (0.1 + rand() * 0.95);
    }
    ageHours = Math.min(ageHours, 14 * 24 - 1);
    const createdAt = new Date(now.getTime() - ageHours * 3_600_000);
    const due = computeDueDates(createdAt, DEFAULT_SLA_TARGETS[priority]);

    // First response: ~85% within target.
    let firstRespondedAt: Date | null = null;
    const hasReply = closed || status === "PENDING" || rand() < 0.7;
    if (hasReply) {
      const late = rand() < 0.15;
      const responseMinutes = late ? frWindowMin * (1.05 + rand() * 0.8) : frWindowMin * (0.05 + rand() * 0.8);
      firstRespondedAt = new Date(createdAt.getTime() + responseMinutes * 60_000);
      if (firstRespondedAt > now) firstRespondedAt = null;
    }

    let resolvedAt: Date | null = null;
    if (closed) {
      const late = rand() < 0.12;
      const resHours = late ? resWindowH * (1.05 + rand() * 0.5) : resWindowH * (0.1 + rand() * 0.85);
      resolvedAt = new Date(createdAt.getTime() + resHours * 3_600_000);
      if (resolvedAt > now) resolvedAt = new Date(now.getTime() - 20 * 60_000);
      if (firstRespondedAt && resolvedAt < firstRespondedAt) firstRespondedAt = new Date(createdAt.getTime() + 3 * 60_000);
    }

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
  await seedTickets(globex.id, [owner.id], 8, now);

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
