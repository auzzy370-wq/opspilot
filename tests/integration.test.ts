import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { addMessage, createTicket, getTicket, NotFoundError, updateTicket } from "@/lib/tickets/service";
import { authenticateApiKey, ingestInbound, UnauthorizedError } from "@/lib/ingest/inbound";
import { generateToken, hashToken } from "@/lib/auth/password";
import { Worker } from "@/lib/queue/worker";
import { enqueue, JOB_TYPES } from "@/lib/queue/queue";
import { getKpis } from "@/lib/kpi/metrics";
import { makeOrgWithUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("ticket creation", () => {
  it("assigns sequential per-org numbers and SLA due dates, and queues triage", async () => {
    const { org, user } = await makeOrgWithUser();
    const a = await createTicket({ organizationId: org.id, subject: "A", body: "first", customerEmail: "a@example.com", actorId: user.id });
    const b = await createTicket({ organizationId: org.id, subject: "B", body: "second", customerEmail: "b@example.com", priority: "URGENT" });
    expect(a.number).toBe(1001);
    expect(b.number).toBe(1002);
    expect(b.firstResponseDueAt!.getTime() - b.createdAt.getTime()).toBe(15 * 60_000);

    const jobs = await prisma.job.findMany({ where: { type: JOB_TYPES.TRIAGE_TICKET } });
    expect(jobs).toHaveLength(2);
    const messages = await prisma.ticketMessage.findMany({ where: { ticketId: a.id } });
    expect(messages[0].kind).toBe("CUSTOMER_MESSAGE");
  });

  it("numbers tickets independently per organization", async () => {
    const one = await makeOrgWithUser();
    const two = await makeOrgWithUser();
    await createTicket({ organizationId: one.org.id, subject: "A", body: "x", customerEmail: "a@example.com" });
    const t = await createTicket({ organizationId: two.org.id, subject: "B", body: "x", customerEmail: "b@example.com" });
    expect(t.number).toBe(1001);
  });
});

describe("tenant isolation", () => {
  it("cannot read or update another organization's ticket", async () => {
    const one = await makeOrgWithUser();
    const two = await makeOrgWithUser();
    const t = await createTicket({ organizationId: one.org.id, subject: "Secret", body: "x", customerEmail: "a@example.com" });
    await expect(getTicket(two.org.id, t.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateTicket(two.org.id, t.id, { status: "CLOSED" }, two.user.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("replies and SLA", () => {
  it("records first response on the first agent reply only", async () => {
    const { org, user } = await makeOrgWithUser();
    const t = await createTicket({ organizationId: org.id, subject: "A", body: "x", customerEmail: "a@example.com" });
    await addMessage(org.id, t.id, { kind: "INTERNAL_NOTE", body: "note", authorId: user.id });
    let fresh = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(fresh.firstRespondedAt).toBeNull();

    await addMessage(org.id, t.id, { kind: "AGENT_REPLY", body: "hello", authorId: user.id });
    fresh = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    const first = fresh.firstRespondedAt;
    expect(first).not.toBeNull();
    expect(fresh.firstResponseSla).toBe("MET");

    await addMessage(org.id, t.id, { kind: "AGENT_REPLY", body: "again", authorId: user.id });
    fresh = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(fresh.firstRespondedAt).toEqual(first);
  });

  it("sets resolvedAt when resolved and reopens when the customer replies", async () => {
    const { org, user } = await makeOrgWithUser();
    const t = await createTicket({ organizationId: org.id, subject: "A", body: "x", customerEmail: "a@example.com" });
    const resolved = await updateTicket(org.id, t.id, { status: "RESOLVED" }, user.id);
    expect(resolved.resolvedAt).not.toBeNull();
    expect(resolved.resolutionSla).toBe("MET");

    await addMessage(org.id, t.id, { kind: "CUSTOMER_MESSAGE", body: "still broken", fromEmail: "a@example.com" });
    const reopened = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(reopened.status).toBe("OPEN");
    expect(reopened.resolvedAt).toBeNull();
  });

  it("recomputes due dates when priority changes", async () => {
    const { org, user } = await makeOrgWithUser();
    const t = await createTicket({ organizationId: org.id, subject: "A", body: "x", customerEmail: "a@example.com" });
    const updated = await updateTicket(org.id, t.id, { priority: "URGENT" }, user.id);
    expect(updated.resolutionDueAt!.getTime() - t.createdAt.getTime()).toBe(4 * 60 * 60_000);
  });
});

describe("inbound ingestion", () => {
  async function keyFor(organizationId: string) {
    const raw = generateToken("opk_");
    await prisma.apiKey.create({ data: { organizationId, name: "k", prefix: raw.slice(0, 10), keyHash: hashToken(raw) } });
    return raw;
  }

  it("authenticates API keys and rejects revoked ones", async () => {
    const { org } = await makeOrgWithUser();
    const raw = await keyFor(org.id);
    const key = await authenticateApiKey(raw);
    expect(key.organizationId).toBe(org.id);
    await prisma.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
    await expect(authenticateApiKey(raw)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(authenticateApiKey(null)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("creates a ticket from an email and ignores duplicate deliveries", async () => {
    const { org } = await makeOrgWithUser();
    const payload = { externalId: "msg-1", channel: "email" as const, fromEmail: "c@example.com", subject: "Help", body: "It is broken" };
    const first = await ingestInbound(org.id, payload, payload);
    const dup = await ingestInbound(org.id, payload, payload);
    expect(first.action).toBe("created");
    expect(dup.action).toBe("duplicate");
    expect(dup.ticketId).toBe(first.ticketId);
    expect(await prisma.ticket.count({ where: { organizationId: org.id } })).toBe(1);
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: first.ticketId } });
    expect(t.source).toBe("EMAIL");
  });

  it("appends to an existing ticket when ticketNumber is given", async () => {
    const { org } = await makeOrgWithUser();
    const t = await createTicket({ organizationId: org.id, subject: "A", body: "x", customerEmail: "a@example.com" });
    const payload = { externalId: "msg-2", channel: "email" as const, fromEmail: "a@example.com", subject: "Re: A", body: "more info", ticketNumber: t.number };
    const r = await ingestInbound(org.id, payload, payload);
    expect(r.action).toBe("appended");
    expect(await prisma.ticketMessage.count({ where: { ticketId: t.id } })).toBe(2);
  });
});

describe("background worker", () => {
  it("triages queued tickets with the rules engine", async () => {
    const { org } = await makeOrgWithUser();
    const t = await createTicket({
      organizationId: org.id,
      subject: "URGENT: production outage",
      body: "Our production API is down with 500 errors",
      customerEmail: "a@example.com",
    });
    const processed = await new Worker({ log: () => {} }).drain();
    expect(processed).toBe(1);
    const fresh = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(fresh.category).toBe("TECHNICAL");
    expect(fresh.priority).toBe("URGENT");
    expect(fresh.aiProvider).toBe("RULES");
    expect(fresh.triagedAt).not.toBeNull();
  });

  it("claims each job once across concurrent workers", async () => {
    const { org } = await makeOrgWithUser();
    for (let i = 0; i < 10; i++) await enqueue(prisma, JOB_TYPES.TRIAGE_TICKET, { ticketId: "missing" }, { organizationId: org.id });
    const a = new Worker({ workerId: "a", log: () => {} });
    const b = new Worker({ workerId: "b", log: () => {} });
    const [na, nb] = await Promise.all([a.drain(), b.drain()]);
    expect(na + nb).toBe(10);
    expect(await prisma.job.count({ where: { status: "COMPLETED" } })).toBe(10);
  });

  it("retries failures with backoff and fails after maxAttempts", async () => {
    await enqueue(prisma, JOB_TYPES.TRIAGE_TICKET, {}, { maxAttempts: 2 });
    const worker = new Worker({
      log: () => {},
      handlers: { [JOB_TYPES.TRIAGE_TICKET]: async () => { throw new Error("boom"); } },
    });
    await worker.tick();
    let job = await prisma.job.findFirstOrThrow();
    expect(job.status).toBe("PENDING");
    expect(job.attempts).toBe(1);
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now());

    await prisma.job.update({ where: { id: job.id }, data: { runAt: new Date(Date.now() - 1000) } });
    await worker.tick();
    job = await prisma.job.findFirstOrThrow();
    expect(job.status).toBe("FAILED");
    expect(job.lastError).toContain("boom");
  });

  it("SLA scan updates stale clocks and schedules the next scan", async () => {
    const { org } = await makeOrgWithUser();
    const old = new Date(Date.now() - 3 * 60 * 60_000);
    const t = await createTicket({ organizationId: org.id, subject: "A", body: "x", customerEmail: "a@example.com", priority: "URGENT", createdAt: old });
    await prisma.job.deleteMany();
    await enqueue(prisma, JOB_TYPES.SLA_SCAN, {});
    await new Worker({ log: () => {} }).drain(1);
    const fresh = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(fresh.firstResponseSla).toBe("BREACHED");
    expect(fresh.resolutionSla).toBe("AT_RISK"); // 3h into a 4h window
    const next = await prisma.job.findMany({ where: { type: JOB_TYPES.SLA_SCAN, status: "PENDING" } });
    expect(next).toHaveLength(1);
  });
});

describe("KPIs", () => {
  it("summarizes an organization's tickets only", async () => {
    const one = await makeOrgWithUser();
    const two = await makeOrgWithUser();
    await createTicket({ organizationId: one.org.id, subject: "A", body: "x", customerEmail: "a@example.com" });
    await createTicket({ organizationId: one.org.id, subject: "B", body: "x", customerEmail: "a@example.com" });
    await createTicket({ organizationId: two.org.id, subject: "C", body: "x", customerEmail: "a@example.com" });
    const k = await getKpis(one.org.id, 14);
    expect(k.summary.created).toBe(2);
    expect(k.summary.open).toBe(2);
    expect(k.dailyVolume).toHaveLength(14);
  });
});
