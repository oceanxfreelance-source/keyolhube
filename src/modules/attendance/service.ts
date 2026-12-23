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

import { hrAccess, todayIn, type Access } from "@/modules/hr/service";
import { WEEKEND } from "@/modules/hr/days";
import { DEFAULT_RATES, monthBounds } from "@/modules/payroll/calc";
import { seal, unseal } from "@/lib/sealed";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { networkKey, newQrSecret, onOfficeNetwork, printedCode, rotatingCode, verifyCode } from "./proof";

const A = schema.attendanceRecords;
export const ATTENDANCE_LABEL = { present: "Present", late: "Late", half_day: "Half day", absent: "Absent", off: "Day off" } as const;
export type AttendanceStatus = keyof typeof ATTENDANCE_LABEL;

export async function payrollSettingsTx(tx: Tx) {
  const [s] = await tx.select().from(schema.payrollSettings);
  return s ?? { ...DEFAULT_RATES, workStart: "08:00:00", lateAfterMinutes: 15, checkinMethod: "wifi_or_qr" as const, officeNetworks: [] as { ip: string; label: string }[], qrSecretEnc: null, qrAllowPrinted: false, qrPrintedVersion: 1, autoPrepareDay: null as number | null, autoPrepareUser: null as string | null };
}
function nowIn(timeZone: string) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  return p.slice(0, 5);
}
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const mayRecord = (ctx: OrgContext, a: Access, employeeId: string) => !ctx.support && (can(ctx, "attendance.manage") || a.reports.includes(employeeId));

// ---------------------------------------------------------------- check-in rules
export const CHECKIN_METHOD_LABEL = { wifi_or_qr: "Office Wi-Fi or office QR code", wifi: "Office Wi-Fi only", qr: "Office QR code only" } as const;
type Settings = Awaited<ReturnType<typeof payrollSettingsTx>>;

/** Which way this check-in is proven, or why it is refused. */
function proveAtOffice(ctx: OrgContext, s: Settings, code?: string | null): "wifi" | "qr" {
  const m = s.checkinMethod;
  const wifiOk = (m === "wifi" || m === "wifi_or_qr") && onOfficeNetwork(ctx.request.ip, s.officeNetworks);
  if (wifiOk) return "wifi";
  if (m === "qr" || m === "wifi_or_qr") {
    const q = verifyCode(code, ctx.org.id, s.qrSecretEnc ? unseal(s.qrSecretEnc) : null, { allowPrinted: s.qrAllowPrinted, printedVersion: s.qrPrintedVersion });
    if (q.ok) return "qr";
    if (m === "qr" || code) throw new ForbiddenError(q.reason);
  }
  throw new ForbiddenError(m === "wifi" ? "Connect to the office Wi-Fi to check in. Your phone is on a different network (turn off mobile data if it is on)."
    : "Connect to the office Wi-Fi, or scan the QR code at the office, to check in.");
}

/** What the check-in card should offer this person right now. */
export async function checkinOptions(ctx: OrgContext) {
  requireFeature(ctx, "attendance");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await payrollSettingsTx(tx);
    const onWifi = onOfficeNetwork(ctx.request.ip, s.officeNetworks);
    return { method: s.checkinMethod, onWifi, needsQr: s.checkinMethod === "qr" || (s.checkinMethod === "wifi_or_qr" && !onWifi), blocked: s.checkinMethod === "wifi" && !onWifi };
  });
}

