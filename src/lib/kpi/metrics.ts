import type { Priority, SlaState, TicketCategory, TicketStatus } from "@prisma/client";
import { prisma } from "../db";

export interface KpiSummary {
  rangeDays: number;
  created: number;
  resolved: number;
  open: number;
  /** Share of finished SLA clocks that were met, 0..1. Null if none finished. */
  slaCompliance: number | null;
  slaBreachedOpen: number;
  slaAtRiskOpen: number;
  medianFirstResponseMinutes: number | null;
  medianResolutionHours: number | null;
}

export interface DailyVolumePoint {
  date: string;
  created: number;
  resolved: number;
}

export interface BreakdownPoint {
  label: string;
  count: number;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function complianceRate(states: SlaState[]): number | null {
  const finished = states.filter((s) => s === "MET" || s === "BREACHED");
  if (finished.length === 0) return null;
  return finished.filter((s) => s === "MET").length / finished.length;
}

export function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function buildDailyVolume(
  created: Date[],
  resolved: Date[],
  days: number,
  now: Date,
): DailyVolumePoint[] {
  const points = new Map<string, DailyVolumePoint>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    points.set(dayKey(d), { date: dayKey(d), created: 0, resolved: 0 });
  }
  for (const d of created) {
    const p = points.get(dayKey(d));
    if (p) p.created++;
  }
  for (const d of resolved) {
    const p = points.get(dayKey(d));
    if (p) p.resolved++;
  }
  return [...points.values()];
}

const OPEN_STATUSES: TicketStatus[] = ["OPEN", "PENDING"];

export async function getKpis(organizationId: string, rangeDays = 14, now = new Date()) {
  const since = new Date(now.getTime() - rangeDays * 86_400_000);
  const tickets = await prisma.ticket.findMany({
    where: {
      organizationId,
      OR: [{ createdAt: { gte: since } }, { resolvedAt: { gte: since } }, { status: { in: OPEN_STATUSES } }],
    },
    select: {
      status: true,
      priority: true,
      category: true,
      createdAt: true,
      resolvedAt: true,
      firstRespondedAt: true,
      firstResponseSla: true,
      resolutionSla: true,
    },
  });

  const inRange = tickets.filter((t) => t.createdAt >= since);
  const resolvedInRange = tickets.filter((t) => t.resolvedAt && t.resolvedAt >= since);
  const open = tickets.filter((t) => OPEN_STATUSES.includes(t.status));

  const clocks: SlaState[] = [];
  for (const t of inRange) {
    if (t.firstRespondedAt) clocks.push(t.firstResponseSla);
    if (t.resolvedAt) clocks.push(t.resolutionSla);
  }

  const firstResponseMinutes = inRange
    .filter((t) => t.firstRespondedAt)
    .map((t) => (t.firstRespondedAt!.getTime() - t.createdAt.getTime()) / 60_000);
  const resolutionHours = resolvedInRange.map((t) => (t.resolvedAt!.getTime() - t.createdAt.getTime()) / 3_600_000);

  const summary: KpiSummary = {
    rangeDays,
    created: inRange.length,
    resolved: resolvedInRange.length,
    open: open.length,
    slaCompliance: complianceRate(clocks),
    slaBreachedOpen: open.filter((t) => t.firstResponseSla === "BREACHED" || t.resolutionSla === "BREACHED").length,
    slaAtRiskOpen: open.filter(
      (t) =>
        (t.firstResponseSla === "AT_RISK" || t.resolutionSla === "AT_RISK") &&
        t.firstResponseSla !== "BREACHED" &&
        t.resolutionSla !== "BREACHED",
    ).length,
    medianFirstResponseMinutes: round(median(firstResponseMinutes), 1),
    medianResolutionHours: round(median(resolutionHours), 1),
  };

  const dailyVolume = buildDailyVolume(
    inRange.map((t) => t.createdAt),
    resolvedInRange.map((t) => t.resolvedAt!),
    rangeDays,
    now,
  );

  const byCategory = countBy<TicketCategory>(inRange.map((t) => t.category));
  const byPriority = countBy<Priority>(open.map((t) => t.priority));
  const byStatus = countBy<TicketStatus>(tickets.map((t) => t.status));

  return { summary, dailyVolume, byCategory, byPriority, byStatus };
}

function countBy<T extends string>(values: T[]): BreakdownPoint[] {
  const map = new Map<string, number>();
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
}

function round(n: number | null, digits: number): number | null {
  if (n === null) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
