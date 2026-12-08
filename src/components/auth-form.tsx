"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function AuthForm({ mode, demoAccounts }: { mode: "login" | "register"; demoAccounts?: { label: string; email: string; password: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const res = await fetch(`/api/auth/${mode}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...fd, email, password }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.issues?.[0]?.message ?? data.error ?? "Something went wrong");
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  const input = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm";
  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="mb-6 flex items-center gap-2 text-lg font-semibold">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">OP</span>
        OpsPilot
      </div>
      <h1 className="text-xl font-semibold">{mode === "login" ? "Sign in" : "Create your workspace"}</h1>
      <p className="mb-5 text-sm text-slate-500">
        {mode === "login" ? "AI-assisted customer support and operations." : "You'll be the owner of a new organization."}
      </p>
      <form onSubmit={submit} className="space-y-3">
        {mode === "register" && (
          <>
            <input name="name" required placeholder="Your name" className={input} />
            <input name="organizationName" required placeholder="Company or team name" className={input} />
          </>
        )}
        <input name="email" type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
        <input name="password" type="password" required minLength={mode === "register" ? 8 : 1} placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="w-full rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create workspace"}
        </button>
      </form>
      {demoAccounts && demoAccounts.length > 0 && (
        <div className="mt-5 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <div className="mb-1 font-medium text-slate-700">Demo accounts (click to fill)</div>
          <ul className="space-y-1">
            {demoAccounts.map((a) => (
              <li key={a.email}>
                <button
                  type="button"
                  className="text-left text-indigo-700 hover:underline"
                  onClick={() => {
                    setEmail(a.email);
                    setPassword(a.password);
                  }}
                >
                  {a.label}: {a.email} / {a.password}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-5 text-center text-sm text-slate-500">
        {mode === "login" ? (
          <>New here? <Link href="/register" className="text-indigo-700 hover:underline">Create a workspace</Link></>
        ) : (
          <>Already have an account? <Link href="/login" className="text-indigo-700 hover:underline">Sign in</Link></>
        )}
      </p>
    </div>
  );
}
