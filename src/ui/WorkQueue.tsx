// The HR work queue on the overview: every kind of item waiting on this person, with counts, how long
// the oldest has waited, and the latest items one click away. Includes documents that need renewing.
import Link from "next/link";
import { ArrowRight, CheckCheck, Clock3, DoorOpen, HandCoins, CheckSquare, FileSignature, FileWarning, History, Receipt, Wallet, type LucideIcon } from "lucide-react";
import type { Queue, QueueItem } from "@/modules/hr/workqueue";
import { Avatar, cx } from "./core";

const META: Record<Queue["key"] | "documents", { icon: LucideIcon; tone: string; bar: string }> = {
  leave: { icon: CheckSquare, tone: "bg-[#efeaff] text-[#5b3fd6]", bar: "#7c5cf0" },
  letters: { icon: FileSignature, tone: "bg-accent-soft text-accent", bar: "#2563eb" },
  overtime: { icon: Clock3, tone: "bg-[#fff1e6] text-[#c2410c]", bar: "#f97316" },
  advances: { icon: HandCoins, tone: "bg-[#ecfdf3] text-[#047857]", bar: "#059669" },
  leaving: { icon: DoorOpen, tone: "bg-[#fde8ef] text-[#be185d]", bar: "#db2777" },
  corrections: { icon: History, tone: "bg-warning-soft text-warning", bar: "#f59e0b" },
  payroll: { icon: Wallet, tone: "bg-success-soft text-success", bar: "#10b981" },
  settlements: { icon: Receipt, tone: "bg-[#e6f6f3] text-[#0f766e]", bar: "#14b8a6" },
  documents: { icon: FileWarning, tone: "bg-danger-soft text-danger", bar: "#ef4444" },
};
function waited(d: Date | null) {
  if (!d) return null;
  const days = Math.floor((Date.now() - +d) / 864e5);
  return days <= 0 ? "today" : days === 1 ? "1 day" : `${days} days`;
}

export function WorkQueue({ queues, documents }: { queues: Queue[]; documents?: { count: number; overdue: number; href: string; items: QueueItem[] } }) {
  const all = [...queues, ...(documents ? [{ key: "documents" as const, label: "Documents to renew", count: documents.count, href: documents.href, oldest: null, items: documents.items }] : [])];
  if (!all.length) return null;
  const total = all.reduce((t, q) => t + q.count, 0);
  const latest = all.flatMap((q) => q.items.map((i) => ({ ...i, key: q.key }))).slice(0, 8);
  return (
    <section className="card mb-6 overflow-hidden rise" aria-label="HR work queue">
      <div className="flex items-center gap-3 px-5 pt-4 pb-3 border-b border-line">
        <span aria-hidden className="h-4 w-[3px] rounded-full bg-accent" />
        <h2 className="font-semibold text-[15px] flex-1">Work queue</h2>
        <span className={cx("text-[12.5px] font-medium px-2.5 h-6 rounded-full inline-flex items-center", total ? "bg-warning-soft text-warning" : "bg-success-soft text-success")}>{total ? `${total} waiting on you` : "All caught up"}</span>
      </div>
      <div className="grid lg:grid-cols-[1fr_minmax(0,420px)]">
        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-line">
          {all.map((q, i) => { const m = META[q.key]; const w = waited(q.oldest); return (
            <li key={q.key} className="bg-surface">
              <Link href={q.href} className="group block p-4 h-full hover:bg-surface-2/60 transition-colors press">
                <div className="flex items-center justify-between"><span className={cx("size-9 rounded-xl grid place-items-center", m.tone)}><m.icon size={18} /></span>
                  <ArrowRight size={15} className="text-ink-3 opacity-0 group-hover:opacity-100 transition-opacity" /></div>
                <div className="mt-3 text-[26px] font-semibold num leading-none pop" style={{ "--i": i + 1 } as React.CSSProperties}>{q.count}</div>
                <div className="text-[13px] font-medium mt-1">{q.label}</div>
                <div className={cx("text-[11.5px] mt-0.5", q.count === 0 ? "text-success" : q.key === "documents" && documents?.overdue ? "text-danger" : "text-ink-3")}>
                  {q.count === 0 ? "Nothing waiting" : q.key === "documents" ? (documents?.overdue ? `${documents.overdue} already expired` : "In the next 60 days") : w ? `Oldest waiting ${w}` : "To do"}</div>
                <div className="mt-2.5 h-1 rounded-full bg-surface-2 overflow-hidden"><div className="grow-x h-full rounded-full" style={{ width: `${total ? Math.max(q.count ? 8 : 0, (q.count / total) * 100) : 0}%`, background: m.bar, "--i": i } as React.CSSProperties} /></div>
              </Link>
            </li>); })}
        </ul>
        <div className="border-t lg:border-t-0 lg:border-l border-line">
          <div className="px-4 pt-3 pb-1 text-[12px] font-medium text-ink-3 uppercase tracking-wide">Next up</div>
          {latest.length === 0 ? <div className="px-4 pb-6 pt-4 flex items-center gap-2 text-[13.5px] text-success"><CheckCheck size={18} /> Nothing waiting. Well done.</div>
            : <ul className="pb-2">{latest.map((it, i) => { const m = META[it.key]; return (
              <li key={`${it.key}-${it.id}`} className="rise" style={{ "--i": i + 2 } as React.CSSProperties}>
                <Link href={it.href} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2/60">
                  {it.key === "payroll" ? <span className={cx("size-8 rounded-full grid place-items-center shrink-0", m.tone)}><m.icon size={15} /></span> : <Avatar name={it.name} size={32} />}
                  <span className="flex-1 min-w-0"><span className="block text-[13.5px] font-medium truncate">{it.name}</span><span className="block text-[12px] text-ink-3 truncate">{it.what}</span></span>
                  <span className={cx("size-2 rounded-full shrink-0")} style={{ background: m.bar }} />
                </Link>
              </li>); })}</ul>}
        </div>
      </div>
    </section>
  );
}
