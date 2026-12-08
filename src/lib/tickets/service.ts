import { Prisma, type Priority, type TicketSource, type TicketStatus } from "@prisma/client";
import { prisma } from "../db";
import { computeDueDates, DEFAULT_SLA_TARGETS, evaluateTicketSla } from "../sla/sla";
import { enqueue, JOB_TYPES } from "../queue/queue";

export class NotFoundError extends Error {
  status = 404;
  constructor(what = "Resource") {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends Error {
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

/** SLA targets for a priority: org override if present, else defaults. */
export async function getSlaTargets(db: Prisma.TransactionClient, organizationId: string, priority: Priority) {
  const policy = await db.slaPolicy.findUnique({
    where: { organizationId_priority: { organizationId, priority } },
  });
  return policy
    ? { firstResponseMinutes: policy.firstResponseMinutes, resolutionMinutes: policy.resolutionMinutes }
    : DEFAULT_SLA_TARGETS[priority];
}

export interface CreateTicketInput {
  organizationId: string;
  subject: string;
  body: string;
  customerEmail: string;
  customerName?: string | null;
  priority?: Priority;
  source?: TicketSource;
  actorId?: string | null;
  createdAt?: Date;
}

/**
 * Create a ticket with a per-organization sequential number, SLA due dates,
 * the first customer message, and a queued triage job — all in one transaction,
 * so a ticket can never exist without its triage job (or vice versa).
 */
export async function createTicket(input: CreateTicketInput) {
  return prisma.$transaction(async (tx) => {
    // Serialize numbering per organization to avoid duplicate ticket numbers.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.organizationId}))`;
    const last = await tx.ticket.aggregate({
      where: { organizationId: input.organizationId },
      _max: { number: true },
    });
    const number = (last._max.number ?? 1000) + 1;
    const createdAt = input.createdAt ?? new Date();
    const priority = input.priority ?? "MEDIUM";
    const targets = await getSlaTargets(tx, input.organizationId, priority);
    const due = computeDueDates(createdAt, targets);

    const ticket = await tx.ticket.create({
      data: {
        organizationId: input.organizationId,
        number,
        subject: input.subject,
        body: input.body,
        customerEmail: input.customerEmail.toLowerCase(),
        customerName: input.customerName ?? null,
        priority,
        source: input.source ?? "MANUAL",
        createdAt,
        ...due,
        messages: {
          create: {
            kind: "CUSTOMER_MESSAGE",
            body: input.body,
            fromEmail: input.customerEmail.toLowerCase(),
            createdAt,
          },
        },
      },
    });

    await enqueue(tx, JOB_TYPES.TRIAGE_TICKET, { ticketId: ticket.id }, { organizationId: input.organizationId });
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorId: input.actorId ?? null,
        action: "ticket.created",
        entityType: "ticket",
        entityId: ticket.id,
        metadata: { source: ticket.source, number },
      },
    });
    return ticket;
  });
}

export interface TicketFilters {
  status?: TicketStatus;
  priority?: Priority;
  category?: string;
  assigneeId?: string;
  q?: string;
  sla?: "breached" | "at_risk";
}

export async function listTickets(organizationId: string, filters: TicketFilters, page = 1, pageSize = 25) {
  const where: Prisma.TicketWhereInput = { organizationId };
  if (filters.status) where.status = filters.status;
  if (filters.priority) where.priority = filters.priority;
  if (filters.category) where.category = filters.category as Prisma.TicketWhereInput["category"];
  if (filters.assigneeId) where.assigneeId = filters.assigneeId === "unassigned" ? null : filters.assigneeId;
  if (filters.q) {
    where.OR = [
      { subject: { contains: filters.q, mode: "insensitive" } },
      { customerEmail: { contains: filters.q, mode: "insensitive" } },
      { body: { contains: filters.q, mode: "insensitive" } },
    ];
  }
  if (filters.sla === "breached") {
    where.OR = [...(where.OR ?? []), { firstResponseSla: "BREACHED" }, { resolutionSla: "BREACHED" }];
  } else if (filters.sla === "at_risk") {
    where.OR = [...(where.OR ?? []), { firstResponseSla: "AT_RISK" }, { resolutionSla: "AT_RISK" }];
  }

  const [items, total] = await Promise.all([
    prisma.ticket.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { assignee: { select: { id: true, name: true } } },
    }),
    prisma.ticket.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export async function getTicket(organizationId: string, ticketId: string) {
  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, organizationId },
    include: {
      assignee: { select: { id: true, name: true, email: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        include: { author: { select: { id: true, name: true } } },
      },
    },
  });
  if (!ticket) throw new NotFoundError("Ticket");
  return ticket;
}

