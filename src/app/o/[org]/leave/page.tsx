import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, FileSpreadsheet, Plus } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { supervisorInfo, LEAVE_STATUS_LABEL, leaveBalanceReport, leaveCalendar, leaveFormOptions, listLeave, todayIn, type LeaveRow } from "@/modules/hr/service";
import { WEEKEND } from "@/modules/hr/days";
import { ActionButton } from "@/ui/ConfirmButton";
import { Card, cx, EmptyState, formatDate, Notice, PageHeader, SectionHead, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { QuickButton } from "@/ui/shell/QuickSheets";
import { CountUp } from "@/ui/CountUp";
import { cancelLeaveAction, decideLeaveAction, requestLeaveAction } from "./actions";

export const metadata = { title: "Leave" };
const leaveTone = (s: string) => (s === "approved" ? "approved" : s === "pending" ? "pending" : s === "rejected" ? "rejected" : "cancelled");

function LeaveTable({ rows, slug, base, tz, showEmployee, decide }: { rows: LeaveRow[]; slug: string; base: string; tz: string; showEmployee: boolean; decide?: boolean }) {
  if (rows.length === 0) return <EmptyState icon={<CalendarDays size={20} />} title={decide ? "Nothing waiting for you" : "No leave here"} />;
  return (
    <>
    {/* Phones: one card per request, with the decision buttons underneath. */}
    <ul className="sm:hidden divide-y divide-line">{rows.map((l) => (
      <li key={l.id} className="px-4 py-3.5 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">{showEmployee && <Link className="link font-medium block" href={`${base}/employees/${l.employeeId}`}>{l.employee}</Link>}
            <div className={showEmployee ? "text-[13px] text-ink-2" : "font-medium"}>{l.type} · <span className="num">{Number(l.days)} day{Number(l.days) === 1 ? "" : "s"}</span></div>
            <div className="text-[12.5px] text-ink-3">{formatDate(l.startDate, tz)}{l.endDate !== l.startDate && <> – {formatDate(l.endDate, tz)}</>}</div></div>
          <StatusBadge status={leaveTone(l.status)} label={LEAVE_STATUS_LABEL[l.status]} />
        </div>
        {l.reason && <p className="text-[12.5px] text-ink-2">“{l.reason}”</p>}
        {(l.waitingFor || l.decidedBy) && <p className="text-[11.5px] text-ink-3">{l.waitingFor ? `Waiting for ${l.waitingFor}` : `by ${l.decidedBy}`}</p>}
        {l.decisionNote && l.status === "rejected" && <p className="text-[11.5px] text-danger">{l.decisionNote}</p>}
        {l.canDecide && <div className="space-y-2 pt-1">
          <GenericForm idPrefix={`apm-${l.id.slice(0, 6)}`} cols={1} action={decideLeaveAction.bind(null, slug, l.id)} submit="Approve" fields={[{ name: "decision", type: "hidden", value: "approve" }]} />
          <details><summary className="cursor-pointer text-[13px] link">Reject…</summary><div className="mt-2"><GenericForm idPrefix={`rjm-${l.id.slice(0, 6)}`} cols={1} danger action={decideLeaveAction.bind(null, slug, l.id)} submit="Reject" fields={[{ name: "decision", type: "hidden", value: "reject" }, { name: "note", label: "Reason" }]} /></div></details>
        </div>}
        {!l.canDecide && l.canCancel && <ActionButton label="Cancel" confirm="Cancel this leave?" action={cancelLeaveAction.bind(null, slug, l.id)} />}
      </li>))}</ul>
    <div className="max-sm:hidden overflow-x-auto"><table className="table"><thead><tr>{showEmployee && <th>Employee</th>}<th>Type</th><th>From</th><th>To</th><th className="text-right">Days</th><th>Status</th><th></th></tr></thead>
      <tbody>{rows.map((l) => (
        <tr key={l.id} className="align-top">
          {showEmployee && <td><Link className="link font-medium" href={`${base}/employees/${l.employeeId}`}>{l.employee}</Link><div className="text-[11.5px] text-ink-3 num">{l.employeeNo}</div></td>}
          <td>{l.type}{l.reason && <div className="text-[12px] text-ink-3 max-w-xs">{l.reason}</div>}</td><td>{formatDate(l.startDate, tz)}</td><td>{formatDate(l.endDate, tz)}</td><td className="text-right num">{Number(l.days)}</td>
          <td><StatusBadge status={leaveTone(l.status)} label={LEAVE_STATUS_LABEL[l.status]} />{l.decidedBy && <div className="text-[11.5px] text-ink-3 mt-1">by {l.decidedBy}</div>}{l.waitingFor && <div className="text-[11.5px] text-ink-3 mt-1">Waiting for {l.waitingFor}</div>}{l.decisionNote && l.status === "rejected" && <div className="text-[11.5px] text-danger mt-0.5 max-w-xs">{l.decisionNote}</div>}</td>
          <td className="min-w-[220px]">
            {l.canDecide && <div className="space-y-2">
              <GenericForm idPrefix={`ap-${l.id.slice(0, 6)}`} cols={1} action={decideLeaveAction.bind(null, slug, l.id)} submit="Approve" fields={[{ name: "decision", type: "hidden", value: "approve" }]} />
              <details><summary className="cursor-pointer text-[12.5px] link">Reject…</summary><div className="mt-2"><GenericForm idPrefix={`rj-${l.id.slice(0, 6)}`} cols={1} danger action={decideLeaveAction.bind(null, slug, l.id)} submit="Reject" fields={[{ name: "decision", type: "hidden", value: "reject" }, { name: "note", label: "Reason" }]} /></div></details>
            </div>}
            {!l.canDecide && l.canCancel && <ActionButton label="Cancel" confirm="Cancel this leave?" action={cancelLeaveAction.bind(null, slug, l.id)} />}
          </td>
        </tr>))}</tbody></table></div>
    </>
  );
}

function Calendar({ cal, base, tz }: { cal: Awaited<ReturnType<typeof leaveCalendar>>; base: string; tz: string }) {
  const first = new Date(`${cal.start}T00:00:00Z`), last = new Date(`${cal.end}T00:00:00Z`);
  const days: string[] = []; for (const d = new Date(first); d <= last; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const lead = first.getUTCDay();
  const hol = new Map(cal.holidays.map((h) => [h.holidayDate, h.name]));
  const prev = new Date(first); prev.setUTCMonth(prev.getUTCMonth() - 1);
  const next = new Date(first); next.setUTCMonth(next.getUTCMonth() + 1);
  const today = todayIn(tz);
  return (
    <Card title={new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)} description="Approved leave, with pending requests in lighter colour. Friday and Saturday are the weekend."
      actions={<div className="flex gap-1"><Link className="btn btn-sm" aria-label="Previous month" href={`${base}/leave?tab=calendar&month=${prev.toISOString().slice(0, 7)}`}><ChevronLeft size={15} /></Link><Link className="btn btn-sm" aria-label="Next month" href={`${base}/leave?tab=calendar&month=${next.toISOString().slice(0, 7)}`}><ChevronRight size={15} /></Link></div>}>
      <div className="grid grid-cols-7 gap-px rounded-lg overflow-hidden border border-line bg-line text-[12px]">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="bg-surface-2 px-2 py-1.5 font-semibold text-ink-2">{d}</div>)}
        {Array.from({ length: lead }).map((_, i) => <div key={`l${i}`} className="bg-surface min-h-[86px]" />)}
        {days.map((d) => {
          const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
          const off = cal.rows.filter((r) => r.start <= d && r.end >= d);
          return (
            <div key={d} className={cx("min-h-[86px] p-1.5", WEEKEND.includes(wd) || hol.has(d) ? "bg-surface-2" : "bg-surface")}>
              <div className={cx("text-[11.5px] font-semibold mb-1", d === today ? "text-accent" : "text-ink-3")}>{Number(d.slice(8))}{hol.has(d) && <span className="ml-1 font-normal text-teal">{hol.get(d)}</span>}</div>
              {!WEEKEND.includes(wd) && !hol.has(d) && off.slice(0, 3).map((r) => <Link key={r.id} href={`${base}/employees/${r.employeeId}`} title={`${r.name} · ${r.type}${r.status === "pending" ? " (pending)" : ""}`} className={cx("block truncate rounded px-1.5 py-0.5 mb-0.5 text-[11px]", r.status === "approved" ? "bg-accent-soft text-accent" : "bg-surface-2 text-ink-3 border border-dashed border-line-strong")}>{r.name.split(" ")[0]} · {r.type}</Link>)}
              {off.length > 3 && !WEEKEND.includes(wd) && <div className="text-[10.5px] text-ink-3">+{off.length - 3} more</div>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export default async function Leave({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ tab?: string; status?: string; month?: string }> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Leave" description="Request leave, see balances, and approve your team's requests." crumbs={[{ label: "Overview", href: base }, { label: "Leave" }]} />;
  if (!ctx.features.has("hr")) return <>{header}<Card><EmptyState title="HR is not part of your plan" /></Card></>;
  const tz = ctx.org.timeZone;
  const opts = await leaveFormOptions(ctx);
  const tabs = [{ key: "mine", label: "My leave", show: !!opts.me }, { key: "approvals", label: "Approvals", show: opts.team }, { key: "all", label: "All leave", show: opts.all }, { key: "balances", label: "Balances", show: opts.all }, { key: "calendar", label: "Calendar", show: true }].filter((t) => t.show);
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]!.key;
  const hrRequest = can(ctx, "hr.manage") && !ctx.support;
  const year = Number(todayIn(tz).slice(0, 4));
  return (
    <>
      {header}
      <nav className="flex gap-1 border-b border-line mb-6 overflow-x-auto" aria-label="Leave sections">
        {tabs.map((t) => <Link key={t.key} href={`${base}/leave?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={cx("px-3.5 py-2.5 text-[14px] border-b-2 -mb-px whitespace-nowrap", tab === t.key ? "border-accent text-ink font-medium" : "border-transparent text-ink-2 hover:text-ink")}>{t.label}</Link>)}
      </nav>
      {tab === "mine" && opts.me && <MyLeave />}
      {tab === "approvals" && <Card pad={false} title="Waiting for your decision" description="Requests from the people you supervise, or from everyone if you are in HR. You never decide your own leave.">
        <LeaveTable rows={(await listLeave(ctx, { scope: "team", status: "pending" })).filter((l) => l.canDecide)} slug={ctx.org.slug} base={base} tz={tz} showEmployee decide /></Card>}
      {tab === "all" && <>
        <form method="get" className="flex gap-2 mb-3"><input type="hidden" name="tab" value="all" /><select name="status" defaultValue={sp.status ?? ""} className="input w-56" aria-label="Status"><option value="">Any status</option>{Object.entries(LEAVE_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><button className="btn">Filter</button></form>
        <Card pad={false}><LeaveTable rows={await listLeave(ctx, { scope: "all", status: sp.status })} slug={ctx.org.slug} base={base} tz={tz} showEmployee /></Card>
      </>}
      {tab === "balances" && <Balances />}
      {tab === "calendar" && <Calendar cal={await leaveCalendar(ctx, sp.month ?? "")} base={base} tz={tz} />}
      {hrRequest && tab !== "calendar" && tab !== "balances" && <div className="mt-6"><Card title="Record leave for an employee" description="For HR: enter leave on someone's behalf, for example from a paper form.">
        <GenericForm idPrefix="hrl" cols={3} resetOnSuccess action={requestLeaveAction.bind(null, ctx.org.slug)} submit="Record leave request" fields={[
          { name: "employeeId", label: "Employee", type: "select", options: [{ value: "", label: "Choose…" }, ...opts.employees.map((e) => ({ value: e.id, label: `${e.name} (${e.no})` }))] },
          { name: "leaveTypeId", label: "Leave type", type: "select", options: opts.types.map((t) => ({ value: t.id, label: t.name })) },
          { name: "reason", label: "Reason (optional)" },
          { name: "startDate", label: "First day", type: "date" }, { name: "endDate", label: "Last day", type: "date" }, { name: "halfDay", label: "Half day (one-day leave only)", type: "checkbox" },
        ]} /></Card></div>}
    </>
  );

  async function MyLeave() {
    const [mine, sv] = await Promise.all([listLeave(ctx, { scope: "mine", year }), supervisorInfo(ctx, opts.me!.id)]);
    const counts = { pending: mine.filter((l) => l.status === "pending").length, approved: mine.filter((l) => l.status === "approved").length, rejected: mine.filter((l) => l.status === "rejected").length, all: mine.length };
    const filter = (["pending", "approved", "rejected", "all"] as const).find((k) => k === sp.status) ?? (counts.pending ? "pending" : "all");
    const rows = filter === "all" ? mine : mine.filter((l) => l.status === filter);
    const bals = opts.balances.filter((b) => b.remaining != null || b.taken > 0 || b.pending > 0);
    const TONE = ["bg-[#2f7bff]", "bg-[#14b8a6]", "bg-[#f59e0b]", "bg-[#8b5cf6]", "bg-[#ec4899]", "bg-[#0ea5e9]"];
    const initials = (n: string) => n.split(/\s+/).filter((w) => !/^(leave|\(.*\))$/i.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
    return (
      <div className="grid lg:grid-cols-[minmax(0,380px)_1fr] gap-5 items-start">
        <section className="rounded-3xl text-white p-5 bg-gradient-to-br from-[#0a2746] via-[#14457f] to-[#0f766e] relative overflow-hidden lg:sticky lg:top-6 rise sheen">
          <div aria-hidden className="orb absolute -right-12 -top-12 size-44 rounded-full bg-white/8" />
          <div className="relative flex items-center gap-3">
            <span className="size-11 rounded-xl bg-white/12 grid place-items-center"><CalendarDays size={20} /></span>
            <div className="flex-1"><div className="font-semibold text-[16px]">Leave balance</div><div className="text-[12px] text-white/65">January to December {year}</div></div>
          </div>
          <ul className="relative mt-4 rounded-2xl bg-white/10 p-4 space-y-3.5">{bals.map((b, i) => { const total = b.entitled + b.adjusted, left = b.remaining; return (
            <li key={b.typeId}>
              <div className="flex items-baseline justify-between gap-3 text-[12.5px]"><span className="truncate">{b.name}</span>
                <span className="num shrink-0"><b className="text-[14px]">{left == null ? "∞" : <CountUp value={left} />}</b><span className="text-white/60">{left == null ? " no limit" : ` / ${total} left`}</span></span></div>
              {left != null && total > 0 && <div className="mt-1.5 flex h-2 rounded-full overflow-hidden bg-white/15" title={`${b.taken} used, ${b.pending} waiting, ${left} left`}><div className="grow-x flex w-full" style={{ "--i": i } as React.CSSProperties}>
                <div className="bg-white/45" style={{ width: `${(b.taken / total) * 100}%` }} /><div className="bg-[#fbbf24]" style={{ width: `${(b.pending / total) * 100}%` }} /><div className={TONE[i % TONE.length]} style={{ width: `${(Math.max(0, left) / total) * 100}%` }} /></div></div>}
            </li>); })}</ul>
          <div className="relative mt-2.5 flex gap-3 text-[11px] text-white/65"><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-white/45" />Used</span><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[#fbbf24]" />Waiting</span><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[#2f7bff]" />Left</span></div>
          {ctx.support ? <div className="relative mt-4"><Notice>Support access is read-only.</Notice></div> : <QuickButton sheet="leave" className="press relative mt-4 w-full h-12 rounded-xl bg-white text-[#0a2746] font-semibold text-[15px] inline-flex items-center justify-center gap-2 hover:bg-white/90"><Plus size={18} /> Request leave</QuickButton>}
          <p className="relative mt-2 text-center text-[11.5px] text-white/60">Approved by {sv.approver.kind === "supervisor" ? `${sv.approver.name}, your supervisor` : "HR"}</p>
        </section>
        <section>
          <div className="flex gap-2 overflow-x-auto pb-1 mb-3" role="tablist" aria-label="Filter requests">
            {([["pending", "Waiting"], ["approved", "Approved"], ["rejected", "Rejected"], ["all", "All"]] as const).map(([k, l]) => (
              <Link key={k} role="tab" aria-selected={filter === k} href={`${base}/leave?tab=mine&status=${k}`} scroll={false}
                className={cx("press h-9 px-4 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap border", filter === k ? (k === "pending" ? "bg-warning text-white border-warning" : "bg-accent text-white border-accent") : "bg-surface border-line text-ink-2 hover:text-ink")}>
                {l}<span className={cx("num text-[11.5px] rounded-full px-1.5", filter === k ? "bg-white/25" : "bg-surface-2")}>{counts[k]}</span></Link>))}
          </div>
          <SectionHead title={filter === "pending" ? "Waiting for approval" : filter === "approved" ? "Approved leave" : filter === "rejected" ? "Rejected requests" : `All requests ${year}`} count={rows.length} />
          {rows.length === 0 ? <div className="card py-10 px-6 text-center">
            <span className="mx-auto size-14 rounded-full bg-surface-2 text-ink-3 grid place-items-center"><CalendarDays size={22} /></span>
            <p className="mt-3 text-[14px] font-medium">{filter === "pending" ? "Nothing waiting" : "No requests here"}</p>
            <p className="text-[12.5px] text-ink-3 mt-0.5">{filter === "pending" ? "Requests you send show here until they're decided." : "Try another filter."}</p></div> : (
          <ul className="space-y-2.5">{rows.map((l) => { const ti = Math.max(0, opts.types.findIndex((t) => t.name === l.type)); const d = Number(l.days); return (
            <li key={l.id} className="card p-4 rise lift" style={{ "--i": Math.min(rows.indexOf(l), 8) + 1 } as React.CSSProperties}>
              <div className="flex items-start gap-3">
                <span className={cx("size-11 rounded-xl grid place-items-center text-white text-[13px] font-bold shrink-0", TONE[ti % TONE.length])}>{initials(l.type) || "L"}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2"><span className="font-semibold text-[14.5px] leading-tight">{l.type}</span><StatusBadge status={leaveTone(l.status)} label={l.status === "pending" ? "Waiting" : LEAVE_STATUS_LABEL[l.status]} /></div>
                  <div className="text-[13px] text-ink-2 mt-1">{formatDate(l.startDate, tz)}{l.endDate !== l.startDate && <> to {formatDate(l.endDate, tz)}</>} · <b className="num">{d}</b> day{d === 1 ? "" : "s"}</div>
                  {l.reason && <p className="text-[12.5px] text-ink-3 mt-1 line-clamp-2">“{l.reason}”</p>}
                  {(l.waitingFor || l.decidedBy) && <p className="text-[11.5px] text-ink-3 mt-1">{l.waitingFor ? `Waiting for ${l.waitingFor}` : `${LEAVE_STATUS_LABEL[l.status]} by ${l.decidedBy}`}</p>}
                  {l.decisionNote && l.status === "rejected" && <p className="text-[12px] text-danger mt-1">{l.decisionNote}</p>}
                  {l.canCancel && !ctx.support && <div className="mt-2.5"><ActionButton label="Cancel request" confirm="Cancel this leave?" action={cancelLeaveAction.bind(null, ctx.org.slug, l.id)} /></div>}
                </div>
              </div>
            </li>); })}</ul>)}
        </section>
      </div>
    );
  }

  async function Balances() {
    const r = await leaveBalanceReport(ctx, year);
    const shown = r.types.filter((t) => r.rows.some((e) => { const b = e.balances.find((x) => x.typeId === t.id); return b && (b.remaining != null || b.taken > 0); }));
    return (
      <Card pad={false} title={`Leave balances ${year}`} description="Days left for each person and leave type (taken in brackets). Pending requests are not deducted yet."
        actions={<a className="btn btn-sm" href={`/api/orgs/${ctx.org.slug}/leave/balances?year=${year}`}><FileSpreadsheet size={14} /> Excel</a>}>
        {r.rows.length === 0 ? <div className="p-5"><EmptyState title="No employees yet" /></div> : (
          <div className="overflow-x-auto"><table className="table text-[12.5px]"><thead><tr><th>Employee</th>{shown.map((t) => <th key={t.id} className="text-right whitespace-nowrap">{t.name}</th>)}</tr></thead>
            <tbody>{r.rows.map((e) => (
              <tr key={e.id}><td><Link className="link font-medium" href={`${base}/employees/${e.id}`}>{e.name}</Link><div className="text-[11px] text-ink-3">{e.no}</div></td>
                {shown.map((t) => { const b = e.balances.find((x) => x.typeId === t.id);
                  return <td key={t.id} className="text-right num">{!b || !b.eligible ? <span className="text-ink-3">—</span> : <>{b.remaining == null ? "" : <b className={cx(b.remaining <= 2 && "text-warning")}>{b.remaining}</b>}{b.taken > 0 && <span className="text-ink-3"> ({b.taken})</span>}</>}</td>; })}
              </tr>))}</tbody></table></div>
        )}
      </Card>
    );
  }
}
