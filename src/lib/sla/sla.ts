import type { Priority, SlaState, TicketStatus } from "@prisma/client";

export interface SlaTargets {
  firstResponseMinutes: number;
  resolutionMinutes: number;
}

/** Default targets used when an organization has not customized its policies. */
export const DEFAULT_SLA_TARGETS: Record<Priority, SlaTargets> = {
  URGENT: { firstResponseMinutes: 15, resolutionMinutes: 4 * 60 },
  HIGH: { firstResponseMinutes: 60, resolutionMinutes: 8 * 60 },
  MEDIUM: { firstResponseMinutes: 4 * 60, resolutionMinutes: 24 * 60 },
  LOW: { firstResponseMinutes: 8 * 60, resolutionMinutes: 72 * 60 },
};

/** A clock that has used this share of its window (or more) is "at risk". */
export const AT_RISK_THRESHOLD = 0.75;

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function computeDueDates(createdAt: Date, targets: SlaTargets) {
  return {
    firstResponseDueAt: addMinutes(createdAt, targets.firstResponseMinutes),
    resolutionDueAt: addMinutes(createdAt, targets.resolutionMinutes),
  };
}

export interface SlaClockInput {
  start: Date;
  due: Date | null;
  /** When the clock stopped (first reply, or resolution). Null while running. */
  completedAt: Date | null;
  now: Date;
}

/**
 * Evaluate one SLA clock.
 * - MET:      finished at or before the due time
 * - BREACHED: finished late, or still running past the due time
 * - AT_RISK:  still running and >= 75% of the window has elapsed
 * - ON_TRACK: still running with plenty of time left
 */
export function evaluateClock({ start, due, completedAt, now }: SlaClockInput): SlaState {
  if (!due) return "ON_TRACK";
  if (completedAt) return completedAt.getTime() <= due.getTime() ? "MET" : "BREACHED";
  if (now.getTime() > due.getTime()) return "BREACHED";
  const window = due.getTime() - start.getTime();
  if (window <= 0) return "BREACHED";
  const elapsed = (now.getTime() - start.getTime()) / window;
  return elapsed >= AT_RISK_THRESHOLD ? "AT_RISK" : "ON_TRACK";
}

export interface TicketSlaInput {
  createdAt: Date;
  status: TicketStatus;
  firstResponseDueAt: Date | null;
  resolutionDueAt: Date | null;
  firstRespondedAt: Date | null;
  resolvedAt: Date | null;
}

export function evaluateTicketSla(ticket: TicketSlaInput, now: Date) {
  const firstResponseSla = evaluateClock({
    start: ticket.createdAt,
    due: ticket.firstResponseDueAt,
    completedAt: ticket.firstRespondedAt,
    now,
  });

  // A PENDING ticket is waiting on the customer, so we don't flag its
  // resolution clock as at-risk; a hard breach still counts.
  let resolutionSla = evaluateClock({
    start: ticket.createdAt,
    due: ticket.resolutionDueAt,
    completedAt: ticket.resolvedAt,
    now,
  });
  if (ticket.status === "PENDING" && resolutionSla === "AT_RISK") resolutionSla = "ON_TRACK";

  return { firstResponseSla, resolutionSla };
}

/** Minutes remaining until due (negative when overdue). */
export function minutesUntil(due: Date | null, now: Date): number | null {
  if (!due) return null;
  return Math.round((due.getTime() - now.getTime()) / 60_000);
}
