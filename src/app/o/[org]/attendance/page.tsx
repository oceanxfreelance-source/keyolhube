import Link from "next/link";
import { ChevronLeft, ChevronRight, Clock, FileSpreadsheet, FileText, History } from "lucide-react";
import { orgPage } from "@/lib/page";
import { AMENDMENT_STATUS_LABEL, ATTENDANCE_LABEL, attendanceMonth, attendanceSummary, checkinOptions, listAmendments, myAttendanceToday, type AmendmentRow } from "@/modules/attendance/service";
import { hhmm } from "@/modules/attendance/rules";
import { ActionButton } from "@/ui/ConfirmButton";
import { WEEKEND } from "@/modules/hr/days";
import { Card, cx, EmptyState, formatDate, Notice, PageHeader, SectionHead, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { can } from "@/modules/access/context";
import { listDepartments } from "@/modules/departments/service";
import { myRoster, rosterWeek, shiftHours, SHIFT_COLORS, SHIFT_TEMPLATES } from "@/modules/attendance/roster";
import { RosterGrid } from "./RosterGrid";
import { SHIFT_CLASS } from "@/modules/attendance/shift-colors";
import { cancelAmendmentAction, copyWeekAction, decideAmendmentAction, saveRosterAction, saveShiftAction, setAttendanceAction, shiftActiveAction, shiftTemplateAction } from "./actions";
import { CheckinSwipe } from "./CheckinCard";
import { QuickButton } from "@/ui/shell/QuickSheets";
import { CountUp } from "@/ui/CountUp";

export const metadata = { title: "Attendance" };
const CELL: Record<string, { t: string; c: string }> = { present: { t: "P", c: "bg-success-soft text-success" }, late: { t: "L", c: "bg-warning-soft text-warning" }, half_day: { t: "½", c: "bg-warning-soft text-warning" }, absent: { t: "A", c: "bg-danger-soft text-danger" }, off: { t: "O", c: "bg-surface-2 text-ink-3" } };

export default async function Attendance({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ month?: string; tab?: string; week?: string; dept?: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Attendance" description="Check in and out, and keep daily attendance and overtime for payroll." crumbs={[{ label: "Overview", href: base }, { label: "Attendance" }]} />;
  if (!ctx.features.has("attendance")) return <>{header}<Card><EmptyState title="Attendance is not part of your plan" /></Card></>;
  const sp = await searchParams;
  const [me, g, opt] = await Promise.all([myAttendanceToday(ctx), attendanceMonth(ctx, sp.month ?? ""), checkinOptions(ctx)]);
  const tz = ctx.org.timeZone;
  const days: string[] = []; for (const d = new Date(`${g.start}T00:00:00Z`); d.toISOString().slice(0, 10) <= g.end; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const hol = new Map(g.holidays.map((h) => [h.holidayDate, h.name]));
  const prev = new Date(`${g.start}T00:00:00Z`); prev.setUTCMonth(prev.getUTCMonth() - 1);
  const next = new Date(`${g.start}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
  const recordable = g.employees.filter((e) => e.canRecord);
  const others = g.employees.filter((e) => e.id !== me.me?.id);
  const [team, mineAm] = await Promise.all([others.length ? listAmendments(ctx, "team", "pending") : [], me.me ? listAmendments(ctx, "mine") : []]);
  const waiting = team.filter((a) => a.canDecide);
  const manageRoster = can(ctx, "attendance.manage");
  const tabs = [{ key: "me", label: "My attendance", show: !!me.me }, { key: "roster", label: "Roster", show: !!me.me || manageRoster }, { key: "month", label: "Month", show: others.length > 0 }, { key: "summary", label: "Summary", show: true },
    { key: "corrections", label: `Time corrections${waiting.length ? ` (${waiting.length})` : ""}`, show: !!me.me || others.length > 0 }].filter((t) => t.show);
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]!.key;
  const mq = sp.month ? `&month=${sp.month}` : "";
  return (
    <>
      {header}
      <nav className="flex gap-1 border-b border-line mb-6 overflow-x-auto" aria-label="Attendance sections">
        {tabs.map((t) => <Link key={t.key} href={`${base}/attendance?tab=${t.key}${mq}`} aria-current={tab === t.key ? "page" : undefined} className={cx("px-3.5 py-2.5 text-[14px] border-b-2 -mb-px whitespace-nowrap", tab === t.key ? "border-accent text-ink font-medium" : "border-transparent text-ink-2 hover:text-ink")}>{t.label}</Link>)}
      </nav>
      {tab === "summary" && <Summary />}
      {tab === "roster" && <Roster />}
      {tab === "corrections" && <Corrections />}
      {tab === "me" && me.me && <MyAttendance />}
      {tab === "me" && me.me && <section className="card p-4 flex items-center gap-3">
        <span className="size-11 rounded-2xl bg-warning-soft text-warning grid place-items-center shrink-0"><History size={20} /></span>
        <div className="flex-1 min-w-0"><div className="font-semibold text-[14.5px]">Forgot to check in, or a wrong time?</div><div className="text-[12.5px] text-ink-3">Send a correction. Your manager or HR approves it.</div></div>
        {ctx.support ? null : <QuickButton sheet="fix" className="btn btn-primary h-10 shrink-0">Fix a time</QuickButton>}
      </section>}
      {tab === "month" && others.length > 0 && <Card title={new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${g.start}T00:00:00Z`))}
        description="P present · L late · ½ half day · A absent · O day off · leave codes from approved leave. Friday, Saturday and public holidays are shaded." pad={false}
        actions={<div className="flex gap-1"><Link className="btn btn-sm" aria-label="Previous month" href={`${base}/attendance?tab=month&month=${prev.toISOString().slice(0, 7)}`}><ChevronLeft size={15} /></Link><Link className="btn btn-sm" aria-label="Next month" href={`${base}/attendance?tab=month&month=${next.toISOString().slice(0, 7)}`}><ChevronRight size={15} /></Link></div>}>
        {g.locked && <div className="px-5 pt-4"><Notice tone="amber">Payroll for this month is approved, so attendance is locked.</Notice></div>}
        <div className="overflow-x-auto p-4"><table className="text-[11.5px] border-separate border-spacing-[2px]">
          <thead><tr><th className="text-left font-semibold text-ink-2 pr-3 sticky left-0 bg-surface">Employee</th>{days.map((d) => { const wd = new Date(`${d}T00:00:00Z`).getUTCDay(); return <th key={d} title={hol.get(d)} className={cx("w-7 text-center font-medium", WEEKEND.includes(wd) || hol.has(d) ? "text-ink-3" : "text-ink-2")}>{Number(d.slice(8))}</th>; })}<th className="pl-2 text-right text-ink-2">OT h</th></tr></thead>
          <tbody>{others.map((e) => {
            let ot = 0;
            return (
              <tr key={e.id}>
                <td className="pr-3 whitespace-nowrap sticky left-0 bg-surface"><Link className="link" href={`${base}/employees/${e.id}`}>{e.name}</Link></td>
                {days.map((d) => {
                  const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
                  const r = g.records.find((x) => x.employeeId === e.id && x.workDate === d);
                  const lv = g.leave.find((l) => l.employeeId === e.id && l.start <= d && l.end >= d);
                  const off = WEEKEND.includes(wd) || hol.has(d);
                  if (r) ot += Number(r.overtimeHours);
                  const notYet = d < e.joinDate || (e.left && d > e.left);
                  const cell = r ? CELL[r.status]! : lv && !off ? { t: lv.code.slice(0, 2), c: "bg-accent-soft text-accent" } : null;
                  return <td key={d} title={r ? `${ATTENDANCE_LABEL[r.status]}${r.checkIn ? ` ${r.checkIn.slice(0, 5)}` : ""}${r.checkOut ? `–${r.checkOut.slice(0, 5)}` : ""}${Number(r.overtimeHours) ? ` · OT ${Number(r.overtimeHours)}h` : ""}${r.note ? ` · ${r.note}` : ""}` : lv ? `On leave (${lv.code})` : hol.get(d)}
                    className={cx("w-7 h-7 text-center rounded", notYet ? "bg-transparent" : cell ? cell.c : off ? "bg-surface-2" : "bg-bg")}>{notYet ? "" : cell?.t ?? ""}</td>;
                })}
                <td className="pl-2 text-right num">{ot || ""}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </Card>}
      {tab === "month" && recordable.length > 0 && !g.locked && <div className="mt-6"><Card title="Record or correct attendance" description="For managers and HR. Saving again for the same person and day replaces the earlier entry; every change is recorded in the audit log.">
        <GenericForm idPrefix="att" cols={3} resetOnSuccess action={setAttendanceAction.bind(null, ctx.org.slug)} submit="Save attendance" fields={[
          { name: "employeeId", label: "Employee", type: "select", options: [{ value: "", label: "Choose…" }, ...recordable.filter((e) => e.id !== me.me?.id || ctx.permissions.has("attendance.manage")).map((e) => ({ value: e.id, label: `${e.name} (${e.no})` }))] },
          { name: "workDate", label: "Date", type: "date", defaultValue: me.today },
          { name: "status", label: "Status", type: "select", options: Object.entries(ATTENDANCE_LABEL).map(([v, l]) => ({ value: v, label: l })) },
          { name: "checkIn", label: "Check in (24h)", placeholder: "08:00" }, { name: "checkOut", label: "Check out (24h)", placeholder: "17:00" },
          { name: "overtimeHours", label: "Overtime hours", placeholder: "Leave empty to calculate", hint: "Empty: worked out from the times and the office's overtime rules." },
          { name: "overtimeHoliday", label: "Overtime on a Friday or public holiday (paid at the holiday rate)", type: "checkbox" },
          { name: "note", label: "Note", placeholder: "e.g. Doctor's appointment", full: true },
        ]} />
      </Card></div>}
      {!me.me && others.length === 0 && <Card><EmptyState title="Nothing to show">Ask HR to link your user account to your employee record to check in and out.</EmptyState></Card>}
    </>
  );

  function MyAttendance() {
    const recs = new Map(me.recent.map((r) => [r.workDate, r]));
    const mins = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
    const list: string[] = []; for (let i = 0; i < 14; i++) { const x = new Date(`${me.today}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - i); list.push(x.toISOString().slice(0, 10)); }
    const day = (d: string) => {
      const r = recs.get(d), h = hol.get(d), wk = WEEKEND.includes(new Date(`${d}T00:00:00Z`).getUTCDay());
      const worked = r?.checkIn && r.checkOut ? (mins(r.checkOut)! - mins(r.checkIn)!) / 60 : null;
      const kind = r?.checkIn ? (r.checkOut || d === me.today ? (r.status === "late" ? "late" : "present") : "missing") : r?.status === "absent" ? "absent" : r?.status === "off" || h || wk ? "off" : d === me.today ? "today" : "none";
      return { d, r, h, wk, worked, kind };
    };
    const days = list.map(day);
    const n = (k: string) => days.filter((x) => x.kind === k).length;
    const counts = [{ k: "present", label: "On time", n: n("present"), bar: "bg-success" }, { k: "late", label: "Late", n: n("late"), bar: "bg-warning" }, { k: "off", label: "Day off", n: n("off"), bar: "bg-info" }, { k: "gap", label: "No record", n: n("none") + n("absent") + n("missing"), bar: "bg-danger" }];
    const total = Math.max(1, counts.reduce((a, c) => a + c.n, 0));
    const hrs = days.filter((x) => x.worked != null).map((x) => x.worked!);
    const CHIP: Record<string, [string, string]> = { present: ["Present", "bg-success-soft text-success"], late: ["Late", "bg-warning-soft text-warning"], missing: ["No check-out", "bg-danger-soft text-danger"], absent: ["Absent", "bg-danger-soft text-danger"], off: ["Day off", "bg-info-soft text-info"], today: ["Today", "bg-accent-soft text-accent"], none: ["No record", "bg-surface-2 text-ink-3"] };
    const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const tile = (label: string, value: string | null, dot: string) => (
      <div className="rounded-xl bg-surface-2 h-[62px] flex flex-col items-center justify-center">
        <div className={cx("text-[16px] font-semibold num leading-tight", !value && "text-ink-3")}>{value ?? "—"}</div>
        <div className="flex items-center gap-1 text-[11px] text-ink-3 mt-0.5"><span className={cx("size-1.5 rounded-full", dot)} />{label}</div>
      </div>);
    return (
      <div className="space-y-5 mb-6">
        <div className="grid md:grid-cols-[1fr_1.4fr] gap-4 md:gap-5">
          <Card title="Today" description={formatDate(me.today, tz)} className="rise">
            <div className="grid grid-cols-2 gap-2.5 mb-4">{tile("Check in", me.record?.checkIn?.slice(0, 5) ?? null, "bg-success")}{tile("Check out", me.record?.checkOut?.slice(0, 5) ?? null, "bg-accent")}</div>
            {ctx.support ? <Notice>Support access is read-only.</Notice> : <CheckinSwipe slug={ctx.org.slug} record={me.record} onWifi={opt.onWifi} needsQr={opt.needsQr} method={opt.method} />}
          </Card>
          <section className="rounded-3xl text-white p-5 bg-gradient-to-br from-[#0a2746] via-[#123d74] to-[#0f766e] relative overflow-hidden rise sheen" style={{ "--i": 1 } as React.CSSProperties}>
            <div aria-hidden className="orb absolute -right-12 -top-12 size-44 rounded-full bg-white/8" />
            <div className="relative flex items-center gap-3">
              <span className="size-11 rounded-xl bg-white/12 grid place-items-center"><Clock size={20} /></span>
              <div><div className="font-semibold text-[16px]">Last two weeks</div><div className="text-[12px] text-white/65">{formatDate(list[13]!, tz)} to {formatDate(me.today, tz)}</div></div>
            </div>
            <div className="relative mt-4 rounded-2xl bg-white/10 p-4">
              <div className="flex h-2.5 rounded-full overflow-hidden bg-white/15"><div className="grow-x flex w-full">{counts.filter((c) => c.n).map((c) => <div key={c.k} className={c.bar} style={{ width: `${(c.n / total) * 100}%` }} />)}</div></div>
              <div className="grid grid-cols-4 gap-2 mt-3.5">{counts.map((c) => (
                <div key={c.k}><div className="text-[20px] font-semibold num leading-none"><CountUp value={c.n} /></div><div className="flex items-center gap-1 text-[11px] text-white/70 mt-1"><span className={cx("size-1.5 rounded-full shrink-0", c.bar)} /><span className="truncate">{c.label}</span></div></div>))}</div>
            </div>
            <div className="relative mt-3 grid grid-cols-2 gap-2 text-[12px]">
              <div className="rounded-xl bg-white/10 px-3 py-2"><span className="text-white/65">Average day </span><b className="num">{hrs.length ? `${(hrs.reduce((a, b) => a + b, 0) / hrs.length).toFixed(1)} h` : "—"}</b></div>
              <div className="rounded-xl bg-white/10 px-3 py-2"><span className="text-white/65">Overtime </span><b className="num">{me.recent.reduce((a, r) => a + Number(r.overtimeHours || 0), 0) || 0} h</b></div>
            </div>
          </section>
        </div>
        <section>
          <SectionHead title="Attendance records" count={days.filter((x) => x.r?.checkIn).length} />
          <div className="grid md:grid-cols-2 gap-2.5 items-start">{days.map((x, xi) => { const [chip, tone] = CHIP[x.kind]!; const dt = new Date(`${x.d}T00:00:00Z`); return (
            <article key={x.d} className={cx("card p-3.5 rise relative overflow-hidden", "before:absolute before:left-0 before:inset-y-3 before:w-[3px] before:rounded-r-full", x.kind === "present" ? "before:bg-success" : x.kind === "late" ? "before:bg-warning" : x.kind === "missing" || x.kind === "absent" ? "before:bg-danger" : x.kind === "off" ? "before:bg-info" : "before:bg-line-strong")} style={{ "--i": Math.min(xi, 10) } as React.CSSProperties}>
              <div className="flex items-center gap-3">
                <div className={cx("size-11 rounded-xl grid place-items-center text-center leading-none", x.kind === "off" ? "bg-info-soft text-info" : "bg-surface-2 text-ink")}><div><div className="text-[16px] font-bold num">{dt.getUTCDate()}</div><div className="text-[9.5px] font-semibold tracking-wide opacity-70 mt-0.5">{DOW[dt.getUTCDay()]}</div></div></div>
                <div className="flex-1 min-w-0"><div className="font-semibold text-[14px]">{new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(dt)}</div>
                  <span className={cx("inline-block mt-0.5 text-[11px] font-medium rounded-md px-1.5 py-0.5", tone)}>{x.h ?? chip}</span></div>
                {x.r?.checkInMethod && <span className="text-[11px] text-ink-3">{x.r.checkInMethod === "wifi" ? "Wi-Fi" : "QR"}</span>}
              </div>
              {(x.r?.checkIn || x.kind === "today") && <div className="grid grid-cols-3 gap-2 mt-3">{tile("Check in", x.r?.checkIn?.slice(0, 5) ?? null, "bg-success")}{tile("Check out", x.r?.checkOut?.slice(0, 5) ?? null, "bg-accent")}{tile("Hours", x.worked != null ? `${Math.floor(x.worked)}h ${String(Math.round((x.worked % 1) * 60)).padStart(2, "0")}m` : null, "bg-ink-3")}</div>}
            </article>); })}</div>
        </section>
      </div>
    );
  }

  async function Roster() {
    const [w, depts, mine] = await Promise.all([rosterWeek(ctx, sp.week ?? "", manageRoster ? sp.dept || undefined : undefined), manageRoster ? listDepartments(ctx) : [], myRoster(ctx, 14)]);
    const step = (n: number) => { const d = new Date(`${w.start}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const dq = sp.dept ? `&dept=${sp.dept}` : "";
    const title = `Week of ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${w.start}T00:00:00Z`))}`;
    const activeShifts = w.shifts.filter((x) => x.active);
    return (
      <div className="space-y-6">
        {!manageRoster && mine && <Card title="My shifts" description="The next two weeks. You are notified when your roster changes." pad={false}>
          {mine.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No shifts rostered. Your office hours apply.</p> : <ul className="divide-y divide-line">{mine.map((r) => (
            <li key={r.date} className="px-5 py-3 flex items-center justify-between gap-3"><span className="text-[14px]">{formatDate(r.date, tz)}</span>
              {r.shift ? <span className={cx("rounded-md px-2.5 py-1 text-[13px] font-semibold", SHIFT_CLASS[r.shift.color])}>{r.shift.name} · {r.shift.start}–{r.shift.end}</span> : <span className="rounded-md px-2.5 py-1 text-[13px] font-semibold bg-surface-2 text-ink-3">Off</span>}</li>))}</ul>}
        </Card>}
        <Card pad={false} title={title} description={manageRoster ? "Give each person a shift or an off day. Lateness and overtime follow the shift; an off day is their weekly rest day. Days left empty follow the office hours." : undefined}
          actions={<div className="flex items-center gap-1">
            <Link className="btn btn-sm" aria-label="Previous week" href={`${base}/attendance?tab=roster&week=${step(-7)}${dq}`}><ChevronLeft size={15} /></Link>
            <Link className="btn btn-sm" href={`${base}/attendance?tab=roster${dq}`}>This week</Link>
            <Link className="btn btn-sm" aria-label="Next week" href={`${base}/attendance?tab=roster&week=${step(7)}${dq}`}><ChevronRight size={15} /></Link></div>}>
          {manageRoster && <div className="px-5 py-3 border-b border-line flex items-center gap-3 flex-wrap">
            <form className="flex items-center gap-2" method="get"><input type="hidden" name="tab" value="roster" /><input type="hidden" name="week" value={w.start} />
              <select name="dept" defaultValue={sp.dept ?? ""} className="input py-1.5 text-[13px] w-auto"><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
              <button className="btn btn-sm">Show</button></form>
            {w.editable && <ActionButton label="Copy last week" confirm="Copy last week's shifts to everyone who has nothing rostered this week?" action={copyWeekAction.bind(null, ctx.org.slug, w.start)} />}
            <a className="btn btn-sm" href={`/api/orgs/${ctx.org.slug}/attendance/roster?week=${w.start}${dq}`} target="_blank" rel="noreferrer"><FileText size={14} /> Print roster</a>
          </div>}
          {activeShifts.length === 0 && manageRoster ? <div className="p-5 space-y-3"><p className="text-[13.5px] text-ink-2">Start with ready-made shifts, or add your own below.</p>
            <div className="flex flex-wrap gap-2">{Object.entries(SHIFT_TEMPLATES).map(([k, t]) => <ActionButton key={k} className="btn" label={`${t.label} shifts`} action={shiftTemplateAction.bind(null, ctx.org.slug, k)} />)}</div></div>
            : w.employees.length === 0 ? <EmptyState title="Nobody to roster" /> :
            <RosterGrid days={w.days} employees={w.employees} shifts={w.shifts} cells={w.cells} editable={w.editable} today={me.today} save={saveRosterAction.bind(null, ctx.org.slug, w.start)} />}
        </Card>
        {manageRoster && <div className="grid lg:grid-cols-2 gap-6 items-start">
          <Card title="Shifts" pad={false}>
            {w.shifts.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No shifts yet.</p> : <table className="table"><thead><tr><th>Code</th><th>Name</th><th>Time</th><th className="text-right">Hours</th><th></th></tr></thead>
              <tbody>{w.shifts.map((x) => <tr key={x.id} className={x.active ? "" : "opacity-50"}><td><span className={cx("rounded px-2 py-0.5 text-[12.5px] font-semibold", SHIFT_CLASS[x.color])}>{x.code}</span></td><td>{x.name}</td>
                <td className="num">{x.startTime.slice(0, 5)}–{x.endTime.slice(0, 5)}{x.endTime < x.startTime && <span className="text-[11px] text-ink-3 ml-1">next day</span>}{x.breakMinutes > 0 && <div className="text-[11px] text-ink-3">{x.breakMinutes} min break</div>}</td>
                <td className="text-right num">{shiftHours(x).toFixed(1)}</td>
                <td className="text-right">{!ctx.support && <ActionButton label={x.active ? "Retire" : "Restore"} action={shiftActiveAction.bind(null, ctx.org.slug, x.id, !x.active)} />}</td></tr>)}</tbody></table>}
            {activeShifts.length > 0 && !ctx.support && <div className="px-5 py-3 border-t border-line flex flex-wrap gap-2 items-center"><span className="text-[12.5px] text-ink-3">Add a ready-made set:</span>
              {Object.entries(SHIFT_TEMPLATES).map(([k, t]) => <ActionButton key={k} label={t.label} action={shiftTemplateAction.bind(null, ctx.org.slug, k)} />)}</div>}
          </Card>
          {!ctx.support && <Card title="Add a shift" description="A shift that ends before it starts runs past midnight; staff can check out the next morning.">
            <GenericForm idPrefix="sh" cols={2} resetOnSuccess action={saveShiftAction.bind(null, ctx.org.slug)} submit="Add shift" fields={[
              { name: "code", label: "Code", placeholder: "M", maxLength: 4, required: true }, { name: "name", label: "Name", placeholder: "Morning", required: true },
              { name: "startTime", label: "Starts", placeholder: "06:00", required: true }, { name: "endTime", label: "Ends", placeholder: "14:00", required: true },
              { name: "breakMinutes", label: "Unpaid break (minutes)", type: "number", defaultValue: "30" },
              { name: "color", label: "Colour", type: "select", options: SHIFT_COLORS.map((c) => ({ value: c, label: c[0]!.toUpperCase() + c.slice(1) })) },
            ]} />
          </Card>}
        </div>}
      </div>
    );
  }

  async function Summary() {
    const sm = await attendanceSummary(ctx, sp.month ?? "");
    const cur = new Date(`${sm.start}T00:00:00Z`);
    const shift = (n: number) => new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + n, 1)).toISOString().slice(0, 7);
    const h = (v: number) => (v ? hhmm(v) : "—");
    const z = (v: number) => (v ? String(Math.round(v * 100) / 100) : "—");
    const file = (f: string) => `/api/orgs/${ctx.org.slug}/attendance/summary?month=${sm.month}&format=${f}`;
    return (
      <Card pad={false} title={`Summary · ${new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(cur)}`}
        description={`Office hours ${sm.rules.workStart}–${sm.rules.workEnd} · late after ${sm.rules.lateAfterMinutes} min · overtime after ${Number(sm.rules.overtimeAfterHours)} h worked. Counts working days up to today.`}
        actions={<div className="flex flex-wrap gap-1.5">
          <Link className="btn btn-sm" aria-label="Previous month" href={`${base}/attendance?tab=summary&month=${shift(-1)}`}><ChevronLeft size={15} /></Link>
          <Link className="btn btn-sm" aria-label="Next month" href={`${base}/attendance?tab=summary&month=${shift(1)}`}><ChevronRight size={15} /></Link>
          {sm.rows.length > 0 && <><a className="btn btn-sm" href={file("xlsx")}><FileSpreadsheet size={14} /> Excel</a><a className="btn btn-sm" href={file("pdf")} target="_blank" rel="noopener"><FileText size={14} /> PDF on letterhead</a></>}
        </div>}>
        {sm.rows.length === 0 ? <div className="p-5"><EmptyState title="Nobody to show" /></div> : (
          <div className="overflow-x-auto"><table className="table text-[12.5px]"><thead><tr>
            <th>Employee</th><th className="text-right" title="Working days so far">Days</th><th className="text-right">Present</th><th className="text-right">Late</th><th className="text-right">Absent</th><th className="text-right">Leave</th>
            <th className="text-right" title="Working days with no attendance and no leave">No record</th><th className="text-right">Worked</th><th className="text-right">Left early</th><th className="text-right" title="Checked in but never checked out">No out</th>
            <th className="text-right">OT h</th><th className="text-right" title="Friday and public holiday overtime">Holiday OT</th></tr></thead>
            <tbody>{sm.rows.map((r) => (
              <tr key={r.employeeId}>
                <td className="whitespace-nowrap"><Link className="link font-medium" href={`${base}/employees/${r.employeeId}`}>{r.name}</Link><div className="text-[11px] text-ink-3">{r.no}{r.department ? ` · ${r.department}` : ""}</div></td>
                <td className="text-right num">{r.workingDays}</td>
                <td className="text-right num">{r.present}{r.halfDays ? <span className="text-ink-3"> +{r.halfDays}½</span> : ""}</td>
                <td className={cx("text-right num", r.late > 0 && "text-warning")}>{r.late ? <span className="whitespace-nowrap">{r.late} <span className="text-[11px]">({hhmm(r.lateMinutes)})</span></span> : "—"}</td>
                <td className={cx("text-right num", r.absent > 0 && "text-danger")}>{z(r.absent)}</td>
                <td className="text-right num">{z(r.leaveDays)}</td>
                <td className={cx("text-right num", r.notRecorded > 0 && "text-danger")}>{z(r.notRecorded)}</td>
                <td className="text-right num">{h(r.workedMinutes)}</td>
                <td className="text-right num">{h(r.earlyLeaveMinutes)}</td>
                <td className={cx("text-right num", r.missingCheckout > 0 && "text-warning")}>{z(r.missingCheckout)}</td>
                <td className="text-right num font-medium">{z(r.overtime)}</td>
                <td className="text-right num font-medium">{z(r.holidayOvertime)}</td>
              </tr>))}</tbody></table></div>
        )}
      </Card>
    );
  }

  function AmTable({ rows, decide }: { rows: AmendmentRow[]; decide: boolean }) {
    if (!rows.length) return <div className="p-5"><EmptyState icon={<Clock size={20} />} title={decide ? "No corrections waiting" : "No corrections yet"} /></div>;
    const t = (v: string | null | undefined) => v?.slice(0, 5) ?? "—";
    return (
      <div className="overflow-x-auto"><table className="table"><thead><tr>{decide && <th>Employee</th>}<th>Date</th><th>Check-in</th><th>Check-out</th><th>Reason</th><th>Status</th><th></th></tr></thead>
        <tbody>{rows.map((a) => (
          <tr key={a.id} className="align-top">
            {decide && <td><Link className="link font-medium" href={`${base}/employees/${a.employeeId}`}>{a.employee}</Link><div className="text-[11px] text-ink-3">{a.employeeNo}</div></td>}
            <td>{formatDate(a.workDate, tz)}</td>
            <td className="num">{a.checkIn ? <><s className="text-ink-3 mr-1">{t(a.previous?.checkIn)}</s><b>{t(a.checkIn)}</b></> : <span className="text-ink-3">{t(a.previous?.checkIn)}</span>}</td>
            <td className="num">{a.checkOut ? <><s className="text-ink-3 mr-1">{t(a.previous?.checkOut)}</s><b>{t(a.checkOut)}</b></> : <span className="text-ink-3">{t(a.previous?.checkOut)}</span>}</td>
            <td className="max-w-xs text-[13px]">{a.reason}</td>
            <td><StatusBadge status={a.status === "approved" ? "approved" : a.status === "pending" ? "pending" : a.status === "rejected" ? "rejected" : "cancelled"} label={AMENDMENT_STATUS_LABEL[a.status]} />
              {a.decidedBy && <div className="text-[11.5px] text-ink-3 mt-1">by {a.decidedBy}</div>}{a.decisionNote && <div className="text-[11.5px] text-ink-3">{a.decisionNote}</div>}</td>
            <td className="min-w-[200px]">
              {a.canDecide && <div className="space-y-2">
                <GenericForm idPrefix={`aa-${a.id.slice(0, 6)}`} cols={1} action={decideAmendmentAction.bind(null, ctx.org.slug, a.id)} submit="Approve" fields={[{ name: "decision", type: "hidden", value: "approve" }]} />
                <details><summary className="cursor-pointer text-[12.5px] link">Reject…</summary><div className="mt-2"><GenericForm idPrefix={`ar-${a.id.slice(0, 6)}`} cols={1} danger action={decideAmendmentAction.bind(null, ctx.org.slug, a.id)} submit="Reject" fields={[{ name: "decision", type: "hidden", value: "reject" }, { name: "note", label: "Reason" }]} /></div></details>
              </div>}
              {a.canCancel && !a.canDecide && <ActionButton label="Cancel" confirm="Cancel this correction?" action={cancelAmendmentAction.bind(null, ctx.org.slug, a.id)} />}
            </td>
          </tr>))}</tbody></table></div>
    );
  }

  function Corrections() {
    return (
      <div className="space-y-6">
        {others.length > 0 && <Card pad={false} title="Waiting for your approval" description="Approving applies the new times, re-marks late arrival and recalculates overtime. You never approve your own."><AmTable rows={waiting} decide /></Card>}
        {me.me && <Card pad={false} title="My corrections"><AmTable rows={mineAm} decide={false} /></Card>}
      </div>
    );
  }
}
