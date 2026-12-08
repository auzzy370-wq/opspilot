"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { label } from "./badges";

const card = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const input = "rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const btn = "rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50";

export function MembersPanel({ members, canManage }: { members: { id: string; name: string; email: string; role: string }[]; canManage: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className={card}>
      <h2 className="mb-3 text-sm font-semibold text-slate-700">Team members</h2>
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-slate-500">
          <tr><th className="py-1">Name</th><th>Email</th><th>Role</th></tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id} className="border-t border-slate-100">
              <td className="py-2">{m.name}</td><td>{m.email}</td><td>{label(m.role)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {canManage && (
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const form = e.currentTarget;
            const res = await fetch("/api/members", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
            if (!res.ok) {
              const d = await res.json().catch(() => ({}));
              setError(d.issues?.[0]?.message ?? d.error ?? "Failed");
              return;
            }
            form.reset();
            router.refresh();
          }}
        >
          <input name="name" required placeholder="Name" className={input} />
          <input name="email" type="email" required placeholder="Email" className={input} />
          <input name="password" type="password" required minLength={8} placeholder="Temporary password" className={input} />
          <select name="role" className={input} defaultValue="AGENT">
            {["ADMIN", "AGENT", "VIEWER"].map((r) => <option key={r}>{r}</option>)}
          </select>
          <button className={btn}>Add member</button>
          {error && <span className="text-sm text-red-600">{error}</span>}
        </form>
      )}
    </div>
  );
}

export function SlaPanel({ policies, canManage }: { policies: { priority: string; firstResponseMinutes: number; resolutionMinutes: number }[]; canManage: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(policies);
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <div className={card}>
      <h2 className="mb-1 text-sm font-semibold text-slate-700">SLA policies</h2>
      <p className="mb-3 text-xs text-slate-500">Targets in minutes, measured from when the ticket was created.</p>
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-slate-500">
          <tr><th className="py-1">Priority</th><th>First response (min)</th><th>Resolution (min)</th><th></th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.priority} className="border-t border-slate-100">
              <td className="py-2 font-medium">{label(r.priority)}</td>
              <td>
                <input type="number" min={1} disabled={!canManage} className={`${input} w-28`} value={r.firstResponseMinutes}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, firstResponseMinutes: Number(e.target.value) } : x)))} />
              </td>
              <td>
                <input type="number" min={1} disabled={!canManage} className={`${input} w-28`} value={r.resolutionMinutes}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, resolutionMinutes: Number(e.target.value) } : x)))} />
              </td>
              <td>
                {canManage && (
                  <button className={btn} onClick={async () => {
                    const res = await fetch("/api/sla-policies", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(r) });
                    setSaved(res.ok ? r.priority : null);
                    router.refresh();
                  }}>{saved === r.priority ? "Saved" : "Save"}</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ApiKeysPanel({ keys }: { keys: { id: string; name: string; prefix: string; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }[] }) {
  const router = useRouter();
  const [newKey, setNewKey] = useState<string | null>(null);
  return (
    <div className={card}>
      <h2 className="mb-1 text-sm font-semibold text-slate-700">Inbound API keys</h2>
      <p className="mb-3 text-xs text-slate-500">
        Send customer emails/webhooks to <code className="rounded bg-slate-100 px-1">POST /api/v1/inbound</code> with{" "}
        <code className="rounded bg-slate-100 px-1">Authorization: Bearer &lt;key&gt;</code>.
      </p>
      {newKey && (
        <div className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm">
          Copy this key now — it won&apos;t be shown again:
          <code className="mt-1 block break-all rounded bg-white px-2 py-1">{newKey}</code>
        </div>
      )}
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-slate-500">
          <tr><th className="py-1">Name</th><th>Prefix</th><th>Last used</th><th>Status</th><th></th></tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k.id} className="border-t border-slate-100">
              <td className="py-2">{k.name}</td>
              <td><code>{k.prefix}…</code></td>
              <td>{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}</td>
              <td>{k.revokedAt ? "Revoked" : "Active"}</td>
              <td>
                {!k.revokedAt && (
                  <button className="text-sm text-red-600 hover:underline" onClick={async () => {
                    await fetch(`/api/api-keys/${k.id}`, { method: "DELETE" });
                    router.refresh();
                  }}>Revoke</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="mt-3 flex gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const res = await fetch("/api/api-keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
        if (res.ok) {
          const d = await res.json();
          setNewKey(d.key);
          form.reset();
          router.refresh();
        }
      }}>
        <input name="name" required placeholder="Key name, e.g. Support inbox" className={input} />
        <button className={btn}>Create key</button>
      </form>
    </div>
  );
}
