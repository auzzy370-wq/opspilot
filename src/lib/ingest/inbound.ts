import type { TicketSource } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { hashToken } from "../auth/password";
import { addMessage, createTicket } from "../tickets/service";

/**
 * Payload accepted by POST /api/v1/inbound. An email provider's inbound-parse
 * webhook (or any system) can be mapped onto this shape.
 */
export const inboundSchema = z.object({
  externalId: z.string().min(1).max(200),
  channel: z.enum(["email", "webhook"]).default("webhook"),
  fromEmail: z.email(),
  fromName: z.string().max(200).optional(),
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(20_000),
  /** When set, the message is appended to that ticket instead of opening a new one. */
  ticketNumber: z.number().int().positive().optional(),
});

export type InboundPayload = z.infer<typeof inboundSchema>;

export class UnauthorizedError extends Error {
  status = 401;
  constructor(message = "Missing API key") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export async function authenticateApiKey(rawKey: string | null) {
  if (!rawKey) throw new UnauthorizedError("Missing API key");
  const key = await prisma.apiKey.findUnique({ where: { keyHash: hashToken(rawKey) } });
  if (!key || key.revokedAt) throw new UnauthorizedError();
  await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  return key;
}

export interface InboundResult {
  ticketId: string;
  ticketNumber: number;
  action: "created" | "appended" | "duplicate";
}

export async function ingestInbound(
  organizationId: string,
  payload: InboundPayload,
  rawPayload: unknown,
): Promise<InboundResult> {
  const source: TicketSource = payload.channel === "email" ? "EMAIL" : "WEBHOOK";

  // Idempotency: providers retry webhooks, so the same externalId is processed once.
  const seen = await prisma.inboundEvent.findUnique({
    where: { organizationId_externalId: { organizationId, externalId: payload.externalId } },
  });
  if (seen?.ticketId) {
    const t = await prisma.ticket.findUnique({ where: { id: seen.ticketId } });
    if (t) return { ticketId: t.id, ticketNumber: t.number, action: "duplicate" };
  }

  let ticketId: string;
  let ticketNumber: number;
  let action: InboundResult["action"];

  const existing = payload.ticketNumber
    ? await prisma.ticket.findUnique({
        where: { organizationId_number: { organizationId, number: payload.ticketNumber } },
      })
    : null;

  if (existing) {
    await addMessage(organizationId, existing.id, {
      kind: "CUSTOMER_MESSAGE",
      body: payload.body,
      fromEmail: payload.fromEmail,
    });
    ticketId = existing.id;
    ticketNumber = existing.number;
    action = "appended";
  } else {
    const ticket = await createTicket({
      organizationId,
      subject: payload.subject,
      body: payload.body,
      customerEmail: payload.fromEmail,
      customerName: payload.fromName,
      source,
    });
    ticketId = ticket.id;
    ticketNumber = ticket.number;
    action = "created";
  }

  await prisma.inboundEvent.upsert({
    where: { organizationId_externalId: { organizationId, externalId: payload.externalId } },
    create: { organizationId, externalId: payload.externalId, source, payload: rawPayload as object, ticketId },
    update: { ticketId },
  });

  return { ticketId, ticketNumber, action };
}
