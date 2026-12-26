// Overview page figures for HR: who is in today, this month's payroll, and the month's
// birthdays and work anniversaries. HR (everyone's records) only.
import "server-only";
import { and, desc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import { m } from "@/lib/money";
import { can, type OrgContext } from "@/modules/access/context";
import { todayIn } from "./service";

const E = schema.employees;

export async function hrDashboard(ctx: OrgContext) {
  if (!ctx.features.has("hr") || !can(ctx, "hr.view")) return null;
  const today = todayIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const emps = await tx.select({ id: E.id, name: E.fullName, dob: E.dateOfBirth, join: E.joinDate, job: E.jobTitle, photo: E.photoFileId }).from(E).where(ne(E.status, "terminated"));
    let attendance: null | { present: number; late: number; absent: number; notIn: number; rostered: number | null; total: number } = null;
    if (ctx.features.has("attendance")) {
      const recs = await tx.select({ e: schema.attendanceRecords.employeeId, s: schema.attendanceRecords.status }).from(schema.attendanceRecords).where(eq(schema.attendanceRecords.workDate, today));
      const ids = new Set(emps.map((e) => e.id)), seen = new Set<string>();
      let present = 0, late = 0, absent = 0;
      for (const r of recs) if (ids.has(r.e)) { seen.add(r.e); if (r.s === "present" || r.s === "half_day") present++; else if (r.s === "late") late++; else if (r.s === "absent") absent++; }
      const roster = await tx.select({ shift: schema.rosterEntries.shiftId }).from(schema.rosterEntries).where(eq(schema.rosterEntries.workDate, today));
      attendance = { present, late, absent, notIn: emps.length - seen.size, rostered: roster.length ? roster.filter((r) => r.shift).length : null, total: emps.length };
    }
    // Attendance for the last 7 days (present/half day, late, absent).
    let week: { date: string; present: number; late: number; absent: number }[] = [];
    if (ctx.features.has("attendance")) {
      const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 6 + i); return d.toISOString().slice(0, 10); });
      const A = schema.attendanceRecords;
      const ids = emps.map((e) => e.id);
      const rows = ids.length ? await tx.select({ d: A.workDate, s: A.status }).from(A).where(and(gte(A.workDate, days[0]!), lte(A.workDate, today), inArray(A.employeeId, ids))) : [];
      week = days.map((date) => ({ date, present: rows.filter((r) => r.d === date && (r.s === "present" || r.s === "half_day")).length, late: rows.filter((r) => r.d === date && r.s === "late").length, absent: rows.filter((r) => r.d === date && r.s === "absent").length }));
    }
    let trend: { month: string; gross: string; net: string }[] = [];
    let payroll: null | { id: string; month: string; status: string; net: string; employees: number } = null;
    if (ctx.features.has("payroll") && (can(ctx, "payroll.prepare") || can(ctx, "payroll.approve"))) {
      const runs = await tx.select().from(schema.payrollRuns).where(ne(schema.payrollRuns.status, "cancelled")).orderBy(desc(schema.payrollRuns.periodStart)).limit(6);
      trend = runs.map((x) => ({ month: x.periodStart.slice(0, 7), gross: m(x.gross).toFixed(2), net: m(x.net).toFixed(2) })).reverse();
      const r = runs[0];
      if (r) {
        const n = await tx.select({ id: schema.payslips.id }).from(schema.payslips).where(and(eq(schema.payslips.runId, r.id)));
        payroll = { id: r.id, month: r.periodStart.slice(0, 7), status: r.status, net: m(r.net).toFixed(2), employees: n.length };
      }
    }
    // Birthdays and work anniversaries in the next 30 days.
    const now = new Date(`${today}T00:00:00Z`), events: { id: string; name: string; photo: string | null; kind: "birthday" | "anniversary"; date: string; days: number; years: number }[] = [];
    const next = (md: string) => { let d = new Date(`${today.slice(0, 4)}-${md}T00:00:00Z`); if (d < now) d = new Date(`${Number(today.slice(0, 4)) + 1}-${md}T00:00:00Z`); return d; };
    for (const e of emps) {
      for (const [kind, src] of [["birthday", e.dob], ["anniversary", e.join]] as const) {
        if (!src || src.slice(5) === "02-29") continue;
        const d = next(src.slice(5)), days = Math.round((d.getTime() - now.getTime()) / 86400000), years = d.getUTCFullYear() - Number(src.slice(0, 4));
        if (days <= 30 && years >= 1) events.push({ id: e.id, name: e.name, photo: e.photo, kind, date: d.toISOString().slice(0, 10), days, years });
      }
    }
    events.sort((a, b) => a.days - b.days);
    return { attendance, payroll, trend, week, events: events.slice(0, 8) };
  });
}
