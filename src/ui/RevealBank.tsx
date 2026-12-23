"use client";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/ui/forms";

export function RevealBank({ action }: { action: () => Promise<ActionResult> }) {
  const [r, setR] = useState<ActionResult>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      {!r?.data && <button type="button" className="btn btn-sm" disabled={pending} onClick={() => start(async () => setR(await action()))}>{pending ? "…" : "Show full bank details"}</button>}
      {r?.message && <p className={`text-[12.5px] mt-2 ${r.ok ? "text-ink-3" : "text-danger"}`}>{r.message}</p>}
      {r?.data && <dl className="text-[13px] mt-2 space-y-1">{Object.entries({ Bank: r.data.bankName, "Account name": r.data.accountName, "Account number": r.data.accountNumber, SWIFT: r.data.swift }).filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-ink-3">{k}</dt><dd className="num">{v}</dd></div>)}</dl>}
    </div>
  );
}