export async function getCheckinSettings(ctx: OrgContext) {
  requireFeature(ctx, "attendance");
  if (!can(ctx, "attendance.manage") && !can(ctx, "settings.manage")) throw new ForbiddenError("You cannot change check-in rules.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await payrollSettingsTx(tx);
    return { method: s.checkinMethod, networks: s.officeNetworks, allowPrinted: s.qrAllowPrinted, printedVersion: s.qrPrintedVersion, hasQr: !!s.qrSecretEnc, currentNetwork: networkKey(ctx.request.ip) };
  });
}
function requireRules(ctx: OrgContext) {
  requireFeature(ctx, "attendance");
  requireWrite(ctx, can(ctx, "settings.manage") ? "settings.manage" : "attendance.manage");
}
async function upsertSettings(tx: Tx, ctx: OrgContext, set: Partial<typeof schema.payrollSettings.$inferInsert>) {
  await tx.insert(schema.payrollSettings).values({ orgId: ctx.org.id, ...DEFAULT_RATES, workStart: "08:00", lateAfterMinutes: 15, ...set }).onConflictDoUpdate({ target: schema.payrollSettings.orgId, set: { ...set, updatedAt: new Date() } });
}
export async function saveCheckinRules(ctx: OrgContext, input: unknown) {
  requireRules(ctx);
  const d = parse(z.object({ method: z.enum(["wifi", "qr", "wifi_or_qr"]), allowPrinted: z.union([z.literal("on"), z.literal(""), z.boolean()]).optional().transform((v) => v === true || v === "on") }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await payrollSettingsTx(tx);
    if (d.method === "wifi" && s.officeNetworks.length === 0) throw new ValidationError("Add the office Wi-Fi network first: open this page while connected to the office Wi-Fi and press “Add this network”.", { method: "No office network yet" });
    const set: Partial<typeof schema.payrollSettings.$inferInsert> = { checkinMethod: d.method, qrAllowPrinted: d.allowPrinted };
    if ((d.method === "qr" || d.method === "wifi_or_qr") && !s.qrSecretEnc) set.qrSecretEnc = seal(newQrSecret());
    await upsertSettings(tx, ctx, set);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.checkin_rules_changed", subjectType: "payroll_settings", subjectId: ctx.org.id, before: { method: s.checkinMethod, allowPrinted: s.qrAllowPrinted }, after: d, ...ctx.request });
  });
}
export async function addOfficeNetwork(ctx: OrgContext, input: unknown) {
  requireRules(ctx);
  const d = parse(z.object({ label: z.string().trim().min(2, "Give it a name, e.g. Head office Wi-Fi").max(60) }), input);
  const key = networkKey(ctx.request.ip);
  if (!key) throw new ValidationError("Your internet address could not be read. Try again from the office Wi-Fi.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await payrollSettingsTx(tx);
    if (s.officeNetworks.some((n) => n.ip === key)) throw new ConflictError("This network is already registered.");
    if (s.officeNetworks.length >= 20) throw new ValidationError("You can register up to 20 office networks.");
    await upsertSettings(tx, ctx, { officeNetworks: [...s.officeNetworks, { ip: key, label: d.label }] });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.office_network_added", subjectType: "payroll_settings", subjectId: ctx.org.id, after: { ip: key, label: d.label }, ...ctx.request });
  });
}
export async function removeOfficeNetwork(ctx: OrgContext, ip: string) {
  requireRules(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await payrollSettingsTx(tx);
    const left = s.officeNetworks.filter((n) => n.ip !== ip);
    if (left.length === 0 && s.checkinMethod === "wifi") throw new ValidationError("This is the last office network. Change the check-in rule first, or staff could not check in at all.");
    await upsertSettings(tx, ctx, { officeNetworks: left });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.office_network_removed", subjectType: "payroll_settings", subjectId: ctx.org.id, before: { ip }, ...ctx.request });
  });
}
/** Replace the printed QR code (old posters stop working), or create the QR secret. */
export async function renewPrintedQr(ctx: OrgContext) {
  requireRules(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await payrollSettingsTx(tx);
    await upsertSettings(tx, ctx, { qrPrintedVersion: s.qrPrintedVersion + 1, qrSecretEnc: s.qrSecretEnc ?? seal(newQrSecret()) });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.printed_qr_renewed", subjectType: "payroll_settings", subjectId: ctx.org.id, after: { version: s.qrPrintedVersion + 1 }, ...ctx.request });
  });
}
/** The code to show on the office screen or poster. Only for people who manage attendance. */
export async function officeQrCode(ctx: OrgContext, kind: "rotating" | "printed") {
  requireFeature(ctx, "attendance");
  if (!can(ctx, "attendance.manage") || ctx.support) throw new ForbiddenError("Only HR can open the office QR code.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    let s = await payrollSettingsTx(tx);
    if (!s.qrSecretEnc) { await upsertSettings(tx, ctx, { qrSecretEnc: seal(newQrSecret()) }); s = await payrollSettingsTx(tx); }
    const secret = unseal(s.qrSecretEnc!);
    return { code: kind === "rotating" ? rotatingCode(ctx.org.id, secret) : printedCode(ctx.org.id, secret, s.qrPrintedVersion), method: s.checkinMethod, allowPrinted: s.qrAllowPrinted, version: s.qrPrintedVersion };
  });
}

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

export async function checkIn(ctx: OrgContext, code?: string | null) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const today = todayIn(ctx.org.timeZone), time = nowIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) throw new ValidationError("Your user account is not linked to an employee record. Ask HR to link it.");
    const [existing] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, today)));
    if (existing?.checkIn) throw new ValidationError(`You already checked in at ${existing.checkIn.slice(0, 5)}.`);
    const s = await payrollSettingsTx(tx);
    const via = proveAtOffice(ctx, s, code);
    const status: AttendanceStatus = minutes(time) > minutes(s.workStart) + s.lateAfterMinutes ? "late" : "present";
    const proof = { checkInMethod: via, checkInIp: ctx.request.ip };
    if (existing) await tx.update(A).set({ checkIn: time, status, source: "self", ...proof, updatedAt: new Date() }).where(eq(A.id, existing.id));
    else await tx.insert(A).values({ orgId: ctx.org.id, employeeId: a.me.id, workDate: today, status, checkIn: time, source: "self", ...proof, recordedBy: ctx.user.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.checked_in", subjectType: "employee", subjectId: a.me.id, after: { date: today, time, status, via }, ...ctx.request });
    return { time, status, via };
  });
}

export async function checkOut(ctx: OrgContext, code?: string | null) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const today = todayIn(ctx.org.timeZone), time = nowIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) throw new ValidationError("Your user account is not linked to an employee record.");
    const [r] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, today)));
    if (!r?.checkIn) throw new ValidationError("Check in first.");
    if (r.checkOut) throw new ValidationError(`You already checked out at ${r.checkOut.slice(0, 5)}.`);
    const via = proveAtOffice(ctx, await payrollSettingsTx(tx), code);
    await tx.update(A).set({ checkOut: time, checkOutMethod: via, checkOutIp: ctx.request.ip, updatedAt: new Date() }).where(eq(A.id, r.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.checked_out", subjectType: "employee", subjectId: a.me.id, after: { date: today, time, via }, ...ctx.request });
    return { time, via };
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
