import Link from "next/link";
import { ChevronLeft, ChevronRight, Clock, LogIn, LogOut } from "lucide-react";
import { orgPage } from "@/lib/page";
import { ATTENDANCE_LABEL, attendanceMonth, myAttendanceToday } from "@/modules/attendance/service";
import { WEEKEND } from "@/modules/hr/days";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, cx, EmptyState, formatDate, Notice, PageHeader } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { checkInAction, checkOutAction, setAttendanceAction } from "./actions";

export const metadata = { title: "Attendance" };
const CELL: Record<string, { t: string; c: string }> = { present: { t: "P", c: "bg-success-soft text-success" }, late: { t: "L", c: "bg-warning-soft text-warning" }, half_day: { t: "½", c: "bg-warning-soft text-warning" }, absent: { t: "A", c: "bg-danger-soft text-danger" }, off: { t: "O", c: "bg-surface-2 text-ink-3" } };

export default async function Attendance({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ month?: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Attendance" description="Check in and out, and keep daily attendance and overtime for payroll." crumbs={[{ label: "Overview", href: base }, { label: "Attendance" }]} />;
  if (!ctx.features.has("attendance")) return <>{header}<Card><EmptyState title="Attendance is not part of your plan" /></Card></>;
  const sp = await searchParams;
  const [me, g] = await Promise.all([myAttendanceToday(ctx), attendanceMonth(ctx, sp.month ?? "")]);
  const tz = ctx.org.timeZone;
  const days: string[] = []; for (const d = new Date(`${g.start}T00:00:00Z`); d.toISOString().slice(0, 10) <= g.end; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const hol = new Map(g.holidays.map((h) => [h.holidayDate, h.name]));
  const prev = new Date(`${g.start}T00:00:00Z`); prev.setUTCMonth(prev.getUTCMonth() - 1);
  const next = new Date(`${g.start}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
  const recordable = g.employees.filter((e) => e.canRecord);
  const others = g.employees.filter((e) => e.id !== me.me?.id);
  return (
    <>
      {header}
      {me.me && <div className="grid md:grid-cols-3 gap-6 mb-6">
        <Card title="Today" description={formatDate(me.today, tz)}>
          <div className="flex items-center gap-3 mb-4"><Clock size={20} className="text-accent" />
            {me.record?.checkIn ? <span className="text-[14px]">In at <b className="num">{me.record.checkIn.slice(0, 5)}</b>{me.record.checkOut ? <> · out at <b className="num">{me.record.checkOut.slice(0, 5)}</b></> : null} <Badge tone={me.record.status === "late" ? "amber" : "green"}>{ATTENDANCE_LABEL[me.record.status]}</Badge></span> : <span className="text-[14px] text-ink-2">Not checked in yet</span>}</div>
          {ctx.support ? <Notice>Support access is read-only.</Notice> : !me.record?.checkIn ? <ActionButton className="btn btn-primary w-full" label="Check in" action={checkInAction.bind(null, ctx.org.slug)} />
            : !me.record.checkOut ? <ActionButton className="btn w-full" label="Check out" action={checkOutAction.bind(null, ctx.org.slug)} /> : <p className="text-[13px] text-ink-3">Done for today.</p>}
        </Card>
        <Card title="My last two weeks" className="md:col-span-2" pad={false}>
          {me.recent.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No attendance recorded yet.</p> : (
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Status</th><th><LogIn size={13} className="inline" /> In</th><th><LogOut size={13} className="inline" /> Out</th><th className="text-right">Overtime</th></tr></thead>
              <tbody>{[...me.recent].reverse().map((r) => <tr key={r.id}><td>{formatDate(r.workDate, tz)}</td><td>{ATTENDANCE_LABEL[r.status]}</td><td className="num">{r.checkIn?.slice(0, 5) ?? "—"}</td><td className="num">{r.checkOut?.slice(0, 5) ?? "—"}</td><td className="text-right num">{Number(r.overtimeHours) || "—"}</td></tr>)}</tbody></table></div>
          )}
        </Card>
      </div>}
      {others.length > 0 && <Card title={new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${g.start}T00:00:00Z`))}
        description="P present · L late · ½ half day · A absent · O day off · leave codes from approved leave. Friday, Saturday and public holidays are shaded." pad={false}
        actions={<div className="flex gap-1"><Link className="btn btn-sm" aria-label="Previous month" href={`${base}/attendance?month=${prev.toISOString().slice(0, 7)}`}><ChevronLeft size={15} /></Link><Link className="btn btn-sm" aria-label="Next month" href={`${base}/attendance?month=${next.toISOString().slice(0, 7)}`}><ChevronRight size={15} /></Link></div>}>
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
      {recordable.length > 0 && !g.locked && <div className="mt-6"><Card title="Record or correct attendance" description="For managers and HR. Saving again for the same person and day replaces the earlier entry; every change is recorded in the audit log.">
        <GenericForm idPrefix="att" cols={3} resetOnSuccess action={setAttendanceAction.bind(null, ctx.org.slug)} submit="Save attendance" fields={[
          { name: "employeeId", label: "Employee", type: "select", options: [{ value: "", label: "Choose…" }, ...recordable.filter((e) => e.id !== me.me?.id || ctx.permissions.has("attendance.manage")).map((e) => ({ value: e.id, label: `${e.name} (${e.no})` }))] },
          { name: "workDate", label: "Date", type: "date", defaultValue: me.today },
          { name: "status", label: "Status", type: "select", options: Object.entries(ATTENDANCE_LABEL).map(([v, l]) => ({ value: v, label: l })) },
          { name: "checkIn", label: "Check in (24h)", placeholder: "08:00" }, { name: "checkOut", label: "Check out (24h)", placeholder: "17:00" },
          { name: "overtimeHours", label: "Overtime hours", placeholder: "0" },
          { name: "overtimeHoliday", label: "Overtime on a Friday or public holiday (paid at the holiday rate)", type: "checkbox" },
          { name: "note", label: "Note", placeholder: "e.g. Doctor's appointment", full: true },
        ]} />
      </Card></div>}
      {!me.me && others.length === 0 && <Card><EmptyState title="Nothing to show">Ask HR to link your user account to your employee record to check in and out.</EmptyState></Card>}
    </>
  );
}
