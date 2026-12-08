"use client";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/ui/forms";

export function AcceptButton({ action }: { action: () => Promise<ActionResult> }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <button className="btn btn-primary w-full h-10" disabled={pending} onClick={() => start(async () => { const r = await action(); if (r && !r.ok) setErr(r.message ?? "Could not accept."); })}>{pending ? "Joining…" : "Accept invitation"}</button>
      {err && <p className="text-[13px] text-danger mt-3" role="alert">{err}</p>}
    </div>
  );
}
