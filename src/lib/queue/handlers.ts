import type { Job, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { evaluateTicketSla } from "../sla/sla";
import { TriageService } from "../triage";
import { enqueue, JOB_TYPES } from "./queue";

export type JobHandler = (job: Job) => Promise<void>;

export function makeTriageHandler(triage: TriageService = TriageService.fromEnv()): JobHandler {
  return async (job) => {
    const { ticketId } = job.payload as { ticketId?: string };
    if (!ticketId) throw new Error("triage_ticket job missing ticketId");
    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
    if (!ticket) return; // ticket deleted before triage ran; nothing to do

    const result = await triage.triage({ subject: ticket.subject, body: ticket.body });
    await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        category: result.category,
        // Don't override a priority a human already changed after creation.
        priority: ticket.triagedAt ? ticket.priority : result.priority,
        aiSummary: result.summary,
        aiSuggestedReply: result.suggestedReply,
        aiConfidence: result.confidence,
        aiProvider: result.provider,
        triagedAt: new Date(),
      },
    });
  };
}

export const SLA_SCAN_INTERVAL_MS = 60_000;

/** Re-evaluate SLA clocks for every open ticket and reschedule the next scan. */
export const slaScanHandler: JobHandler = async () => {
  const now = new Date();
  const open = await prisma.ticket.findMany({
    where: { status: { in: ["OPEN", "PENDING"] } },
    select: {
      id: true,
      createdAt: true,
      status: true,
      firstResponseDueAt: true,
      resolutionDueAt: true,
      firstRespondedAt: true,
      resolvedAt: true,
      firstResponseSla: true,
      resolutionSla: true,
    },
  });

  for (const t of open) {
    const next = evaluateTicketSla(t, now);
    if (next.firstResponseSla !== t.firstResponseSla || next.resolutionSla !== t.resolutionSla) {
      await prisma.ticket.update({ where: { id: t.id }, data: next });
    }
  }

  await enqueue(prisma, JOB_TYPES.SLA_SCAN, {} as Prisma.InputJsonValue, {
    runAt: new Date(now.getTime() + SLA_SCAN_INTERVAL_MS),
  });
};

export function defaultHandlers(): Record<string, JobHandler> {
  return {
    [JOB_TYPES.TRIAGE_TICKET]: makeTriageHandler(),
    [JOB_TYPES.SLA_SCAN]: slaScanHandler,
  };
}
