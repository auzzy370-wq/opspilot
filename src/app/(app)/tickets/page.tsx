import Link from "next/link";
import { getAuth } from "@/lib/auth/session";
import { listTickets } from "@/lib/tickets/service";
import { prisma } from "@/lib/db";
import { CategoryBadge, PriorityBadge, SlaBadge, StatusBadge } from "@/components/badges";
import { can } from "@/lib/rbac";
import { TicketFilters } from "@/components/ticket-filters";
import { NewTicketButton } from "@/components/new-ticket";

export const dynamic = "force-dynamic";

type Search = Record<string, string | undefined>;

export default async function TicketsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const auth = (await getAuth())!;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const filters = {
    status: sp.status as never,
    priority: sp.priority as never,
    category: sp.category,
    assigneeId: sp.assigneeId,
    q: sp.q,
    sla: sp.sla as never,
  };
  const [{ items, total, pageSize }, members] = await Promise.all([
    listTickets(auth.organizationId, filters, page, 25),
    prisma.membership.findMany({ where: { organizationId: auth.organizationId }, include: { user: { select: { id: true, name: true } } } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const pageLink = (p: number) => {
    const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    q.set("page", String(p));
    return `/tickets?${q.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Tickets</h1>
          <p className="text-sm text-slate-500">{total} matching tickets</p>
        </div>
        {can(auth.role, "ticket:create") && <NewTicketButton />}
      </div>

      <TicketFilters members={members.map((m) => ({ id: m.user.id, name: m.user.name }))} />

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Ticket</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Priority</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">SLA</th>
              <th className="px-4 py-3">Assignee</th>
              <th className="px-4 py-3">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-500">No tickets match these filters.</td>
              </tr>
            )}
            {items.map((t) => (
              <tr key={t.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <Link href={`/tickets/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                    #{t.number} {t.subject}
                  </Link>
                </td>
                <td className="px-4 py-3 text-slate-600">{t.customerName ?? t.customerEmail}</td>
                <td className="px-4 py-3"><StatusBadge value={t.status} /></td>
                <td className="px-4 py-3"><PriorityBadge value={t.priority} /></td>
                <td className="px-4 py-3"><CategoryBadge value={t.category} /></td>
                <td className="px-4 py-3">
                  <div className="flex flex-col gap-1">
                    <SlaBadge value={t.firstRespondedAt || t.firstResponseSla !== "ON_TRACK" ? t.firstResponseSla : "ON_TRACK"} prefix="Resp" />
                    <SlaBadge value={t.resolutionSla} prefix="Res" />
                  </div>
                </td>
                <td className="px-4 py-3 text-slate-600">{t.assignee?.name ?? <span className="text-slate-400">Unassigned</span>}</td>
                <td className="px-4 py-3 whitespace-nowrap text-slate-500">{t.createdAt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          {page > 1 && <Link className="rounded border px-3 py-1" href={pageLink(page - 1)}>Previous</Link>}
          <span className="text-slate-500">Page {page} of {pages}</span>
          {page < pages && <Link className="rounded border px-3 py-1" href={pageLink(page + 1)}>Next</Link>}
        </div>
      )}
    </div>
  );
}