export interface UpdateTicketInput {
  status?: TicketStatus;
  priority?: Priority;
  category?: Prisma.TicketUpdateInput["category"];
  assigneeId?: string | null;
}

export async function updateTicket(
  organizationId: string,
  ticketId: string,
  input: UpdateTicketInput,
  actorId: string,
) {
  const existing = await prisma.ticket.findFirst({ where: { id: ticketId, organizationId } });
  if (!existing) throw new NotFoundError("Ticket");

  if (input.assigneeId) {
    const member = await prisma.membership.findUnique({
      where: { userId_organizationId: { userId: input.assigneeId, organizationId } },
    });
    if (!member) throw new ConflictError("Assignee is not a member of this organization");
  }

  const now = new Date();
  const data: Prisma.TicketUpdateInput = {};
  if (input.status) {
    data.status = input.status;
    const closing = input.status === "RESOLVED" || input.status === "CLOSED";
    if (closing && !existing.resolvedAt) data.resolvedAt = now;
    if (!closing && existing.resolvedAt) data.resolvedAt = null;
  }
  if (input.priority && input.priority !== existing.priority) {
    data.priority = input.priority;
    // Recompute SLA due dates from the original creation time under the new priority.
    const targets = await getSlaTargets(prisma, organizationId, input.priority);
    Object.assign(data, computeDueDates(existing.createdAt, targets));
  }
  if (input.category) data.category = input.category;
  if (input.assigneeId !== undefined) {
    data.assignee = input.assigneeId ? { connect: { id: input.assigneeId } } : { disconnect: true };
  }

  const updated = await prisma.ticket.update({ where: { id: ticketId }, data });
  const sla = evaluateTicketSla(updated, now);
  const withSla = await prisma.ticket.update({ where: { id: ticketId }, data: sla });

  await prisma.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: "ticket.updated",
      entityType: "ticket",
      entityId: ticketId,
      metadata: input as Prisma.InputJsonValue,
    },
  });
  return withSla;
}

export async function addMessage(
  organizationId: string,
  ticketId: string,
  input: { kind: "AGENT_REPLY" | "INTERNAL_NOTE" | "CUSTOMER_MESSAGE"; body: string; authorId?: string | null; fromEmail?: string | null },
) {
  const ticket = await prisma.ticket.findFirst({ where: { id: ticketId, organizationId } });
  if (!ticket) throw new NotFoundError("Ticket");
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const message = await tx.ticketMessage.create({
      data: {
        ticketId,
        kind: input.kind,
        body: input.body,
        authorId: input.authorId ?? null,
        fromEmail: input.fromEmail ?? null,
        createdAt: now,
      },
    });

    const patch: Prisma.TicketUpdateInput = {};
    if (input.kind === "AGENT_REPLY" && !ticket.firstRespondedAt) patch.firstRespondedAt = now;
    // A customer replying to a pending/resolved ticket reopens it.
    if (input.kind === "CUSTOMER_MESSAGE" && (ticket.status === "PENDING" || ticket.status === "RESOLVED")) {
      patch.status = "OPEN";
      patch.resolvedAt = null;
    }
    if (Object.keys(patch).length) {
      const updated = await tx.ticket.update({ where: { id: ticketId }, data: patch });
      await tx.ticket.update({ where: { id: ticketId }, data: evaluateTicketSla(updated, now) });
    }
    return message;
  });
}
