"use client";
import { useRouter, useSearchParams } from "next/navigation";

const select = "rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm";

export function TicketFilters({ members }: { members: { id: string; name: string }[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const set = (key: string, value: string) => {
    const q = new URLSearchParams(params.toString());
    if (value) q.set(key, value);
    else q.delete(key);
    q.delete("page");
    router.push(`/tickets?${q.toString()}`);
  };
  const v = (k: string) => params.get(k) ?? "";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          set("q", (new FormData(e.currentTarget).get("q") as string) ?? "");
        }}
      >
        <input name="q" defaultValue={v("q")} placeholder="Search subject, customer, body" className={`${select} w-64`} />
      </form>
      <select aria-label="Status" className={select} value={v("status")} onChange={(e) => set("status", e.target.value)}>
        <option value="">All statuses</option>
        {["OPEN", "PENDING", "RESOLVED", "CLOSED"].map((s) => <option key={s}>{s}</option>)}
      </select>
      <select aria-label="Priority" className={select} value={v("priority")} onChange={(e) => set("priority", e.target.value)}>
        <option value="">All priorities</option>
        {["URGENT", "HIGH", "MEDIUM", "LOW"].map((s) => <option key={s}>{s}</option>)}
      </select>
      <select aria-label="Category" className={select} value={v("category")} onChange={(e) => set("category", e.target.value)}>
        <option value="">All categories</option>
        {["BILLING", "TECHNICAL", "ACCOUNT", "FEATURE_REQUEST", "OTHER"].map((s) => <option key={s}>{s}</option>)}
      </select>
      <select aria-label="SLA" className={select} value={v("sla")} onChange={(e) => set("sla", e.target.value)}>
        <option value="">Any SLA</option>
        <option value="breached">SLA breached</option>
        <option value="at_risk">SLA at risk</option>
      </select>
      <select aria-label="Assignee" className={select} value={v("assigneeId")} onChange={(e) => set("assigneeId", e.target.value)}>
        <option value="">Anyone</option>
        <option value="unassigned">Unassigned</option>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </div>
  );
}
