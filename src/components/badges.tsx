import type { Priority, SlaState, TicketCategory, TicketStatus } from "@prisma/client";

const base = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap";

const priorityStyles: Record<Priority, string> = {
  URGENT: "bg-red-50 text-red-700 ring-red-200",
  HIGH: "bg-orange-50 text-orange-700 ring-orange-200",
  MEDIUM: "bg-sky-50 text-sky-700 ring-sky-200",
  LOW: "bg-slate-100 text-slate-600 ring-slate-200",
};

const statusStyles: Record<TicketStatus, string> = {
  OPEN: "bg-blue-50 text-blue-700 ring-blue-200",
  PENDING: "bg-amber-50 text-amber-700 ring-amber-200",
  RESOLVED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CLOSED: "bg-slate-100 text-slate-600 ring-slate-200",
};

const slaStyles: Record<SlaState, string> = {
  ON_TRACK: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  AT_RISK: "bg-amber-50 text-amber-800 ring-amber-200",
  BREACHED: "bg-red-50 text-red-700 ring-red-200",
  MET: "bg-slate-100 text-slate-600 ring-slate-200",
};

export const label = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export function PriorityBadge({ value }: { value: Priority }) {
  return <span className={`${base} ${priorityStyles[value]}`}>{label(value)}</span>;
}
export function StatusBadge({ value }: { value: TicketStatus }) {
  return <span className={`${base} ${statusStyles[value]}`}>{label(value)}</span>;
}
export function SlaBadge({ value, prefix }: { value: SlaState; prefix?: string }) {
  return (
    <span className={`${base} ${slaStyles[value]}`}>
      {prefix ? `${prefix}: ` : ""}
      {label(value)}
    </span>
  );
}
export function CategoryBadge({ value }: { value: TicketCategory }) {
  return <span className={`${base} bg-violet-50 text-violet-700 ring-violet-200`}>{label(value)}</span>;
}
