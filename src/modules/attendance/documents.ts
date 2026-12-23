// Attendance summary and leave balance downloads: Excel for working with the figures, and a PDF
// on the organisation's letterhead for signing and filing.
import { withTenant } from "@/db";
import { xlsx } from "@/lib/xlsx";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { GREY, letterheadDoc, letterheadTx, signatures, table } from "@/modules/documents/letterhead";
import { leaveBalanceReport } from "@/modules/hr/service";
import { attendanceSummary, type SummaryRow } from "./service";
import { hhmm } from "./rules";

const monthName = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
const h = (mins: number) => (mins ? hhmm(mins) : "");
const n = (v: number) => (v ? String(Math.round(v * 100) / 100) : "");

const COLS: { h: string; v: (r: SummaryRow) => string | number; num?: boolean }[] = [
  { h: "Employee no", v: (r) => r.no }, { h: "Name", v: (r) => r.name }, { h: "Department", v: (r) => r.department ?? "" },
  { h: "Working days", v: (r) => r.workingDays, num: true }, { h: "Present", v: (r) => r.present, num: true }, { h: "Late", v: (r) => r.late, num: true },
  { h: "Late minutes", v: (r) => r.lateMinutes, num: true }, { h: "Half days", v: (r) => r.halfDays, num: true }, { h: "Absent", v: (r) => r.absent, num: true },
  { h: "On leave", v: (r) => r.leaveDays, num: true }, { h: "Not recorded", v: (r) => r.notRecorded, num: true }, { h: "Hours worked", v: (r) => Math.round(r.workedMinutes / 6) / 10, num: true },
  { h: "Early leave minutes", v: (r) => r.earlyLeaveMinutes, num: true }, { h: "Missing check-out", v: (r) => r.missingCheckout, num: true },
  { h: "Overtime hours", v: (r) => r.overtime, num: true }, { h: "Holiday overtime hours", v: (r) => r.holidayOvertime, num: true }, { h: "Time corrections", v: (r) => r.amendments, num: true },
];

export async function attendanceSummaryFile(ctx: OrgContext, month: string, format: "xlsx" | "pdf") {
  const s = await attendanceSummary(ctx, month);
  await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.summary_downloaded", subjectType: "organisation", subjectId: ctx.org.id, after: { month: s.month, format }, ...ctx.request }));
  if (format === "xlsx") {
    return { bytes: xlsx(`Attendance ${s.month}`, COLS.map((c) => c.h), s.rows.map((r) => COLS.map((c) => String(c.v(r)))), COLS.map((c) => !!c.num)), type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", filename: `attendance-${s.month}.xlsx` };
  }
  const l = await withTenant(ctx.org.id, ctx.user.id, (tx) => letterheadTx(tx));
  const d = await letterheadDoc(ctx, { title: `Attendance summary ${monthName(s.month)}`, landscape: true });
  d.center(`ATTENDANCE SUMMARY - ${monthName(s.month).toUpperCase()}`, 13); d.y -= 15;
  d.text(`Office hours ${s.rules.workStart} to ${s.rules.workEnd}  ·  late after ${s.rules.lateAfterMinutes} min  ·  overtime after ${Number(s.rules.overtimeAfterHours)} hours worked`, d.M, 8.5, d.font, GREY);
  d.right(`${s.rows.length} employees`, d.W - d.M, 8.5, d.font, GREY); d.y -= 18;
  const R = s.rows, sum = (f: (r: SummaryRow) => number) => R.reduce((t, r) => t + f(r), 0);
  table(d, [
    { h: "#", w: 18, v: (i) => String(i + 1) },
    { h: "Name", w: 120, v: (i) => R[i]!.name, total: "TOTAL" },
    { h: "Days", w: 32, right: true, v: (i) => String(R[i]!.workingDays) },
    { h: "Present", w: 40, right: true, v: (i) => String(R[i]!.present), total: String(sum((r) => r.present)) },
    { h: "Late", w: 54, right: true, v: (i) => R[i]!.late ? `${R[i]!.late} (${h(R[i]!.lateMinutes)})` : "", total: String(sum((r) => r.late)) },
    { h: "Half", w: 30, right: true, v: (i) => n(R[i]!.halfDays) },
    { h: "Absent", w: 38, right: true, v: (i) => n(R[i]!.absent), total: n(sum((r) => r.absent)) },
    { h: "Leave", w: 36, right: true, v: (i) => n(R[i]!.leaveDays), total: n(sum((r) => r.leaveDays)) },
    { h: "No record", w: 44, right: true, v: (i) => n(R[i]!.notRecorded) },
    { h: "Worked", w: 50, right: true, v: (i) => h(R[i]!.workedMinutes) },
    { h: "Left early", w: 46, right: true, v: (i) => h(R[i]!.earlyLeaveMinutes) },
    { h: "No out", w: 34, right: true, v: (i) => n(R[i]!.missingCheckout) },
    { h: "OT hrs", w: 38, right: true, v: (i) => n(R[i]!.overtime), total: n(sum((r) => r.overtime)) },
    { h: "Hol. OT", w: 38, right: true, v: (i) => n(R[i]!.holidayOvertime), total: n(sum((r) => r.holidayOvertime)) },
    { h: "Fixes", w: 32, right: true, v: (i) => n(R[i]!.amendments) },
  ], R.length, 7.5);
  signatures(d, [{ title: l.preparedTitle, name: ctx.user.name, date: new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: ctx.org.timeZone }).format(new Date()) }, { title: l.approvedTitle, name: null, date: "" }]);
  return { bytes: await d.doc.save(), type: "application/pdf", filename: `attendance-${s.month}.pdf` };
}

export async function leaveBalancesFile(ctx: OrgContext, year: number) {
  const r = await leaveBalanceReport(ctx, year);
  await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "leave.balances_downloaded", subjectType: "organisation", subjectId: ctx.org.id, after: { year }, ...ctx.request }));
  const header = ["Employee no", "Name", ...r.types.flatMap((t) => [`${t.name} taken`, `${t.name} left`])];
  const rows = r.rows.map((e) => [e.no, e.name, ...r.types.flatMap((t) => { const b = e.balances.find((x) => x.typeId === t.id); return [b ? String(b.taken) : "", b?.remaining == null ? "" : String(b.remaining)]; })]);
  return { bytes: xlsx(`Leave ${year}`, header, rows, header.map((_, i) => i >= 2)), type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", filename: `leave-balances-${year}.xlsx` };
}
