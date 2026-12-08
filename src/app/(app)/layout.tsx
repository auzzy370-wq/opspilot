import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth/session";
import { NavLinks } from "@/components/nav-links";
import { LogoutButton, OrgSwitcher } from "@/components/header-actions";
import { prisma } from "@/lib/db";
import { label } from "@/components/badges";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  const memberships = await prisma.membership.findMany({
    where: { userId: auth.userId },
    include: { organization: { select: { id: true, name: true } } },
  });

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <Link href="/dashboard" className="flex items-center gap-2 px-5 py-5 text-lg font-semibold">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">OP</span>
          OpsPilot
        </Link>
        <NavLinks />
        <div className="mt-auto border-t border-slate-200 px-5 py-4 text-xs text-slate-500">
          <div className="font-medium text-slate-700">{auth.name}</div>
          <div>{auth.email}</div>
          <div className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5">{label(auth.role)}</div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-8">
          <div className="md:hidden">
            <NavLinks horizontal />
          </div>
          <div className="hidden text-sm text-slate-500 md:block">
            Workspace: <span className="font-medium text-slate-800">{auth.organizationName}</span>
          </div>
          <div className="flex items-center gap-2">
            <OrgSwitcher
              current={auth.organizationId}
              organizations={memberships.map((m) => ({ id: m.organization.id, name: m.organization.name, role: m.role }))}
            />
            <LogoutButton />
          </div>
        </header>
        <main className="flex-1 px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
