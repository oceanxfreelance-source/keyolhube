import Link from "next/link";
import { ArrowRight, CalendarClock, CalendarDays, CalendarX2, Clock, Download, FileText, History, LogIn, LogOut, PartyPopper, Plane, QrCode, Sun, Timer, TrendingUp, Wallet, Wifi } from "lucide-react";
import { orgPage } from "@/lib/page";
import { fmt } from "@/lib/money";
import { leaveFormOptions } from "@/modules/hr/service";
import { myDay, type DayKind } from "@/modules/hr/me";
import { Avatar, Card, EmptyState, SectionHead } from "@/ui/core";
import { QuickButton } from "@/ui/shell/QuickSheets";
import { CountUp } from "@/ui/CountUp";

export const metadata = { title: "My day" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const KIND: Record<DayKind, { label: string; dot: string; chip: string }> = {
  present: { label: "Present", dot: "bg-success", chip: "bg-success-soft text-success" },
  late: { label: "Late", dot: "bg-warning", chip: "bg-warning-soft text-warning" },
  half_day: { label: "Half day", dot: "bg-warning", chip: "bg-warning-soft text-warning" },
  absent: { label: "Absent", dot: "bg-danger", chip: "bg-danger-soft text-danger" },
  missing: { label: "No check-out", dot: "bg-danger", chip: "bg-danger-soft text-danger" },
  off: { label: "Off", dot: "bg-ink-3", chip: "bg-surface-2 text-ink-2" },
  weekend: { label: "Day off", dot: "bg-line-strong", chip: "bg-surface-2 text-ink-2" },
  leave: { label: "On leave", dot: "bg-[#7c5cff]", chip: "bg-[#efeaff] text-[#5b3fd6]" },
  holiday: { label: "Holiday", dot: "bg-info", chip: "bg-info-soft text-info" },
  future: { label: "", dot: "bg-transparent", chip: "" },
  none: { label: "Not checked in", dot: "bg-line-strong", chip: "bg-surface-2 text-ink-2" },
};
const dlabel = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/** Semicircle gauge (original design): value 0-100. */
function Gauge({ value, label, sub, tone }: { value: number | null; label: string; sub: string; tone: string }) {
  const v = Math.max(0, Math.min(100, value ?? 0)), r = 46, c = Math.PI * r;
  return (
    <div className="text-center">
      <svg viewBox="0 0 120 70" className="w-full max-w-[150px] mx-auto" role="img" aria-label={`${label}: ${value == null ? "no data" : `${value}%`}`}>
        <path d="M14 62 A46 46 0 0 1 106 62" fill="none" className="stroke-surface-2" strokeWidth={11} strokeLinecap="round" />
        {v > 0 && <path d="M14 62 A46 46 0 0 1 106 62" fill="none" stroke={tone} strokeWidth={11} strokeLinecap="round" strokeDasharray={`${(c * v) / 100} ${c}`} className="draw" style={{ "--len": (c * v) / 100 } as React.CSSProperties} />}
        <text x="60" y="60" textAnchor="middle" className="fill-ink" fontSize="16" fontWeight="700">{value == null ? "—" : `${value}%`}</text>
      </svg>
      <div className="text-[12.5px] font-semibold -mt-1">{label}</div><div className="text-[11.5px] text-ink-3">{sub}</div>
    </div>
  );
}

export default async function MyDay({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`, cur = ctx.org.baseCurrency;
  const [d, opts] = await Promise.all([myDay(ctx), ctx.features.has("hr") ? leaveFormOptions(ctx) : null]);
  if (!d) return <Card><EmptyState title="Your user account is not linked to an employee record">Ask HR to link it, then this page shows your day, attendance, leave and payslips.</EmptyState></Card>;
  const t = d.todayInfo, att = ctx.features.has("attendance");
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: ctx.org.timeZone }).format(new Date()));
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const balances = (opts?.balances ?? []).filter((b) => b.remaining != null && (b.entitled > 0 || b.taken > 0)).slice(0, 4);
  const state = t.checkIn && !t.checkOut ? "in" : t.checkIn && t.checkOut ? "done" : "out";
  const offToday = !t.checkIn && (!!t.holiday || !!t.leave || t.shift === "off" || t.kind === "weekend");
  const status = t.holiday ? { icon: PartyPopper, title: t.holiday, sub: "Public holiday", tone: "from-[#1d4ed8] to-[#0ea5e9]" }
    : t.leave ? { icon: Plane, title: t.leave, sub: "You are on leave today", tone: "from-[#6d28d9] to-[#8b5cf6]" }
    : t.shift === "off" || (t.kind === "weekend" && !t.checkIn) ? { icon: Sun, title: "Day off", sub: "Enjoy your day", tone: "from-[#0f766e] to-[#14b8a6]" }
    : { icon: CalendarClock, title: t.shift && typeof t.shift === "object" ? `${t.shift.name} · ${t.shift.start}–${t.shift.end}` : "Working day", sub: state === "in" ? `Checked in at ${t.checkIn}` : state === "done" ? `Worked ${t.checkIn}–${t.checkOut}` : "Not checked in yet", tone: "from-[#0a2746] to-[#1e40af]" };
  const actions: [string, typeof Plane, string, string][] = [
    [`${base}/leave`, Plane, "Leave", "bg-[#efeaff] text-[#5b3fd6]"],
    ...(att ? [[`${base}/attendance?tab=corrections`, History, "Fix a time", "bg-warning-soft text-warning"] as [string, typeof Plane, string, string]] : []),
    ...(ctx.features.has("payroll") ? [[`${base}/payroll`, Wallet, "Payslips", "bg-success-soft text-success"] as [string, typeof Plane, string, string]] : []),
    [`${base}/employees/${d.me.id}`, FileText, "Letters", "bg-accent-soft text-accent"],
  ];
  return (
    <div className="max-w-[1100px] mx-auto">
      {/* Header */}
      <section className="bg-ocean rounded-3xl text-white p-4 sm:p-6 relative overflow-hidden rise sheen">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-40" />
        <div className="relative md:hidden flex items-end justify-between gap-3">
          <div><p className="text-[12.5px] text-white/65">{hello}</p><p className="text-[17px] font-semibold tracking-tight">{dlabel(d.today)}</p></div>
          {d.insights?.rate != null && <div className="text-right"><div className="text-[11px] text-white/55">Attendance this year</div><div className="text-[17px] font-semibold num"><CountUp value={d.insights.rate} decimals={1} suffix="%" /></div></div>}
        </div>
        <div className="relative max-md:hidden flex items-center gap-4">
          <div className="rounded-full ring-2 ring-white/30 shrink-0"><Avatar name={d.me.name} size={60} src={d.me.photo ? `/api/orgs/${ctx.org.slug}/files/${d.me.photo}` : null} /></div>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] text-white/65">{hello},</p>
            <h1 className="text-[21px] sm:text-[24px] font-semibold tracking-tight truncate">{d.me.preferred ?? d.me.name.split(" ")[0]}</h1>
            <p className="text-[12.5px] text-white/70 truncate">{[d.me.job, d.me.dept].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right shrink-0 max-sm:hidden"><div className="text-[11px] uppercase tracking-wider text-white/55">Employee no.</div><div className="font-semibold num">{d.me.no}</div></div>
        </div>
        {/* Week */}
        <ol className="relative mt-4 md:mt-5 grid grid-cols-7 gap-1.5" aria-label="This week">
          {d.week.map((w, wi) => { const k = KIND[w.kind], isToday = w.date === d.today; return (
            <li key={w.date} title={[dlabel(w.date), k.label, w.checkIn && `${w.checkIn}${w.checkOut ? `–${w.checkOut}` : ""}`, w.holiday, w.leave].filter(Boolean).join(" · ")}
              style={{ "--i": wi + 2 } as React.CSSProperties} className={`pop rounded-2xl py-2.5 text-center ${isToday ? "bg-white text-[#0a2746] shadow-lg" : "bg-white/8 text-white"}`}>
              <div className={`text-[10.5px] font-medium ${isToday ? "text-[#0a2746]/60" : "text-white/55"}`}>{DOW[new Date(`${w.date}T00:00:00Z`).getUTCDay()]}</div>
              <div className="text-[17px] font-semibold num leading-tight">{Number(w.date.slice(8))}</div>
              <span className={`mx-auto mt-1 block size-1.5 rounded-full ${k.dot} ${isToday ? "dot-live" : ""}`} />
            </li>); })}
        </ol>
      </section>

      <div className="grid lg:grid-cols-[1.1fr_1fr] gap-4 md:gap-5 mt-4 md:mt-5">
        <div className="space-y-4 md:space-y-5">
          {/* Today */}
          <section className={`rounded-3xl text-white p-5 bg-gradient-to-br ${status.tone} relative overflow-hidden rise sheen`} style={{ "--i": 2 } as React.CSSProperties}>
            <div aria-hidden className="orb absolute -right-10 -top-10 size-40 rounded-full bg-white/10" /><div aria-hidden className="orb absolute right-12 -bottom-14 size-32 rounded-full bg-white/5" style={{ animationDelay: "-4s" }} />
            <div className="relative flex items-start gap-3">
              <span className="size-11 rounded-xl bg-white/15 grid place-items-center shrink-0"><status.icon size={21} /></span>
              <div className="min-w-0"><div className="text-[12px] text-white/70">Today · {dlabel(d.today)}</div><div className="text-[18px] font-semibold leading-snug">{status.title}</div><div className="text-[13px] text-white/80">{status.sub}</div></div>
            </div>
            {att && !offToday && (
              <div className="relative mt-4 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-white/12 px-3 py-2.5"><div className="flex items-center gap-1.5 text-[11.5px] text-white/70"><LogIn size={13} /> Check in</div><div className="text-[20px] font-semibold num">{t.checkIn ?? "--:--"}</div></div>
                <div className="rounded-xl bg-white/12 px-3 py-2.5"><div className="flex items-center gap-1.5 text-[11.5px] text-white/70"><LogOut size={13} /> Check out</div><div className="text-[20px] font-semibold num">{t.checkOut ?? "--:--"}</div></div>
              </div>
            )}
            {att && state !== "done" && !offToday && (
              <Link href={`${base}/attendance`} className="press relative mt-3 flex items-center justify-center gap-2 h-12 rounded-xl bg-white text-[#0a2746] font-semibold text-[15px] hover:bg-white/90">
                <QrCode size={18} /> {state === "in" ? "Check out" : "Check in"}
              </Link>
            )}
          </section>

          {/* Quick actions */}
          <div className="grid grid-cols-4 gap-2.5">
            {actions.map(([href, Icon, label, tone], ai) => { const cls = "card press lift rise h-[86px] w-full flex flex-col items-center justify-center gap-2 text-center";
              const inner = <><span className={`size-10 rounded-xl grid place-items-center ${tone}`}><Icon size={19} /></span><span className="text-[12.5px] font-medium leading-none whitespace-nowrap">{label}</span></>;
              const sheet = label === "Leave" ? "leave" : label === "Fix a time" ? "fix" : null;
              return <div key={label} className="rise" style={{ "--i": ai + 3 } as React.CSSProperties}>{sheet ? <QuickButton sheet={sheet} className={cls.replace(" rise", "")}>{inner}</QuickButton> : <Link href={href} className={cls.replace(" rise", "")}>{inner}</Link>}</div>; })}
          </div>
          {(d.pending.leave > 0 || d.pending.fix > 0) && (
            <div className="card px-4 py-3 flex items-center gap-3 text-[13px]"><Timer size={17} className="text-warning shrink-0" />
              <span className="flex-1">Waiting for approval: {[d.pending.leave && `${d.pending.leave} leave request${d.pending.leave > 1 ? "s" : ""}`, d.pending.fix && `${d.pending.fix} time correction${d.pending.fix > 1 ? "s" : ""}`].filter(Boolean).join(" and ")}</span>
              <Link className="link text-[12.5px]" href={d.pending.leave ? `${base}/leave` : `${base}/attendance?tab=corrections`}>View</Link></div>
          )}

          {/* Recent activity */}
          {att && <section>
            <SectionHead title="Recent check-ins" count={d.logs.length} action={<Link className="link text-[13px] ml-1" href={`${base}/attendance`}>See all</Link>} />
            <div className="card overflow-hidden">
            {d.logs.length === 0 ? <EmptyState icon={<Clock size={20} />} title="No check-ins yet" /> : (
              <ul className="divide-y divide-line">{d.logs.map((l, i) => (
                <li key={i} className="rise grid grid-cols-[1fr_auto_36px] items-center gap-3 px-4 h-[64px]" style={{ "--i": i + 4 } as React.CSSProperties}>
                  <span className="min-w-0"><span className="block text-[15px] font-semibold num leading-tight">{l.time}</span><span className="block text-[12px] text-ink-3 truncate">{dlabel(l.date)}</span></span>
                  <span className="text-right leading-tight"><span className="block text-[13px] font-medium">{l.kind === "in" ? "Check in" : "Check out"}</span>
                    {l.method && <span className="inline-flex items-center gap-1 text-[11px] text-ink-3">{l.method === "qr" ? <QrCode size={11} /> : <Wifi size={11} />}{l.method === "qr" ? "QR code" : "Office Wi-Fi"}</span>}</span>
                  <span className={`size-9 rounded-xl grid place-items-center ${l.kind === "in" ? "bg-success-soft text-success" : "bg-accent-soft text-accent"}`}>{l.kind === "in" ? <LogIn size={16} /> : <LogOut size={16} />}</span>
                </li>))}</ul>)}
            </div>
          </section>}
        </div>

        <div className="space-y-4 md:space-y-5">
          {/* Leave balances */}
          {balances.length > 0 && <Card title="Leave left this year" actions={<Link className="link text-[13px]" href={`${base}/leave`}>Request</Link>}>
            <div className="grid grid-cols-2 gap-3">{balances.map((b) => { const total = Math.max(1, b.entitled + b.adjusted), pct = Math.max(0, Math.min(100, ((b.remaining ?? 0) / total) * 100)); return (
              <div key={b.typeId} className="rounded-xl border border-line p-3">
                <div className="text-[12px] text-ink-2 truncate">{b.name}</div>
                <div className="mt-0.5"><span className="text-[22px] font-semibold num"><CountUp value={b.remaining ?? 0} /></span><span className="text-[12px] text-ink-3"> / {total} days</span></div>
                <div className="mt-2 h-1.5 rounded-full bg-surface-2 overflow-hidden"><div className="grow-x h-full rounded-full bg-gradient-to-r from-[#2f7bff] to-[#14b8a6]" style={{ width: `${pct}%` }} /></div>
                {b.pending > 0 && <div className="text-[11px] text-warning mt-1">{b.pending} pending</div>}
              </div>); })}</div>
          </Card>}

          {/* Payslip */}
          {d.payslip && <Card title="Latest payslip" actions={<Link className="link text-[13px]" href={`${base}/payroll`}>All</Link>}>
            <div className="flex items-end justify-between gap-3">
              <div><div className="text-[12.5px] text-ink-3">{MON[Number(d.payslip.period.slice(5, 7)) - 1]} {d.payslip.period.slice(0, 4)} · net pay</div>
                <div className="text-[28px] font-semibold num tracking-tight"><span className="text-[14px] text-ink-3 font-medium mr-1">{cur}</span><CountUp value={Number(d.payslip.net)} decimals={2} /></div></div>
              <a className="btn btn-sm" href={`/api/orgs/${ctx.org.slug}/payslips/${d.payslip.id}`} target="_blank" rel="noreferrer"><Download size={14} /> PDF</a>
            </div>
            {Number(d.payslip.gross) > 0 && <div className="mt-3 flex h-2 rounded-full overflow-hidden bg-surface-2" title="Take-home pay and deductions as parts of earnings">
              <div className="grow-x bg-success" style={{ width: `${(Number(d.payslip.net) / Number(d.payslip.gross)) * 100}%` }} /><div className="grow-x bg-danger/70" style={{ width: `${(Number(d.payslip.deductions) / Number(d.payslip.gross)) * 100}%`, "--i": 3 } as React.CSSProperties} /></div>}
            <div className="mt-3 grid grid-cols-2 gap-2 text-[12.5px]">
              <div className="rounded-lg bg-success-soft text-success px-3 py-2"><div className="opacity-80">Earnings</div><div className="font-semibold num">{fmt(d.payslip.gross)}</div></div>
              <div className="rounded-lg bg-danger-soft text-danger px-3 py-2"><div className="opacity-80">Deductions</div><div className="font-semibold num">{fmt(d.payslip.deductions)}</div></div>
            </div>
          </Card>}

          {/* Insights */}
          {d.insights && <Card title="My attendance insights" description={`${d.today.slice(0, 4)} so far`}>
            <div className="grid grid-cols-2 gap-2">
              <Gauge value={d.insights.rate} label="Attendance" sub={`${d.insights.present} worked · ${d.insights.absent} absent`} tone="#2563eb" />
              <Gauge value={d.insights.onTime} label="On time" sub={`${d.insights.late} late`} tone="#14b8a6" />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-surface-2 py-2.5"><div className="text-[16px] font-semibold num">{d.insights.avgHours ?? "—"}<span className="text-[11px] text-ink-3 font-normal">{d.insights.avgHours != null ? " h" : ""}</span></div><div className="text-[11px] text-ink-3">Avg. hours</div></div>
              <div className="rounded-xl bg-surface-2 py-2.5"><div className="text-[16px] font-semibold num">{d.insights.avgIn ?? "—"}</div><div className="text-[11px] text-ink-3">Avg. arrival</div></div>
              <div className="rounded-xl bg-surface-2 py-2.5"><div className={`text-[16px] font-semibold num ${d.insights.missing ? "text-danger" : ""}`}>{d.insights.missing}</div><div className="text-[11px] text-ink-3">No check-out</div></div>
            </div>
            <div className="mt-5">
              <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2 mb-2"><TrendingUp size={14} /> Last 6 months</div>
              <div className="grid grid-cols-6 gap-2 items-end h-[92px]">{d.insights.months.map((mo, mi) => (
                <div key={mo.month} className="flex flex-col items-center gap-1 h-full justify-end" title={`${MON[Number(mo.month.slice(5)) - 1]}: ${mo.rate == null ? "no records" : `${mo.rate}% attendance, ${mo.late} late`}`}>
                  <span className="text-[10.5px] text-ink-3 num">{mo.rate == null ? "" : `${mo.rate}%`}</span>
                  <div className="w-full max-w-[26px] rounded-md bg-surface-2 flex-1 flex items-end overflow-hidden"><div className={`grow-y w-full rounded-md ${mo.rate != null && mo.rate < 80 ? "bg-gradient-to-t from-[#f59e0b] to-[#fbbf24]" : "bg-gradient-to-t from-[#2563eb] to-[#38bdf8]"}`} style={{ height: `${mo.rate ?? 0}%`, "--i": mi } as React.CSSProperties} /></div>
                  <span className="text-[10.5px] text-ink-3">{MON[Number(mo.month.slice(5)) - 1]}</span>
                </div>))}</div>
            </div>
          </Card>}

          <Link href={`${base}/attendance?tab=roster`} className="card card-hover px-5 py-4 flex items-center gap-3">
            <span className="size-10 rounded-xl bg-accent-soft text-accent grid place-items-center"><CalendarDays size={19} /></span>
            <span className="flex-1"><span className="block font-semibold text-[14px]">My shifts</span><span className="block text-[12px] text-ink-3">See your roster for the next two weeks</span></span><ArrowRight size={16} className="text-ink-3" />
          </Link>
          {t.kind === "absent" && <div className="card px-4 py-3 flex items-center gap-2 text-[13px]"><CalendarX2 size={16} className="text-danger" />No attendance today. If you were working, <Link className="link" href={`${base}/attendance?tab=corrections`}>ask for a correction</Link>.</div>}
        </div>
      </div>
    </div>
  );
}
