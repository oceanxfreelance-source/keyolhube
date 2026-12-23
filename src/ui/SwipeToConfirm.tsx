"use client";
// Slide-to-confirm control for checking in and out. Drag the knob to the end (or press Enter/Space on
// it, for keyboard and screen-reader users) to run the action.
import { useRef, useState, useTransition } from "react";
import { ChevronsRight, Check, Loader2 } from "lucide-react";
import type { ActionResult } from "./forms";

export function SwipeToConfirm({ label, action, tone = "accent", disabled, disabledText }: { label: string; action: () => Promise<ActionResult>; tone?: "accent" | "neutral"; disabled?: boolean; disabledText?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState<{ start: number; max: number } | null>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const KNOB = 52;
  const run = () => start(async () => {
    const r = await action();
    setMsg(r ? { ok: r.ok, text: r.message ?? (r.ok ? "Done" : "Failed") } : null);
    if (!r?.ok) setX(0);
  });
  const done = msg?.ok;
  const max = () => (track.current?.clientWidth ?? 300) - KNOB - 8;
  const off = disabled || pending || done;
  return (
    <div>
      <div ref={track} className={`relative h-[60px] rounded-full select-none overflow-hidden touch-none ${off && !done ? "bg-surface-2" : tone === "accent" ? "bg-accent-soft" : "bg-surface-2"} ${done ? "bg-success-soft" : ""}`}>
        <div className="absolute inset-y-0 left-0 rounded-full bg-accent/15" style={{ width: x + KNOB + 4 }} />
        <span className={`absolute inset-0 flex items-center justify-center truncate ${done ? "pl-4 pr-16" : "pl-16 pr-4"} text-[14.5px] font-semibold pointer-events-none ${done ? "text-success" : disabled ? "text-ink-3" : "text-accent"}`} style={{ opacity: done ? 1 : Math.max(0.15, 1 - x / 160) }}>
          {done ? msg!.text : disabled ? disabledText ?? label : label}
        </span>
        <button type="button" aria-label={label} disabled={!!off}
          className={`absolute top-1 left-1 h-[52px] w-[52px] rounded-full flex items-center justify-center shadow-md text-white transition-[background] ${done ? "bg-success" : off ? "bg-ink-3" : "bg-accent cursor-grab active:cursor-grabbing"}`}
          style={{ transform: `translateX(${done ? max() : x}px)`, transition: drag ? "none" : "transform .25s ease" }}
          onPointerDown={(e) => { if (off) return; (e.target as HTMLElement).setPointerCapture(e.pointerId); setDrag({ start: e.clientX - x, max: max() }); setMsg(null); }}
          onPointerMove={(e) => { if (drag) setX(Math.min(drag.max, Math.max(0, e.clientX - drag.start))); }}
          onPointerUp={() => { if (!drag) return; const reached = x >= drag.max - 6; setDrag(null); if (reached) { setX(drag.max); run(); } else setX(0); }}
          onPointerCancel={() => { setDrag(null); setX(0); }}
          onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !off) { e.preventDefault(); setX(max()); run(); } }}>
          {pending ? <Loader2 size={22} className="animate-spin" /> : done ? <Check size={24} /> : <ChevronsRight size={24} />}
        </button>
      </div>
      {msg && !msg.ok && <p className="mt-2 text-[13px] text-danger" role="alert">{msg.text}</p>}
    </div>
  );
}
