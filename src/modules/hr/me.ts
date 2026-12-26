// "My day": everything an employee needs on their phone in one call: today (shift, holiday, leave,
// check-in), this week at a glance, recent check-ins and outs, leave balances, the latest payslip,
// open requests, and their own attendance insights for the year. Their own record only.
import "server-only";
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import { type OrgContext } from "@/modules/access/context";
import { todayIn } from "./service";
import { WEEKEND } from "./days";

const E = schema.employees, A = schema.attendanceRecords, L = schema.leaveRequests;
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const mins = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);

export type DayKind = "present" | "late" | "half_day" | "absent" | "off" | "leave" | "holiday" | "weekend" | "missing" | "future" | "none";

export async function myDay(ctx: OrgContext) {
  if (!ctx.memberId || !ctx.features.has("hr")) return null;
  const today = todayIn(ctx.org.timeZone), year = today.slice(0, 4);
  const att = ctx.features.has("attendance");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [me] = await tx.select({ e: E, dept: schema.departments.name }).from(E).leftJoin(schema.departments, eq(schema.departments.id, E.departmentId)).where(eq(E.memberId, ctx.memberId!));
    if (!me) return null;
    const e = me.e;
    // This week, Sunday to Saturday.
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay(), weekStart = addDays(today, -dow), weekEnd = addDays(weekStart, 6);
    const sixAgo = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); sixAgo.setUTCMonth(sixAgo.getUTCMonth() - 5);
    const rangeStart = [sixAgo.toISOString().slice(0, 10), `${year}-01-01`].sort()[0]!;
    const [recs, holidays, leave, roster] = await Promise.all([
      att ? tx.select().from(A).where(and(eq(A.employeeId, e.id), gte(A.workDate, rangeStart < weekStart ? rangeStart : weekStart), lte(A.workDate, weekEnd))).orderBy(asc(A.workDate)) : Promise.resolve([]),
      tx.select({ d: schema.publicHolidays.holidayDate, n: schema.publicHolidays.name }).from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, weekStart), lte(schema.publicHolidays.holidayDate, weekEnd))),
      tx.select({ s: L.startDate, t: L.endDate, status: L.status, type: schema.leaveTypes.name }).from(L).innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, L.leaveTypeId))
        .where(and(eq(L.employeeId, e.id), inArray(L.status, ["approved", "pending"]), lte(L.startDate, weekEnd), gte(L.endDate, weekStart))),
      att ? tx.select({ d: schema.rosterEntries.workDate, s: schema.shifts }).from(schema.rosterEntries).leftJoin(schema.shifts, eq(schema.shifts.id, schema.rosterEntries.shiftId))
        .where(and(eq(schema.rosterEntries.employeeId, e.id), gte(schema.rosterEntries.workDate, weekStart), lte(schema.rosterEntries.workDate, weekEnd))) : Promise.resolve([]),
    ]);
    const byDate = new Map(recs.map((r) => [r.workDate, r]));
    // Expected working days for the insights: from the first attendance record (or joining), skipping
    // weekends or rostered days off, public holidays and approved leave. A missing day counts as absent.
    const firstRec = recs.find((r) => r.workDate >= rangeStart)?.workDate ?? null;
    const [allHol, allLeave, allRoster] = firstRec ? await Promise.all([
      tx.select({ d: schema.publicHolidays.holidayDate }).from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, firstRec), lte(schema.publicHolidays.holidayDate, today))),
      tx.select({ s: L.startDate, t: L.endDate }).from(L).where(and(eq(L.employeeId, e.id), eq(L.status, "approved"), lte(L.startDate, today), gte(L.endDate, firstRec))),
      tx.select({ d: schema.rosterEntries.workDate, s: schema.rosterEntries.shiftId }).from(schema.rosterEntries).where(and(eq(schema.rosterEntries.employeeId, e.id), gte(schema.rosterEntries.workDate, firstRec), lte(schema.rosterEntries.workDate, today))),
    ]) : [[], [], []];
    const holSet = new Set(allHol.map((h) => h.d)), rosterMap = new Map(allRoster.map((r) => [r.d, r.s]));
    const expected = (fromD: string, toD: string) => {
      const out: string[] = [];
      const start = [fromD, firstRec ?? toD, e.joinDate].sort().at(-1)!;
      for (let d = start; d <= toD; d = addDays(d, 1)) {
        const r = byDate.get(d);
        if (r) { if (r.status !== "off") out.push(d); continue; }
        if (d === today) continue; // today is not over yet
        const ro = rosterMap.get(d);
        const off = ro !== undefined ? ro === null : WEEKEND.includes(new Date(`${d}T00:00:00Z`).getUTCDay());
        if (off || holSet.has(d) || allLeave.some((l) => l.s <= d && l.t >= d)) continue;
        out.push(d);
      }
      return out;
    };
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(weekStart, i), r = byDate.get(date), h = holidays.find((x) => x.d === date), lv = leave.find((x) => x.status === "approved" && x.s <= date && x.t >= date);
      const ro = roster.find((x) => x.d === date), shift = ro ? (ro.s ? { code: ro.s.code, name: ro.s.name, start: ro.s.startTime.slice(0, 5), end: ro.s.endTime.slice(0, 5) } : "off" as const) : null;
      const weekend = shift ? shift === "off" : WEEKEND.includes(new Date(`${date}T00:00:00Z`).getUTCDay());
      let kind: DayKind = r ? (r.checkIn && !r.checkOut && date < today && r.status !== "absent" ? "missing" : r.status) : lv ? "leave" : h ? "holiday" : weekend ? "weekend" : date > today ? "future" : date === today ? "none" : att ? "absent" : "none";
      if (date > today && !r) kind = lv ? "leave" : h ? "holiday" : weekend ? "weekend" : "future";
      return { date, kind, checkIn: r?.checkIn?.slice(0, 5) ?? null, checkOut: r?.checkOut?.slice(0, 5) ?? null, holiday: h?.n ?? null, leave: lv?.type ?? null, shift };
    });
    const todayInfo = week.find((d) => d.date === today)!;
    // Recent check-ins and check-outs, newest first.
    const logs = recs.filter((r) => r.workDate <= today).flatMap((r) => [
      ...(r.checkOut ? [{ date: r.workDate, time: r.checkOut.slice(0, 5), kind: "out" as const, method: r.checkOutMethod }] : []),
      ...(r.checkIn ? [{ date: r.workDate, time: r.checkIn.slice(0, 5), kind: "in" as const, method: r.checkInMethod }] : []),
    ]).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, 6);
    // Insights for the year.
    const yr = recs.filter((r) => r.workDate >= `${year}-01-01` && r.workDate <= today);
    const worked = yr.filter((r) => r.status === "present" || r.status === "late" || r.status === "half_day");
    const hours = worked.map((r) => { const a = mins(r.checkIn), b = mins(r.checkOut); return a != null && b != null ? ((b - a + (b < a ? 1440 : 0)) / 60) : null; }).filter((h): h is number => h != null && h > 0 && h < 20);
    const scheduled = firstRec ? expected(`${year}-01-01`, today).length : 0;
    const insights = att ? {
      rate: scheduled ? Math.round((worked.length / scheduled) * 1000) / 10 : null,
      onTime: worked.length ? Math.round(((worked.length - yr.filter((r) => r.status === "late").length) / worked.length) * 1000) / 10 : null,
      avgHours: hours.length ? Math.round((hours.reduce((t, h) => t + h, 0) / hours.length) * 100) / 100 : null,
      present: worked.length, late: yr.filter((r) => r.status === "late").length, absent: Math.max(0, scheduled - worked.length),
      missing: yr.filter((r) => r.checkIn && !r.checkOut && r.workDate < today && r.status !== "absent").length,
      avgIn: (() => { const v = worked.map((r) => mins(r.checkIn)).filter((x): x is number => x != null); if (!v.length) return null; const a = Math.round(v.reduce((t, x) => t + x, 0) / v.length); return `${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`; })(),
      months: Array.from({ length: 6 }, (_, i) => {
        const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 5 + i); const mm = d.toISOString().slice(0, 7);
        const end = addDays(new Date(Date.UTC(Number(mm.slice(0, 4)), Number(mm.slice(5, 7)), 1)).toISOString().slice(0, 10), -1);
        const exp = firstRec && end >= firstRec ? expected(`${mm}-01`, end < today ? end : today) : [];
        const w = recs.filter((r) => r.workDate.startsWith(mm) && r.workDate <= today && (r.status === "present" || r.status === "late" || r.status === "half_day")).length;
        return { month: mm, rate: exp.length ? Math.round((w / exp.length) * 100) : null, late: recs.filter((r) => r.workDate.startsWith(mm) && r.status === "late").length };
      }),
    } : null;
    // Latest payslip and open requests.
    const payslip = ctx.features.has("payroll") ? (await tx.select({ id: schema.payslips.id, period: schema.payrollRuns.periodStart, net: schema.payslips.net, gross: schema.payslips.gross, deductions: schema.payslips.totalDeductions, status: schema.payrollRuns.status })
      .from(schema.payslips).innerJoin(schema.payrollRuns, eq(schema.payrollRuns.id, schema.payslips.runId))
      .where(and(eq(schema.payslips.employeeId, e.id), inArray(schema.payrollRuns.status, ["approved", "paid"]))).orderBy(desc(schema.payrollRuns.periodStart)).limit(1))[0] ?? null : null;
    const pendingLeave = (await tx.select({ id: L.id }).from(L).where(and(eq(L.employeeId, e.id), eq(L.status, "pending")))).length;
    const pendingFix = att ? (await tx.select({ id: schema.attendanceAmendments.id }).from(schema.attendanceAmendments).where(and(eq(schema.attendanceAmendments.employeeId, e.id), eq(schema.attendanceAmendments.status, "pending")))).length : 0;
    return {
      me: { id: e.id, name: e.fullName, preferred: e.preferredName, job: e.jobTitle, dept: me.dept, no: e.employeeNo, joined: e.joinDate, photo: e.photoFileId },
      today, todayInfo, week, logs, insights, payslip, pending: { leave: pendingLeave, fix: pendingFix },
    };
  });
}
