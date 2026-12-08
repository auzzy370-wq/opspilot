"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function NewTicketButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const res = await fetch("/api/tickets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.fromEntries(fd)),
    });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not create ticket");
      return;
    }
    const ticket = await res.json();
    setOpen(false);
    router.push(`/tickets/${ticket.id}`);
    router.refresh();
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700">
        New ticket
      </button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={() => setOpen(false)}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="w-full max-w-lg space-y-3 rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold">New ticket</h2>
            <input name="subject" required placeholder="Subject" className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-3">
              <input name="customerName" placeholder="Customer name" className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
              <input name="customerEmail" type="email" required placeholder="Customer email" className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <textarea name="body" required rows={5} placeholder="Describe the issue" className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <select name="priority" defaultValue="MEDIUM" className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {["LOW", "MEDIUM", "HIGH", "URGENT"].map((p) => <option key={p}>{p}</option>)}
            </select>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-md border px-3 py-2 text-sm">Cancel</button>
              <button disabled={busy} className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
                {busy ? "Creating…" : "Create ticket"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
