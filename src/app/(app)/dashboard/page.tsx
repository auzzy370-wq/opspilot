import Link from "next/link";
import { getAuth } from "@/lib/auth/session";
import { getKpis } from "@/lib/kpi/metrics";
import { prisma } from "@/lib/db";
import { CategoryChart, PriorityChart, VolumeChart } from "@/components/charts";
import { PriorityBadge, SlaBadge } from "@/components/badges";

export const dynamic = "force-dynamic";

function Stat({ title, value, hint, tone }: { title: string; value: string; hint?: string; tone?: "bad" | "warn" | "good" }) {
  const toneClass = tone === "bad" ? "text-red-600" : tone === "warn" ? "text-amber-600" : tone === "good" ? "text-emerald-600" : "text-slate-900";
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</div>
      <div className={`mt-2 text-2xl font-semibold ${toneClass}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold text-slate-700">{title}</h2>
      {children}
    </div>
  );
}

export default async function DashboardPage() {
  const auth = (await getAuth())!;
  const days = 14;
  const kpis = await getKpis(auth.organizationId, days);
  const attention = await prisma.ticket.findMany({
    where: {
      organizationId: auth.organizationId,
      status: { in: ["OPEN", "PENDING"] },
      OR: [
        { firstResponseSla: { in: ["BREACHED", "AT_RISK"] } },
        { resolutionSla: { in: ["BREACHED", "AT_RISK"] } },
      ],
    },
    orderBy: [{ resolutionDueAt: "asc" }],
    take: 8,
    include: { assignee: { select: { name: true } } },
  });

  const s = kpis.summary;
  const compliance = s.slaCompliance === null ? "—" : `${Math.round(s.slaCompliance * 100)}%`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Operations dashboard</h1>
        <p className="text-sm text-slate-500">Last {days} days · {auth.organizationName}</p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        <Stat title="Open tickets" value={String(s.open)} />
        <Stat title={`Created (${days}d)`} value={String(s.created)} />
        <Stat title={`Resolved (${days}d)`} value={String(s.resolved)} />
        <Stat title="SLA compliance" value={compliance} tone={s.slaCompliance !== null && s.slaCompliance < 0.9 ? "warn" : "good"} hint="Finished SLA clocks met" />
        <Stat title="SLA breached" value={String(s.slaBreachedOpen)} tone={s.slaBreachedOpen ? "bad" : undefined} hint="Open tickets" />
        <Stat title="SLA at risk" value={String(s.slaAtRiskOpen)} tone={s.slaAtRiskOpen ? "warn" : undefined} hint="Open tickets" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Ticket volume per day">
            <VolumeChart data={kpis.dailyVolume} />
          </Card>
        </div>
        <Card title="Response times (median)">
          <dl className="space-y-4 pt-2">
            <div>
              <dt className="text-xs text-slate-500">First response</dt>
              <dd className="text-2xl font-semibold">{s.medianFirstResponseMinutes === null ? "—" : `${s.medianFirstResponseMinutes} min`}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Resolution</dt>
              <dd className="text-2xl font-semibold">{s.medianResolutionHours === null ? "—" : `${s.medianResolutionHours} h`}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Open tickets by priority">
          <PriorityChart data={kpis.byPriority} />
        </Card>
        <Card title={`New tickets by category (${days}d)`}>
          <CategoryChart data={kpis.byCategory} />
        </Card>
        <Card title="Needs attention">
          {attention.length === 0 ? (
            <p className="text-sm text-slate-500">No open tickets are at risk or breached.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {attention.map((t) => (
                <li key={t.id} className="py-2">
                  <Link href={`/tickets/${t.id}`} className="block hover:bg-slate-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">#{t.number} {t.subject}</span>
                      <PriorityBadge value={t.priority} />
                    </div>
                    <div className="mt-1 flex gap-1">
                      <SlaBadge value={t.firstResponseSla} prefix="Response" />
                      <SlaBadge value={t.resolutionSla} prefix="Resolution" />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
