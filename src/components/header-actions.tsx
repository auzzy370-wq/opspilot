"use client";
import { useRouter } from "next/navigation";

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        router.push("/login");
        router.refresh();
      }}
      className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
    >
      Sign out
    </button>
  );
}

export function OrgSwitcher({
  current,
  organizations,
}: {
  current: string;
  organizations: { id: string; name: string; role: string }[];
}) {
  const router = useRouter();
  if (organizations.length < 2) return null;
  return (
    <select
      aria-label="Switch organization"
      value={current}
      onChange={async (e) => {
        await fetch("/api/auth/switch-org", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ organizationId: e.target.value }),
        });
        router.refresh();
      }}
      className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
    >
      {organizations.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}
