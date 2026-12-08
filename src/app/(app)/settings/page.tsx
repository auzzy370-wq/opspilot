import { getAuth } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { can } from "@/lib/rbac";
import { DEFAULT_SLA_TARGETS } from "@/lib/sla/sla";
import { label } from "@/components/badges";
import { ApiKeysPanel, MembersPanel, SlaPanel } from "@/components/settings-panels";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const auth = (await getAuth())!;
  const [members, keys, policies, jobs] = await Promise.all([
    prisma.membership.findMany({ where: { organizationId: auth.organizationId }, include: { user: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: "asc" } }),
    can(auth.role, "apikey:manage")
      ? prisma.apiKey.findMany({ where: { organizationId: auth.organizationId }, orderBy: { createdAt: "desc" } })
      : Promise.resolve([]),
    prisma.slaPolicy.findMany({ where: { organizationId: auth.organizationId } }),
    prisma.job.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const priorities = ["URGENT", "HIGH", "MEDIUM", "LOW"] as const;
  const sla = priorities.map((priority) => {
    const p = policies.find((x) => x.priority === priority);
    return { priority, firstResponseMinutes: p?.firstResponseMinutes ?? DEFAULT_SLA_TARGETS[priority].firstResponseMinutes, resolutionMinutes: p?.resolutionMinutes ?? DEFAULT_SLA_TARGETS[priority].resolutionMinutes };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-sm text-slate-500">{auth.organizationName} · your role: {label(auth.role)}</p>
      </div>

      <MembersPanel
        canManage={can(auth.role, "member:manage")}
        members={members.map((m) => ({ id: m.user.id, name: m.user.name, email: m.user.email, role: m.role }))}
      />

      <SlaPanel canManage={can(auth.role, "sla:manage")} policies={sla} />

      {can(auth.role, "apikey:manage") && (
        <ApiKeysPanel
          keys={keys.map((k) => ({ id: k.id, name: k.name, prefix: k.prefix, lastUsedAt: k.lastUsedAt?.toISOString() ?? null, revokedAt: k.revokedAt?.toISOString() ?? null, createdAt: k.createdAt.toISOString() }))}
        />
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-sm font-semibold text-slate-700">Background jobs</h2>
        <div className="flex flex-wrap gap-3 text-sm">
          {jobs.length === 0 && <span className="text-slate-500">No jobs yet.</span>}
          {jobs.map((j) => (
            <span key={j.status} className="rounded bg-slate-100 px-2 py-1">
              {label(j.status)}: <strong>{j._count._all}</strong>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
