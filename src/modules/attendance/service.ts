// Attendance: daily records per employee, self check-in and check-out, overtime hours, and a
// monthly grid for managers and HR. Records feed payroll (overtime and unexplained absences).
// Anyone with attendance.manage can record for anyone; a manager can record for their direct
// reports; an employee can only check themselves in and out.
import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { optionalText, parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature } from "@/modules/access/guards";
import { hrAccess, todayIn, type Access } from "@/modules/hr/service";
import { WEEKEND } from "@/modules/hr/days";
import { DEFAULT_RATES, monthBounds } from "@/modules/payroll/calc";

const A = schema.attendanceRecords;
export const ATTENDANCE_LABEL = { present: "Present", late: "Late", half_day: "Half day", absent: "Absent", off: "Day off" } as const;
export type AttendanceStatus = keyof typeof ATTENDANCE_LABEL;

export async function payrollSettingsTx(tx: Tx) {
  const [s] = await tx.select().from(schema.payrollSettings);
  return s ?? { ...DEFAULT_RATES, workStart: "08:00:00", lateAfterMinutes: 15 };
}
function nowIn(timeZone: string) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  return p.slice(0, 5);
}
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const mayRecord = (ctx: OrgContext, a: Access, employeeId: string) => !ctx.support && (can(ctx, "attendance.manage") || a.reports.includes(employeeId));

// ---------------------------------------------------------------- self-service
export async function myAttendanceToday(ctx: OrgContext) {
  requireFeature(ctx, "attendance");
  const today = todayIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) return { me: null, today, record: null, recent: [] };
    const [record] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, today)));
    const from = new Date(`${today}T00:00:00Z`); from.setUTCDate(from.getUTCDate() - 13);
    const recent = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), gte(A.workDate, from.toISOString().slice(0, 10)), lte(A.workDate, today))).orderBy(asc(A.workDate));
    return { me: { id: a.me.id, name: a.me.fullName }, today, record: record ?? null, recent };
  });
}

export async function checkIn(ctx: OrgContext) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const today = todayIn(ctx.org.timeZone), time = nowIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) throw new ValidationError("Your user account is not linked to an employee record. Ask HR to link it.");
    const [existing] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, today)));
    if (existing?.checkIn) throw new ValidationError(`You already checked in at ${existing.checkIn.slice(0, 5)}.`);
    const s = await payrollSettingsTx(tx);
    const status: AttendanceStatus = minutes(time) > minutes(s.workStart) + s.lateAfterMinutes ? "late" : "present";
    if (existing) await tx.update(A).set({ checkIn: time, status, source: "self", updatedAt: new Date() }).where(eq(A.id, existing.id));
    else await tx.insert(A).values({ orgId: ctx.org.id, employeeId: a.me.id, workDate: today, status, checkIn: time, source: "self", recordedBy: ctx.user.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.checked_in", subjectType: "employee", subjectId: a.me.id, after: { date: today, time, status }, ...ctx.request });
    return { time, status };
  });
}

export async function checkOut(ctx: OrgContext) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const today = todayIn(ctx.org.timeZone), time = nowIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) throw new ValidationError("Your user account is not linked to an employee record.");
    const [r] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, today)));
    if (!r?.checkIn) throw new ValidationError("Check in first.");
    if (r.checkOut) throw new ValidationError(`You already checked out at ${r.checkOut.slice(0, 5)}.`);
    await tx.update(A).set({ checkOut: time, updatedAt: new Date() }).where(eq(A.id, r.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.checked_out", subjectType: "employee", subjectId: a.me.id, after: { date: today, time }, ...ctx.request });
    return { time };
  });
}

