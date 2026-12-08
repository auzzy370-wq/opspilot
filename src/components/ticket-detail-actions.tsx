"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { label } from "./badges";

const field = "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm";

async function patch(ticketId: string, body: object) {
  return fetch(`/api/tickets/${ticketId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function TicketControls(props: {
  ticketId: string;
  status: string;
  priority: string;
  category: string;
  assigneeId: string | null;
  members: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function update(body: object) {
    setBusy(true);
    await patch(props.ticketId, body);
    setBusy(false);
    router.refresh();
  }

  return (
    <div className={`space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${busy ? "opacity-60" : ""}`}>
      <h2 className="text-sm font-semibold text-slate-700">Manage</h2>
      <label className="block text-xs text-slate-500">
        Status
        <select className={field} value={props.status} onChange={(e) => update({ status: e.target.value })}>
          {["OPEN", "PENDING", "RESOLVED", "CLOSED"].map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
      </label>
      <label className="block text-xs text-slate-500">
        Priority
        <select className={field} value={props.priority} onChange={(e) => update({ priority: e.target.value })}>
          {["URGENT", "HIGH", "MEDIUM", "LOW"].map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
      </label>
      <label className="block text-xs text-slate-500">
        Category
        <select className={field} value={props.category} onChange={(e) => update({ category: e.target.value })}>
          {["BILLING", "TECHNICAL", "ACCOUNT", "FEATURE_REQUEST", "OTHER"].map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
      </label>
      <label className="block text-xs text-slate-500">
        Assignee
        <select className={field} value={props.assigneeId ?? ""} onChange={(e) => update({ assigneeId: e.target.value || null })}>
          <option value="">Unassigned</option>
          {props.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>
      <button
        onClick={async () => {
          await fetch(`/api/tickets/${props.ticketId}/triage`, { method: "POST" });
          router.refresh();
        }}
        className="w-full rounded-md border border-violet-300 px-3 py-1.5 text-sm text-violet-800 hover:bg-violet-50"
      >
        Re-run AI triage
      </button>
    </div>
  );
}

export function ReplyBox({ ticketId, suggestedReply, canReply }: { ticketId: string; suggestedReply: string | null; canReply: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<"AGENT_REPLY" | "INTERNAL_NOTE">(canReply ? "AGENT_REPLY" : "INTERNAL_NOTE");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    if (!body.trim()) return;
    setBusy(true);
    const res = await fetch(`/api/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, body }),
    });
    setBusy(false);
    if (res.ok) {
      setBody("");
      router.refresh();
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2 text-sm">
        {canReply && (
          <button onClick={() => setKind("AGENT_REPLY")} className={`rounded px-2 py-1 ${kind === "AGENT_REPLY" ? "bg-indigo-100 text-indigo-800" : "text-slate-600"}`}>
            Reply to customer
          </button>
        )}
        <button onClick={() => setKind("INTERNAL_NOTE")} className={`rounded px-2 py-1 ${kind === "INTERNAL_NOTE" ? "bg-amber-100 text-amber-800" : "text-slate-600"}`}>
          Internal note
        </button>
        {suggestedReply && kind === "AGENT_REPLY" && (
          <button onClick={() => setBody(suggestedReply)} className="ml-auto rounded border border-violet-300 px-2 py-1 text-xs text-violet-800 hover:bg-violet-50">
            Use AI suggestion
          </button>
        )}
      </div>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={5}
        placeholder={kind === "AGENT_REPLY" ? "Write a reply…" : "Write a note only your team can see…"}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <div className="mt-2 flex justify-end">
        <button disabled={busy || !body.trim()} onClick={send} className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
          {kind === "AGENT_REPLY" ? "Send reply" : "Add note"}
        </button>
      </div>
    </div>
  );
}
