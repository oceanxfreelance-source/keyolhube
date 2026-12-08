"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";

export function AuthForm({ mode, defaultEmail }: { mode: "sign-in" | "sign-up"; defaultEmail?: string }) {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Enabled only once the page is interactive, so an early click never submits the form natively.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/start";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") ?? "").trim(), password = String(fd.get("password") ?? ""), name = String(fd.get("name") ?? "").trim();
    if (mode === "sign-up" && name.length < 2) return setError("Please enter your full name.");
    if (password.length < 10) return setError("Passwords are at least 10 characters.");
    setBusy(true);
    const r = mode === "sign-up" ? await authClient.signUp.email({ email, password, name }) : await authClient.signIn.email({ email, password });
    setBusy(false);
    if (r.error) {
      const m = r.error.status === 429 ? "Too many attempts. Please wait a minute and try again." : r.error.message || "Could not sign in.";
      return setError(mode === "sign-in" && r.error.status === 401 ? "Incorrect email or password." : m);
    }
    router.replace(safeNext);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4" method="post" noValidate data-ready={ready ? "true" : "false"}>
      {mode === "sign-up" && (
        <div><label className="label" htmlFor="name">Full name</label><input id="name" name="name" autoComplete="name" className="input h-10" required /></div>
      )}
      <div><label className="label" htmlFor="email">Work email</label><input id="email" name="email" type="email" autoComplete="email" className="input h-10" defaultValue={defaultEmail} required /></div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete={mode === "sign-up" ? "new-password" : "current-password"} className="input h-10" minLength={10} required />
        {mode === "sign-up" && <p className="hint">At least 10 characters. A short sentence works well.</p>}
      </div>
      {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
      <button className="btn btn-primary w-full h-10" disabled={busy || !ready}>{busy ? "Please wait…" : mode === "sign-up" ? "Create account" : "Sign in"}</button>
    </form>
  );
}