// ---------------------------------------------------------------- manager / HR
const timeInput = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour time, e.g. 08:30")]).optional().transform((v) => v || null);
export const attendanceSchema = z.object({
  employeeId: uuid, workDate: z.iso.date("Enter a date"),
  status: z.enum(["present", "late", "half_day", "absent", "off"]),
  checkIn: timeInput, checkOut: timeInput,
  overtimeHours: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Hours, e.g. 2 or 1.5").optional().transform((v) => v || "0"),
  overtimeHoliday: z.union([z.literal("on"), z.literal(""), z.boolean()]).optional().transform((v) => v === true || v === "on"),
  note: optionalText(500),
});
export async function setAttendance(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "attendance");
  const d = parse(attendanceSchema, input);
  if (Number(d.overtimeHours) > 16) throw new ValidationError("Overtime above 16 hours in a day is not allowed.", { overtimeHours: "Too many hours" });
  if (d.checkIn && d.checkOut && d.checkOut < d.checkIn) throw new ValidationError("Check-out is before check-in.", { checkOut: "Before check-in" });
  if (d.workDate > todayIn(ctx.org.timeZone)) throw new ValidationError("Attendance cannot be recorded for a future date.", { workDate: "In the future" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (a.me?.id === d.employeeId && !can(ctx, "attendance.manage")) throw new ForbiddenError("Use check in and check out for your own attendance.");
    if (!mayRecord(ctx, a, d.employeeId)) throw new ForbiddenError("Only HR or the employee's manager can record their attendance.");
    const [emp] = await tx.select({ id: schema.employees.id, join: schema.employees.joinDate }).from(schema.employees).where(eq(schema.employees.id, d.employeeId));
    if (!emp) throw new NotFoundError("Employee not found.");
    if (d.workDate < emp.join) throw new ValidationError("That date is before the employee joined.", { workDate: "Before joining" });
    const [locked] = await tx.select({ id: schema.payrollRuns.id }).from(schema.payrollRuns)
      .where(and(eq(schema.payrollRuns.periodStart, `${d.workDate.slice(0, 7)}-01`), inArray(schema.payrollRuns.status, ["approved", "paid"])));
    if (locked) throw new ConflictError("Payroll for this month is approved, so its attendance is locked.");
    const [before] = await tx.select().from(A).where(and(eq(A.employeeId, d.employeeId), eq(A.workDate, d.workDate)));
    const values = { status: d.status, checkIn: d.checkIn, checkOut: d.checkOut, overtimeHours: d.overtimeHours, overtimeHoliday: d.overtimeHoliday, note: d.note, source: "manual" as const, recordedBy: ctx.user.id, updatedAt: new Date() };
    if (before) await tx.update(A).set(values).where(eq(A.id, before.id));
    else await tx.insert(A).values({ orgId: ctx.org.id, employeeId: d.employeeId, workDate: d.workDate, ...values });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: before ? "attendance.corrected" : "attendance.recorded", subjectType: "employee", subjectId: d.employeeId,
      before: before ? { status: before.status, checkIn: before.checkIn, checkOut: before.checkOut, overtime: before.overtimeHours } : undefined, after: { date: d.workDate, status: d.status, checkIn: d.checkIn, checkOut: d.checkOut, overtime: d.overtimeHours }, ...ctx.request });
  });
}

/** The month grid: employees the user may see, one cell per day, plus approved leave and holidays. */
export async function attendanceMonth(ctx: OrgContext, month: string, departmentId?: string) {
  requireFeature(ctx, "attendance");
  const mm = /^\d{4}-\d{2}$/.test(month) ? month : todayIn(ctx.org.timeZone).slice(0, 7);
  const b = monthBounds(mm);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const all = a.all || can(ctx, "attendance.manage");
    const ids = all ? null : [...(a.me ? [a.me.id] : []), ...a.reports];
    if (ids && ids.length === 0) return { month: mm, ...b, employees: [], records: [], leave: [], holidays: [], canRecord: false, locked: false };
    const E = schema.employees;
    const employees = await tx.select({ id: E.id, name: E.fullName, no: E.employeeNo, joinDate: E.joinDate, left: E.terminationDate }).from(E)
      .where(and(ids ? inArray(E.id, ids) : undefined, departmentId ? eq(E.departmentId, departmentId) : undefined, lte(E.joinDate, b.end))).orderBy(asc(E.fullName));
    const live = employees.filter((e) => !e.left || e.left >= b.start);
    const empIds = live.map((e) => e.id);
    const records = empIds.length ? await tx.select().from(A).where(and(inArray(A.employeeId, empIds), gte(A.workDate, b.start), lte(A.workDate, b.end))) : [];
    const L = schema.leaveRequests;
    const leave = empIds.length ? await tx.select({ employeeId: L.employeeId, start: L.startDate, end: L.endDate, code: schema.leaveTypes.code }).from(L).innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, L.leaveTypeId))
      .where(and(inArray(L.employeeId, empIds), eq(L.status, "approved"), lte(L.startDate, b.end), gte(L.endDate, b.start))) : [];
    const holidays = await tx.select().from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, b.start), lte(schema.publicHolidays.holidayDate, b.end)));
    const [run] = await tx.select({ status: schema.payrollRuns.status }).from(schema.payrollRuns).where(and(eq(schema.payrollRuns.periodStart, b.start), inArray(schema.payrollRuns.status, ["approved", "paid"])));
    return { month: mm, ...b, employees: live.map((e) => ({ ...e, canRecord: mayRecord(ctx, a, e.id) && e.id !== a.me?.id || (can(ctx, "attendance.manage") && !ctx.support) })), records, leave, holidays, canRecord: all && !ctx.support, locked: !!run };
  });
}

/** Per-employee totals for a month, used by payroll: overtime hours and unexplained absences. */
export async function attendanceTotalsTx(tx: Tx, month: string) {
  const b = monthBounds(month);
  const rows = await tx.select().from(A).where(and(gte(A.workDate, b.start), lte(A.workDate, b.end), ne(A.status, "off")));
  const out = new Map<string, { overtime: number; holidayOvertime: number; absent: number; late: number; present: number }>();
  for (const r of rows) {
    const t = out.get(r.employeeId) ?? { overtime: 0, holidayOvertime: 0, absent: 0, late: 0, present: 0 };
    const wd = new Date(`${r.workDate}T00:00:00Z`).getUTCDay();
    const ot = Number(r.overtimeHours);
    if (r.overtimeHoliday || WEEKEND.includes(wd) && wd === 5) t.holidayOvertime += ot; else t.overtime += ot;
    if (r.status === "absent") t.absent += 1;
    else if (r.status === "half_day") { t.absent += 0.5; t.present += 0.5; }
    else { t.present += 1; if (r.status === "late") t.late += 1; }
    out.set(r.employeeId, t);
  }
  return out;
}
