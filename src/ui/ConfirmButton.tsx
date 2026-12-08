"use client";
import { useState, useTransition } from "react";
import type { ActionResult } from "./forms";

export function ActionButton({ label, confirm, action, className = "btn btn-sm" }: { label: string; confirm?: string; action: () => Promise<ActionResult>; className?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={className} disabled={pending} onClick={() => { if (!confirm || window.confirm(confirm)) start(async () => { const r = await action(); setMsg(r && !r.ok ? { ok: false, text: r.message ?? "Failed" } : null); }); }}>{pending ? "…" : label}</button>
      {msg && <span className="text-[12px] text-danger" role="alert">{msg.text}</span>}
    </span>
  );
}
