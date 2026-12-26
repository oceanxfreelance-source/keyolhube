"use client";
// The two things employees do every week, in one tap from anywhere: request leave and fix a forgotten
// or wrong check-in. Opened with window events ("quick-leave", "quick-fix") from Home, the quick-action
// button and the Leave and Attendance pages. Same server actions and rules as the full forms.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, CircleAlert, FileText, History, Loader2, Plane, X } from "lucide-react";
import { countLeaveDays } from "@/modules/hr/days";
import { requestLeaveAction } from "@/app/o/[org]/leave/actions";
import { requestAmendmentAction } from "@/app/o/[org]/attendance/actions";
import type { ActionResult } from "../forms";
import { cx } from "../core";

type LeaveType = { id: string; name: string; document: boolean; remaining: number | null; pending: number; eligible: boolean; reason: string | null };
type Opts = { today: string; types: LeaveType[]; holidays: { date: string; name: string }[]; approver: string };
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nice = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const nextWorking = (d: string, hol: Set<string>) => { let x = d; for (let i = 0; i < 10 && countLeaveDays(x, x, hol) === 0; i++) x = addDays(x, 1); return x; };

function Sheet({ title, icon, onClose, children }: { title: string; icon: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); document.addEventListener("keydown", k); document.body.style.overflow = "hidden"; return () => { document.removeEventListener("keydown", k); document.body.style.overflow = ""; }; }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end md:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" tabIndex={-1} className="absolute inset-0 bg-[#06162b]/55" aria-label="Close" onClick={onClose} />
      <div className="relative w-full md:max-w-[480px] max-h-[92dvh] overflow-y-auto bg-surface rounded-t-3xl md:rounded-3xl shadow-2xl animate-in pb-[env(safe-area-inset-bottom)]">
        <div className="sticky top-0 z-10 bg-surface px-5 pt-3 pb-3 border-b border-line">
          <div className="md:hidden mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong" />
          <div className="flex items-center gap-3"><span className="size-9 rounded-xl grid place-items-center bg-accent-soft text-accent">{icon}</span>
            <h2 className="flex-1 font-semibold text-[16px]">{title}</h2>
            <button type="button" className="size-9 rounded-xl grid place-items-center bg-surface-2 text-ink-2" aria-label="Close" onClick={onClose}><X size={18} /></button></div>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function Done({ text, onClose, link }: { text: string; onClose: () => void; link?: [string, string] }) {
  return (
    <div className="text-center py-6">
      <span className="mx-auto size-16 rounded-full bg-success-soft text-success grid place-items-center"><Check size={30} strokeWidth={2.5} /></span>
      <p className="mt-4 font-semibold text-[17px]">Sent</p><p className="mt-1 text-[13.5px] text-ink-2">{text}</p>
      <div className="mt-6 grid gap-2">
        <button type="button" className="btn btn-primary h-12 justify-center text-[15px]" onClick={onClose}>Done</button>
        {link && <Link href={link[0]} onClick={onClose} className="btn h-11 justify-center">{link[1]}</Link>}
      </div>
    </div>
  );
}

const chip = (on: boolean) => cx("h-10 px-4 rounded-xl border text-[13.5px] font-medium whitespace-nowrap transition-colors", on ? "bg-accent text-white border-accent" : "bg-surface border-line text-ink hover:bg-surface-2");
const label = "block text-[12.5px] font-semibold text-ink-2 mb-2";
const input = "input h-12 text-[15px]";

function LeaveSheet({ slug, base, onClose }: { slug: string; base: string; onClose: () => void }) {
  const router = useRouter();
  const [opts, setOpts] = useState<Opts | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [type, setType] = useState<string>("");
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [half, setHalf] = useState(false);
  const [when, setWhen] = useState<"today" | "tomorrow" | "pick">("tomorrow");
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(requestLeaveAction.bind(null, slug), null);
  useEffect(() => {
    fetch(`/api/orgs/${slug}/leave/quick`).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Could not load your leave."); return j as Opts; })
      .then((o) => { setOpts(o); const hol = new Set(o.holidays.map((h) => h.date)); const t = nextWorking(addDays(o.today, 1), hol); setFrom(t); setTo(t); setType(o.types.find((x) => x.eligible && x.remaining !== 0)?.id ?? ""); })
      .catch((e: Error) => setErr(e.message));
  }, [slug]);
  useEffect(() => { if (state?.ok) router.refresh(); }, [state, router]);
  const hol = useMemo(() => new Set(opts?.holidays.map((h) => h.date) ?? []), [opts]);
  const days = from && to ? countLeaveDays(from, to < from ? from : to, hol, half && from === to) : 0;
  const sel = opts?.types.find((t) => t.id === type);
  const over = sel?.remaining != null && days > sel.remaining;
  const holIn = opts?.holidays.filter((h) => from && h.date >= from && h.date <= (to < from ? from : to)) ?? [];
  const pick = (w: typeof when) => { if (!opts) return; setWhen(w); if (w === "pick") return; const d = w === "today" ? opts.today : nextWorking(addDays(opts.today, 1), hol); setFrom(d); setTo(d); };
  if (state?.ok) return <Done text={`Your request for ${days} day${days === 1 ? "" : "s"} of ${sel?.name.toLowerCase() ?? "leave"} went to ${opts?.approver ?? "your approver"}. You'll get a notification when it's decided.`} onClose={onClose} link={[`${base}/leave`, "See my requests"]} />;
  if (err) return <p className="flex items-start gap-2 text-[14px] text-danger"><CircleAlert size={18} className="shrink-0 mt-0.5" />{err}</p>;
  if (!opts) return <div className="py-10 grid place-items-center text-ink-3"><Loader2 className="animate-spin" /></div>;
  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="leaveTypeId" value={type} /><input type="hidden" name="startDate" value={from} /><input type="hidden" name="endDate" value={to < from ? from : to} />
      {half && from === to && <input type="hidden" name="halfDay" value="on" />}
      <div>
        <span className={label}>Type of leave</span>
        <div className="grid grid-cols-2 gap-2">{opts.types.map((t) => { const off = !t.eligible || t.remaining === 0, on = type === t.id; return (
          <button key={t.id} type="button" disabled={off} onClick={() => setType(t.id)} aria-pressed={on}
            className={cx("text-left rounded-2xl border p-3 transition-colors min-h-[72px]", on ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line hover:bg-surface-2", off && "opacity-45 cursor-not-allowed")}>
            <span className="block text-[13.5px] font-semibold leading-tight">{t.name}</span>
            <span className={cx("block text-[12px] mt-1", on ? "text-accent" : "text-ink-3")}>{!t.eligible ? (t.reason ?? "Not available yet") : t.remaining == null ? "No limit" : `${t.remaining} day${t.remaining === 1 ? "" : "s"} left`}</span>
          </button>); })}</div>
        {sel?.document && <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-warning"><FileText size={14} /> A certificate is needed for this leave. Give it to HR.</p>}
      </div>
      <div>
        <span className={label}>When</span>
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1">
          <button type="button" className={chip(when === "today")} onClick={() => pick("today")}>Today</button>
          <button type="button" className={chip(when === "tomorrow")} onClick={() => pick("tomorrow")}>Next working day</button>
          <button type="button" className={chip(when === "pick")} onClick={() => pick("pick")}><CalendarDays size={15} className="inline -mt-0.5 mr-1" />Choose dates</button>
        </div>
        {when === "pick" ? (
          <div className="grid grid-cols-2 gap-2.5 mt-3">
            <label><span className="block text-[12px] text-ink-3 mb-1">First day</span><input type="date" className={input} value={from} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} required /></label>
            <label><span className="block text-[12px] text-ink-3 mb-1">Last day</span><input type="date" className={input} value={to} min={from} onChange={(e) => setTo(e.target.value)} required /></label>
          </div>
        ) : <p className="mt-2.5 text-[14px] font-medium">{nice(from)}</p>}
        {from === (to < from ? from : to) && days > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-2 p-1 rounded-xl bg-surface-2" role="radiogroup" aria-label="Length">
            {[[false, "Full day"], [true, "Half day"]].map(([v, l]) => <button key={String(v)} type="button" role="radio" aria-checked={half === v} onClick={() => setHalf(v as boolean)} className={cx("h-10 rounded-lg text-[13.5px] font-medium", half === v ? "bg-surface shadow-sm text-ink" : "text-ink-2")}>{l as string}</button>)}
          </div>
        )}
      </div>
      <div className={cx("rounded-2xl px-4 py-3 flex items-center gap-3", days === 0 || over ? "bg-danger-soft text-danger" : "bg-surface-2")}>
        <span className="text-[26px] font-semibold num leading-none">{days}</span>
        <span className="text-[13px] leading-snug">{days === 0 ? "No working days in those dates (weekends and public holidays don't count)." : `working day${days === 1 ? "" : "s"}${over ? `, more than the ${sel!.remaining} you have left` : sel?.remaining != null ? `. ${sel.remaining - days} left after this` : ""}`}
          {holIn.length > 0 && days > 0 && <span className="block text-[12px] text-ink-3">{holIn.map((h) => h.name).join(", ")} not counted</span>}</span>
      </div>
      <label className="block"><span className={label}>Note for your approver <span className="font-normal text-ink-3">(optional)</span></span>
        <textarea name="reason" rows={2} className="input py-2.5 text-[15px]" placeholder="e.g. Family wedding in Addu" maxLength={1000} /></label>
      {state && !state.ok && <p className="flex items-start gap-2 text-[13.5px] text-danger"><CircleAlert size={16} className="shrink-0 mt-0.5" />{state.message}</p>}
      <div className="sticky bottom-0 -mx-5 -mb-5 px-5 pt-3 pb-4 bg-surface border-t border-line">
        <button type="submit" disabled={pending || !type || days === 0 || over} className="btn btn-primary w-full h-12 justify-center text-[15px] disabled:opacity-50">
          {pending ? <Loader2 size={18} className="animate-spin" /> : <Plane size={17} />} Send request{days > 0 ? ` · ${days} day${days === 1 ? "" : "s"}` : ""}
        </button>
        <p className="text-center text-[12px] text-ink-3 mt-2">Goes to {opts.approver} for approval</p>
      </div>
    </form>
  );
}

function FixSheet({ slug, base, today, onClose }: { slug: string; base: string; today: string; onClose: () => void }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(requestAmendmentAction.bind(null, slug), null);
  const [day, setDay] = useState(today);
  const [which, setWhich] = useState<"in" | "out" | "both">("in");
  useEffect(() => { if (state?.ok) router.refresh(); }, [state, router]);
  if (state?.ok) return <Done text="Your correction went for approval. Your attendance updates once it's approved." onClose={onClose} link={[`${base}/attendance?tab=corrections`, "See my corrections"]} />;
  const yest = addDays(today, -1);
  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="workDate" value={day} />
      <div>
        <span className={label}>Which day</span>
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1">
          <button type="button" className={chip(day === today)} onClick={() => setDay(today)}>Today</button>
          <button type="button" className={chip(day === yest)} onClick={() => setDay(yest)}>Yesterday</button>
          <input type="date" aria-label="Another day" max={today} value={day !== today && day !== yest ? day : ""} onChange={(e) => e.target.value && setDay(e.target.value)} className={cx("input h-10 w-[150px] text-[13.5px]", day !== today && day !== yest && "border-accent ring-1 ring-accent")} />
        </div>
        <p className="mt-2 text-[13.5px] font-medium">{nice(day)}</p>
      </div>
      <div>
        <span className={label}>What needs fixing</span>
        <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-surface-2" role="radiogroup" aria-label="What needs fixing">
          {([["in", "Check-in"], ["out", "Check-out"], ["both", "Both"]] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={which === v} onClick={() => setWhich(v)} className={cx("h-10 rounded-lg text-[13.5px] font-medium", which === v ? "bg-surface shadow-sm text-ink" : "text-ink-2")}>{l}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-2.5 mt-3">
          {which !== "out" && <label className={which === "in" ? "col-span-2" : ""}><span className="block text-[12px] text-ink-3 mb-1">Correct check-in</span><input type="time" name="checkIn" className={input} defaultValue="08:00" required /></label>}
          {which !== "in" && <label className={which === "out" ? "col-span-2" : ""}><span className="block text-[12px] text-ink-3 mb-1">Correct check-out</span><input type="time" name="checkOut" className={input} defaultValue="14:00" required /></label>}
        </div>
      </div>
      <div>
        <span className={label}>Reason</span>
        <div className="flex flex-wrap gap-2 mb-2">{["Forgot to check in", "Forgot to check out", "Phone battery died", "On official duty"].map((r) => (
          <button key={r} type="button" className="h-8 px-3 rounded-full bg-surface-2 text-[12.5px] text-ink-2 hover:text-ink" onClick={(e) => { const t = (e.currentTarget.closest("form") as HTMLFormElement).elements.namedItem("reason") as HTMLTextAreaElement; t.value = r; t.focus(); }}>{r}</button>))}</div>
        <textarea name="reason" rows={2} className="input py-2.5 text-[15px]" placeholder="Say what happened" required minLength={3} maxLength={500} />
      </div>
      {state && !state.ok && <p className="flex items-start gap-2 text-[13.5px] text-danger"><CircleAlert size={16} className="shrink-0 mt-0.5" />{state.message}</p>}
      <div className="sticky bottom-0 -mx-5 -mb-5 px-5 pt-3 pb-4 bg-surface border-t border-line">
        <button type="submit" disabled={pending} className="btn btn-primary w-full h-12 justify-center text-[15px]">{pending ? <Loader2 size={18} className="animate-spin" /> : <History size={17} />} Send correction</button>
      </div>
    </form>
  );
}

export function QuickSheets({ slug, base, today }: { slug: string; base: string; today: string }) {
  const [open, setOpen] = useState<"leave" | "fix" | null>(null);
  useEffect(() => {
    const l = () => setOpen("leave"), f = () => setOpen("fix");
    window.addEventListener("quick-leave", l); window.addEventListener("quick-fix", f);
    const q = new URLSearchParams(window.location.search).get("quick"); if (q === "leave" || q === "fix") setOpen(q);
    return () => { window.removeEventListener("quick-leave", l); window.removeEventListener("quick-fix", f); };
  }, []);
  const close = () => setOpen(null);
  if (open === "leave") return <Sheet title="Request leave" icon={<Plane size={18} />} onClose={close}><LeaveSheet slug={slug} base={base} onClose={close} /></Sheet>;
  if (open === "fix") return <Sheet title="Fix a check-in time" icon={<History size={18} />} onClose={close}><FixSheet slug={slug} base={base} today={today} onClose={close} /></Sheet>;
  return null;
}

/** A button that opens one of the quick panels. */
export function QuickButton({ sheet, className, children, ariaLabel }: { sheet: "leave" | "fix"; className?: string; children: React.ReactNode; ariaLabel?: string }) {
  return <button type="button" aria-label={ariaLabel} className={className} onClick={() => window.dispatchEvent(new Event(sheet === "leave" ? "quick-leave" : "quick-fix"))}>{children}</button>;
}
