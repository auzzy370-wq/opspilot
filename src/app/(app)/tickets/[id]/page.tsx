import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuth } from "@/lib/auth/session";
import { getTicket, NotFoundError } from "@/lib/tickets/service";
import { prisma } from "@/lib/db";
import { CategoryBadge, PriorityBadge, SlaBadge, StatusBadge, label } from "@/components/badges";
import { TicketControls, ReplyBox } from "@/components/ticket-detail-actions";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

function fmt(d: Date | null) {
  return d ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
}

export default async function TicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = (await getAuth())!;
  const { id } = await params;
  let ticket;
  try {
    ticket = await getTicket(auth.organizationId, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const members = await prisma.membership.findMany({
    where: { organizationId: auth.organizationId, role: { in: ["OWNER", "ADMIN", "AGENT"] } },
    include: { user: { select: { id: true, name: true } } },
  });
  const editable = can(auth.role, "ticket:update");

  return (
    <div className="space-y-4">
      <Link href="/tickets" className="text-sm text-indigo-700 hover:underline">← Back to tickets</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">#{ticket.number} {ticket.subject}</h1>
          <p className="text-sm text-slate-500">
            From {ticket.customerName ? `${ticket.customerName} · ` : ""}{ticket.customerEmail} · via {label(ticket.source)} · opened {fmt(ticket.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge value={ticket.status} />
          <PriorityBadge value={ticket.priority} />
          <CategoryBadge value={ticket.category} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="space-y-3">
            {ticket.messages.map((m) => {
              const isNote = m.kind === "INTERNAL_NOTE";
              const isAgent = m.kind === "AGENT_REPLY";
              return (
                <div
                  key={m.id}
                  className={`rounded-xl border p-4 shadow-sm ${
                    isNote ? "border-amber-200 bg-amber-50" : isAgent ? "border-indigo-100 bg-indigo-50/60" : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium text-slate-700">
                      {isNote ? "Internal note" : isAgent ? (m.author?.name ?? "Agent") : (ticket.customerName ?? m.fromEmail ?? "Customer")}
                    </span>
                    <span>{fmt(m.createdAt)}</span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-slate-800">{m.body}</p>
                </div>
              );
            })}
          </div>
          {(can(auth.role, "ticket:reply") || can(auth.role, "ticket:note")) && (
            <ReplyBox ticketId={ticket.id} suggestedReply={ticket.aiSuggestedReply} canReply={can(auth.role, "ticket:reply")} />
          )}
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold text-slate-700">SLA</h2>
            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <dt className="text-xs text-slate-500">First response due</dt>
                  <dd>{fmt(ticket.firstResponseDueAt)}</dd>
                  {ticket.firstRespondedAt && <dd className="text-xs text-slate-500">Replied {fmt(ticket.firstRespondedAt)}</dd>}
                </div>
                <SlaBadge value={ticket.firstResponseSla} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <dt className="text-xs text-slate-500">Resolution due</dt>
                  <dd>{fmt(ticket.resolutionDueAt)}</dd>
                  {ticket.resolvedAt && <dd className="text-xs text-slate-500">Resolved {fmt(ticket.resolvedAt)}</dd>}
                </div>
                <SlaBadge value={ticket.resolutionSla} />
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-violet-900">AI triage</h2>
              {ticket.aiProvider && (
                <span className="rounded bg-white px-1.5 py-0.5 text-xs text-violet-700 ring-1 ring-violet-200">
                  {ticket.aiProvider === "OPENAI" ? "LLM" : "Rules engine"}
                  {ticket.aiConfidence !== null ? ` · ${Math.round(ticket.aiConfidence * 100)}%` : ""}
                </span>
              )}
            </div>
            {ticket.triagedAt ? (
              <div className="space-y-2 text-sm">
                <p className="text-slate-800">{ticket.aiSummary}</p>
                <div className="flex gap-1.5">
                  <CategoryBadge value={ticket.category} />
                  <PriorityBadge value={ticket.priority} />
                </div>
                {ticket.aiSuggestedReply && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-violet-800">Suggested reply</summary>
                    <p className="mt-1 whitespace-pre-wrap rounded bg-white p-2 text-slate-700">{ticket.aiSuggestedReply}</p>
                  </details>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-600">Queued for triage. The background worker will categorize this ticket shortly.</p>
            )}
          </div>

          {editable && (
            <TicketControls
              ticketId={ticket.id}
              status={ticket.status}
              priority={ticket.priority}
              category={ticket.category}
              assigneeId={ticket.assigneeId}
              members={members.map((m) => ({ id: m.user.id, name: m.user.name }))}
            />
          )}
        </div>
      </div>
    </div>
  );
}
