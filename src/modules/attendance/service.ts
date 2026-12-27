// Attendance: daily records per employee, self check-in and check-out, overtime hours, and a
// monthly grid for managers and HR. Records feed payroll (overtime and unexplained absences).
// Anyone with attendance.manage can record for anyone; a manager can record for their direct
// reports; an employee can only check themselves in and out.
import { and, asc, desc, eq, gte, inArray, lte, ne } from "drizzle-orm";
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
import { isOvernight, dayFigures, type HoursRules } from "./rules";
import { rosterDayTx, rosterDaysTx } from "./roster";
import { networkKey, newQrSecret, onOfficeNetwork, printedCode, rotatingCode, scanPass, verifyCode, verifyScanPass } from "./proof";

const A = schema.attendanceRecords;
export const ATTENDANCE_LABEL = { present: "Present", late: "Late", half_day: "Half day", absent: "Absent", off: "Day off" } as const;
export type AttendanceStatus = keyof typeof ATTENDANCE_LABEL;

export async function payrollSettingsTx(tx: Tx) {
  const [s] = await tx.select().from(schema.payrollSettings);
  return s ?? { ...DEFAULT_RATES, workStart: "08:00:00", lateAfterMinutes: 15, checkinMethod: "wifi_or_qr" as const, officeNetworks: [] as { ip: string; label: string }[], qrSecretEnc: null, qrAllowPrinted: false, qrPrintedVersion: 1, autoPrepareDay: null as number | null, autoPrepareUser: null as string | null,
    workEnd: "14:00:00", overtimeAfterHours: "6.00", overtimeMinMinutes: 30, overtimeRoundMinutes: 15, autoOvertime: true, payPeriodStartDay: 1 };
}
function nowIn(timeZone: string) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  return p.slice(0, 5);
}
export const mayRecord = (ctx: OrgContext, a: Access, employeeId: string) => !ctx.support && (can(ctx, "attendance.manage") || a.reports.includes(employeeId));

// ---------------------------------------------------------------- check-in rules
export const CHECKIN_METHOD_LABEL = { wifi_or_qr: "Office Wi-Fi or office QR code", wifi: "Office Wi-Fi only", qr: "Office QR code only (works on mobile data)" } as const;
type Settings = Awaited<ReturnType<typeof payrollSettingsTx>>;

/** Which way this check-in is proven, or why it is refused. */
function proveAtOffice(ctx: OrgContext, s: Settings, code?: string | null, pass?: string | null): "wifi" | "qr" {
  const m = s.checkinMethod;
  const wifiOk = (m === "wifi" || m === "wifi_or_qr") && onOfficeNetwork(ctx.request.ip, s.officeNetworks);
  if (wifiOk) return "wifi";
  if (m === "qr" || m === "wifi_or_qr") {
    const secret = s.qrSecretEnc ? unseal(s.qrSecretEnc) : null;
    const q = verifyCode(code, ctx.org.id, secret, { allowPrinted: s.qrAllowPrinted, printedVersion: s.qrPrintedVersion });
    if (q.ok && !verifyScanPass(pass, ctx.org.id, ctx.user.id, secret)) throw new ForbiddenError("Scan the office QR code with the scanner inside OceanX HR (Attendance → Scan office QR), not the phone camera app.");
    if (q.ok) return "qr";
    if (m === "qr" || code) throw new ForbiddenError(q.reason);
  }
  throw new ForbiddenError(m === "wifi" ? "Connect to the office Wi-Fi to check in. Your phone is on a different network (turn off mobile data if it is on)."
    : "Connect to the office Wi-Fi, or scan the QR code at the office, to check in.");
}

/** A short-lived scan pass for this person, issued when they open the in-app scanner. */
export async function startScan(ctx: OrgContext) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await payrollSettingsTx(tx);
    if (s.checkinMethod === "wifi") throw new ForbiddenError("This office checks in by Wi-Fi only.");
    if (!s.qrSecretEnc) throw new ConflictError("The office QR screen has not been set up yet. Ask HR to open it.");
    return scanPass(ctx.org.id, ctx.user.id, unseal(s.qrSecretEnc));
  });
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
    return { method: s.checkinMethod, networks: s.officeNetworks, allowPrinted: s.qrAllowPrinted, printedVersion: s.qrPrintedVersion, hasQr: !!s.qrSecretEnc, currentNetwork: networkKey(ctx.request.ip), hours: hoursRules(s), autoOvertime: s.autoOvertime };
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

// ---------------------------------------------------------------- office hours and overtime rules
export function hoursRules(s: Settings): HoursRules {
  return { workStart: String(s.workStart).slice(0, 5), workEnd: String(s.workEnd).slice(0, 5), lateAfterMinutes: s.lateAfterMinutes, overtimeAfterHours: String(s.overtimeAfterHours), overtimeMinMinutes: s.overtimeMinMinutes, overtimeRoundMinutes: s.overtimeRoundMinutes };
}
export async function isHoliday(tx: Tx, date: string) {
  return (await tx.select({ id: schema.publicHolidays.id }).from(schema.publicHolidays).where(eq(schema.publicHolidays.holidayDate, date))).length > 0;
}
/** Overtime to store after a check-out or correction, unless HR entered overtime by hand. */
function autoOvertime(s: Settings, r: { overtimeSource: "auto" | "manual"; overtimeHours: string } | undefined, f: ReturnType<typeof dayFigures>) {
  if (!s.autoOvertime) return {};
  if (r && r.overtimeSource === "manual" && Number(r.overtimeHours) > 0) return {};
  return { overtimeHours: f.overtimeHours, overtimeHoliday: f.holiday, overtimeSource: "auto" as const };
}
const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "24-hour time, e.g. 08:00");
export const officeHoursSchema = z.object({
  workStart: hm, workEnd: hm,
  lateAfterMinutes: z.coerce.number().int().min(0, "0 to 240").max(240, "0 to 240"),
  overtimeAfterHours: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Hours, e.g. 6 or 7.5").refine((v) => Number(v) >= 1 && Number(v) <= 16, "Between 1 and 16"),
  overtimeMinMinutes: z.coerce.number().int().min(0).max(240),
  overtimeRoundMinutes: z.coerce.number().int().refine((v) => [1, 5, 10, 15, 30, 60].includes(v), "Choose a rounding step"),
  autoOvertime: z.union([z.literal("on"), z.literal(""), z.boolean()]).optional().transform((v) => v === true || v === "on"),
});
export async function saveOfficeHours(ctx: OrgContext, input: unknown) {
  requireRules(ctx);
  const d = parse(officeHoursSchema, input);
  if (d.workEnd <= d.workStart) throw new ValidationError("The official end time must be after the start time.", { workEnd: "After the start" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const before = await payrollSettingsTx(tx);
    await upsertSettings(tx, ctx, d);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.hours_changed", subjectType: "payroll_settings", subjectId: ctx.org.id,
      before: { ...hoursRules(before), autoOvertime: before.autoOvertime }, after: d, ...ctx.request });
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

export async function checkIn(ctx: OrgContext, code?: string | null, pass?: string | null) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const today = todayIn(ctx.org.timeZone), time = nowIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) throw new ValidationError("Your user account is not linked to an employee record. Ask HR to link it.");
    const [existing] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, today)));
    if (existing?.checkIn) throw new ValidationError(`You already checked in at ${existing.checkIn.slice(0, 5)}.`);
    const s = await payrollSettingsTx(tx);
    const via = proveAtOffice(ctx, s, code, pass);
    const status: AttendanceStatus = dayFigures(today, time, null, hoursRules(s), await isHoliday(tx, today), await rosterDayTx(tx, a.me.id, today)).late ? "late" : "present";
    const proof = { checkInMethod: via, checkInIp: ctx.request.ip };
    if (existing) await tx.update(A).set({ checkIn: time, status, source: "self", ...proof, updatedAt: new Date() }).where(eq(A.id, existing.id));
    else await tx.insert(A).values({ orgId: ctx.org.id, employeeId: a.me.id, workDate: today, status, checkIn: time, source: "self", ...proof, recordedBy: ctx.user.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.checked_in", subjectType: "employee", subjectId: a.me.id, after: { date: today, time, status, via }, ...ctx.request });
    return { time, status, via };
  });
}

export async function checkOut(ctx: OrgContext, code?: string | null, pass?: string | null) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const today = todayIn(ctx.org.timeZone), time = nowIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) throw new ValidationError("Your user account is not linked to an employee record.");
    let [r] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, today)));
    let day = today;
    if (!r?.checkIn) {
      // A night shift that started yesterday ends this morning.
      const y = new Date(`${today}T00:00:00Z`); y.setUTCDate(y.getUTCDate() - 1); const yd = y.toISOString().slice(0, 10);
      const [open] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, yd)));
      if (open?.checkIn && !open.checkOut && isOvernight(await rosterDayTx(tx, a.me.id, yd))) { r = open; day = yd; }
    }
    if (!r?.checkIn) throw new ValidationError("Check in first.");
    if (r.checkOut) throw new ValidationError(`You already checked out at ${r.checkOut.slice(0, 5)}.`);
    const s = await payrollSettingsTx(tx);
    const via = proveAtOffice(ctx, s, code, pass);
    const f = dayFigures(day, r.checkIn.slice(0, 5), time, hoursRules(s), await isHoliday(tx, day), await rosterDayTx(tx, a.me.id, day));
    const ot = autoOvertime(s, r, f);
    await tx.update(A).set({ checkOut: time, checkOutMethod: via, checkOutIp: ctx.request.ip, overnight: day !== today, ...ot, updatedAt: new Date() }).where(eq(A.id, r.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.checked_out", subjectType: "employee", subjectId: a.me.id, after: { date: day, time, via, overnight: day !== today }, ...ctx.request });
    return { time, via };
  });
}

// ---------------------------------------------------------------- manager / HR
const timeInput = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour time, e.g. 08:30")]).optional().transform((v) => v || null);
export const attendanceSchema = z.object({
  employeeId: uuid, workDate: z.iso.date("Enter a date"),
  status: z.enum(["present", "late", "half_day", "absent", "off"]),
  checkIn: timeInput, checkOut: timeInput,
  // Left empty: calculated from the times under the office's overtime rules.
  overtimeHours: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Hours, e.g. 2 or 1.5").optional().or(z.literal("")).transform((v) => v || null),
  overtimeHoliday: z.union([z.literal("on"), z.literal(""), z.boolean()]).optional().transform((v) => v === true || v === "on"),
  note: optionalText(500),
});
export async function setAttendance(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "attendance");
  const d = parse(attendanceSchema, input);
  if (d.overtimeHours && Number(d.overtimeHours) > 16) throw new ValidationError("Overtime above 16 hours in a day is not allowed.", { overtimeHours: "Too many hours" });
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
    const st = await payrollSettingsTx(tx);
    const roster = await rosterDayTx(tx, d.employeeId, d.workDate);
    const overnight = !!(d.checkIn && d.checkOut && d.checkOut < d.checkIn);
    if (overnight && !isOvernight(roster)) throw new ValidationError("Check-out is before check-in. For a night shift, roster them on a shift that runs past midnight.", { checkOut: "Before check-in" });
    const f = dayFigures(d.workDate, d.checkIn, d.checkOut, hoursRules(st), await isHoliday(tx, d.workDate), roster);
    const ot = d.overtimeHours != null
      ? { overtimeHours: d.overtimeHours, overtimeHoliday: d.overtimeHoliday, overtimeSource: "manual" as const }
      : st.autoOvertime ? { overtimeHours: f.overtimeHours, overtimeHoliday: f.holiday, overtimeSource: "auto" as const } : { overtimeHours: "0", overtimeHoliday: false, overtimeSource: "manual" as const };
    const values = { status: d.status, checkIn: d.checkIn, checkOut: d.checkOut, overnight, ...ot, note: d.note, source: "manual" as const, recordedBy: ctx.user.id, updatedAt: new Date() };
    if (before) await tx.update(A).set(values).where(eq(A.id, before.id));
    else await tx.insert(A).values({ orgId: ctx.org.id, employeeId: d.employeeId, workDate: d.workDate, ...values });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: before ? "attendance.corrected" : "attendance.recorded", subjectType: "employee", subjectId: d.employeeId,
      before: before ? { status: before.status, checkIn: before.checkIn, checkOut: before.checkOut, overtime: before.overtimeHours } : undefined, after: { date: d.workDate, status: d.status, checkIn: d.checkIn, checkOut: d.checkOut, overtime: ot.overtimeHours, overtimeSource: ot.overtimeSource }, ...ctx.request });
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
export async function attendanceTotalsTx(tx: Tx, period: string | { start: string; end: string }) {
  const b = typeof period === "string" ? monthBounds(period) : period;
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

// ---------------------------------------------------------------- time amendments
const AM = schema.attendanceAmendments;
export const AMENDMENT_STATUS_LABEL = { pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" } as const;
export async function monthLocked(tx: Tx, date: string) {
  const [locked] = await tx.select({ id: schema.payrollRuns.id }).from(schema.payrollRuns)
    .where(and(lte(schema.payrollRuns.periodFrom, date), gte(schema.payrollRuns.periodTo, date), inArray(schema.payrollRuns.status, ["approved", "paid"])));
  return !!locked;
}
export const amendmentSchema = z.object({
  workDate: z.iso.date("Enter a date"), checkIn: timeInput, checkOut: timeInput,
  reason: z.string().trim().min(3, "Say why the time needs correcting").max(500),
});
/** An employee asks for their own check-in or check-out time to be corrected. */
export async function requestAmendment(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const d = parse(amendmentSchema, input);
  if (!d.checkIn && !d.checkOut) throw new ValidationError("Enter the correct check-in time, check-out time, or both.", { checkIn: "Required" });
  if (d.checkIn && d.checkOut && d.checkOut <= d.checkIn) throw new ValidationError("Check-out must be after check-in.", { checkOut: "After check-in" });
  const today = todayIn(ctx.org.timeZone);
  if (d.workDate > today) throw new ValidationError("You can only correct today or earlier.", { workDate: "In the future" });
  const oldest = new Date(`${today}T00:00:00Z`); oldest.setUTCDate(oldest.getUTCDate() - 45);
  if (d.workDate < oldest.toISOString().slice(0, 10)) throw new ValidationError("Corrections older than 45 days must be made by HR.", { workDate: "Too old" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) throw new ValidationError("Your user account is not linked to an employee record.");
    if (await monthLocked(tx, d.workDate)) throw new ConflictError("Payroll for that month is approved, so its attendance is locked. Speak to HR.");
    const [r] = await tx.select().from(A).where(and(eq(A.employeeId, a.me.id), eq(A.workDate, d.workDate)));
    const inT = d.checkIn ?? r?.checkIn?.slice(0, 5) ?? null, outT = d.checkOut ?? r?.checkOut?.slice(0, 5) ?? null;
    if (inT && outT && outT <= inT) throw new ValidationError("With this change, check-out would be before check-in.", { checkOut: "Before check-in" });
    if (!inT) throw new ValidationError("There is no check-in for that day, so include the check-in time.", { checkIn: "Required" });
    const [pending] = await tx.select({ id: AM.id }).from(AM).where(and(eq(AM.employeeId, a.me.id), eq(AM.workDate, d.workDate), eq(AM.status, "pending")));
    if (pending) throw new ConflictError("You already have a correction waiting for that day. Cancel it first to send a new one.");
    const [row] = await tx.insert(AM).values({ orgId: ctx.org.id, employeeId: a.me.id, workDate: d.workDate, checkIn: d.checkIn, checkOut: d.checkOut, reason: d.reason,
      previous: r ? { checkIn: r.checkIn, checkOut: r.checkOut, status: r.status } : null, requestedBy: ctx.user.id }).returning({ id: AM.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.amendment_requested", subjectType: "employee", subjectId: a.me.id, after: { date: d.workDate, checkIn: d.checkIn, checkOut: d.checkOut, reason: d.reason }, ...ctx.request });
    return row!.id;
  });
}

export async function decideAmendment(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "attendance");
  const d = parse(z.object({ decision: z.enum(["approve", "reject"]), note: optionalText(500) }), input);
  if (d.decision === "reject" && !d.note) throw new ValidationError("Say why the correction is rejected.", { note: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(AM).where(eq(AM.id, parse(uuid, id))).for("update");
    if (!x) throw new NotFoundError("Correction not found.");
    if (x.status !== "pending") throw new ConflictError("This correction has already been decided.");
    const a = await hrAccess(tx, ctx);
    if (a.me?.id === x.employeeId) throw new ForbiddenError("You cannot approve your own time correction.");
    if (!mayRecord(ctx, a, x.employeeId)) throw new ForbiddenError("Only HR or the employee's manager can decide this.");
    if (d.decision === "approve") {
      if (await monthLocked(tx, x.workDate)) throw new ConflictError("Payroll for that month is approved, so its attendance is locked.");
      const st = await payrollSettingsTx(tx);
      const [r] = await tx.select().from(A).where(and(eq(A.employeeId, x.employeeId), eq(A.workDate, x.workDate)));
      const checkIn = x.checkIn ?? r?.checkIn ?? null, checkOut = x.checkOut ?? r?.checkOut ?? null;
      const roster = await rosterDayTx(tx, x.employeeId, x.workDate);
      const f = dayFigures(x.workDate, checkIn?.slice(0, 5) ?? null, checkOut?.slice(0, 5) ?? null, hoursRules(st), await isHoliday(tx, x.workDate), roster);
      const overnight = !!(checkIn && checkOut && checkOut < checkIn && f.overnight);
      const status: AttendanceStatus = f.offDay ? (r?.status === "off" ? "off" : "present") : f.late ? "late" : "present";
      const ot = autoOvertime(st, r, f);
      if (r) await tx.update(A).set({ checkIn, checkOut, overnight, status, ...ot, updatedAt: new Date() }).where(eq(A.id, r.id));
      else await tx.insert(A).values({ orgId: ctx.org.id, employeeId: x.employeeId, workDate: x.workDate, status, checkIn, checkOut, overnight, ...ot, source: "manual", note: "Time correction", recordedBy: ctx.user.id });
    }
    await tx.update(AM).set({ status: d.decision === "approve" ? "approved" : "rejected", decidedBy: ctx.user.id, decidedAt: new Date(), decisionNote: d.note }).where(eq(AM.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: d.decision === "approve" ? "attendance.amendment_approved" : "attendance.amendment_rejected", subjectType: "employee", subjectId: x.employeeId,
      before: x.previous ?? undefined, after: { date: x.workDate, checkIn: x.checkIn, checkOut: x.checkOut, note: d.note }, ...ctx.request });
  });
}

export async function cancelAmendment(ctx: OrgContext, id: string) {
  requireFeature(ctx, "attendance");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(AM).where(eq(AM.id, parse(uuid, id))).for("update");
    if (!x || x.requestedBy !== ctx.user.id) throw new NotFoundError("Correction not found.");
    if (x.status !== "pending") throw new ConflictError("Only a waiting correction can be cancelled.");
    await tx.update(AM).set({ status: "cancelled" }).where(eq(AM.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attendance.amendment_cancelled", subjectType: "employee", subjectId: x.employeeId, after: { date: x.workDate }, ...ctx.request });
  });
}

export type AmendmentRow = { id: string; employeeId: string; employee: string; employeeNo: string; workDate: string; checkIn: string | null; checkOut: string | null; previous: { checkIn: string | null; checkOut: string | null } | null;
  reason: string; status: keyof typeof AMENDMENT_STATUS_LABEL; decidedBy: string | null; decisionNote: string | null; createdAt: Date; canDecide: boolean; canCancel: boolean };
/** Mine: my own requests. Team: requests I may decide (my reports, or everyone with attendance.manage). */
export async function listAmendments(ctx: OrgContext, scope: "mine" | "team", status?: string): Promise<AmendmentRow[]> {
  requireFeature(ctx, "attendance");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const E = schema.employees, U = schema.users;
    let ids: string[] | null;
    if (scope === "mine") ids = a.me ? [a.me.id] : [];
    else ids = can(ctx, "attendance.manage") ? null : a.reports;
    if (ids && ids.length === 0) return [];
    const rows = await tx.select({ x: AM, name: E.fullName, no: E.employeeNo, decider: U.name }).from(AM).innerJoin(E, eq(E.id, AM.employeeId)).leftJoin(U, eq(U.id, AM.decidedBy))
      .where(and(ids ? inArray(AM.employeeId, ids) : undefined, status ? eq(AM.status, status as AmendmentRow["status"]) : undefined)).orderBy(desc(AM.createdAt)).limit(200);
    return rows.map(({ x, name, no, decider }) => ({ id: x.id, employeeId: x.employeeId, employee: name, employeeNo: no, workDate: x.workDate, checkIn: x.checkIn, checkOut: x.checkOut, previous: x.previous,
      reason: x.reason, status: x.status, decidedBy: decider, decisionNote: x.decisionNote, createdAt: x.createdAt,
      canDecide: x.status === "pending" && x.employeeId !== a.me?.id && mayRecord(ctx, a, x.employeeId), canCancel: x.status === "pending" && x.requestedBy === ctx.user.id }));
  });
}

// ---------------------------------------------------------------- monthly summary
export type SummaryRow = { employeeId: string; name: string; no: string; department: string | null; workingDays: number; present: number; late: number; lateMinutes: number; halfDays: number; absent: number;
  leaveDays: number; notRecorded: number; workedMinutes: number; earlyLeaveMinutes: number; missingCheckout: number; overtime: number; holidayOvertime: number; amendments: number };
/** Per-employee totals for a month, for everyone the user may see. Days not yet reached are not counted. */
export async function attendanceSummary(ctx: OrgContext, month: string, departmentId?: string) {
  requireFeature(ctx, "attendance");
  const mm = /^\d{4}-\d{2}$/.test(month) ? month : todayIn(ctx.org.timeZone).slice(0, 7);
  const b = monthBounds(mm), today = todayIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const all = a.all || can(ctx, "attendance.manage");
    const ids = all ? null : [...(a.me ? [a.me.id] : []), ...a.reports];
    const st = await payrollSettingsTx(tx);
    const rules = hoursRules(st);
    if (ids && ids.length === 0) return { month: mm, ...b, rules, rows: [] as SummaryRow[] };
    const E = schema.employees;
    const emps = (await tx.select({ id: E.id, name: E.fullName, no: E.employeeNo, join: E.joinDate, left: E.terminationDate, dept: schema.departments.name }).from(E).leftJoin(schema.departments, eq(schema.departments.id, E.departmentId))
      .where(and(ids ? inArray(E.id, ids) : undefined, departmentId ? eq(E.departmentId, departmentId) : undefined, lte(E.joinDate, b.end))).orderBy(asc(E.fullName))).filter((e) => !e.left || e.left >= b.start);
    const empIds = emps.map((e) => e.id);
    const holidays = new Set((await tx.select({ d: schema.publicHolidays.holidayDate }).from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, b.start), lte(schema.publicHolidays.holidayDate, b.end)))).map((h) => h.d));
    const recs = empIds.length ? await tx.select().from(A).where(and(inArray(A.employeeId, empIds), gte(A.workDate, b.start), lte(A.workDate, b.end))) : [];
    const L = schema.leaveRequests;
    const leave = empIds.length ? await tx.select({ e: L.employeeId, s: L.startDate, t: L.endDate, days: L.days }).from(L).where(and(inArray(L.employeeId, empIds), eq(L.status, "approved"), lte(L.startDate, b.end), gte(L.endDate, b.start))) : [];
    const ams = empIds.length ? await tx.select({ e: AM.employeeId }).from(AM).where(and(inArray(AM.employeeId, empIds), eq(AM.status, "approved"), gte(AM.workDate, b.start), lte(AM.workDate, b.end))) : [];
    const last = today < b.end ? today : b.end;
    const roster = await rosterDaysTx(tx, empIds, b.start, b.end);
    const rows: SummaryRow[] = emps.map((e) => {
      const from = e.join > b.start ? e.join : b.start, to = e.left && e.left < last ? e.left : last;
      const days: string[] = [];
      for (const d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) { const k = d.toISOString().slice(0, 10), rd = roster.get(`${e.id}:${k}`); if (rd ? rd !== "off" && !holidays.has(k) : !WEEKEND.includes(d.getUTCDay()) && !holidays.has(k)) days.push(k); }
      const mine = recs.filter((r) => r.employeeId === e.id);
      const leaveDates = new Set<string>();
      for (const l of leave.filter((x) => x.e === e.id)) for (const k of days) if (k >= l.s && k <= l.t) leaveDates.add(k);
      const row: SummaryRow = { employeeId: e.id, name: e.name, no: e.no, department: e.dept, workingDays: days.length, present: 0, late: 0, lateMinutes: 0, halfDays: 0, absent: 0, leaveDays: leaveDates.size, notRecorded: 0,
        workedMinutes: 0, earlyLeaveMinutes: 0, missingCheckout: 0, overtime: 0, holidayOvertime: 0, amendments: ams.filter((x) => x.e === e.id).length };
      for (const r of mine) {
        const f = dayFigures(r.workDate, r.checkIn?.slice(0, 5) ?? null, r.checkOut?.slice(0, 5) ?? null, rules, holidays.has(r.workDate), roster.get(`${e.id}:${r.workDate}`));
        row.workedMinutes += f.workedMinutes;
        if (r.overtimeHoliday) row.holidayOvertime += Number(r.overtimeHours); else row.overtime += Number(r.overtimeHours);
        if (r.status === "off") continue;
        if (r.status === "absent") row.absent += 1;
        else if (r.status === "half_day") row.halfDays += 1;
        else { row.present += 1; if (r.status === "late") { row.late += 1; row.lateMinutes += f.lateMinutes; } }
        if (!f.offDay) row.earlyLeaveMinutes += r.checkOut ? f.earlyLeaveMinutes : 0;
        if (r.checkIn && !r.checkOut && r.workDate < today) row.missingCheckout += 1;
      }
      const recorded = new Set(mine.map((r) => r.workDate));
      row.notRecorded = days.filter((k) => !recorded.has(k) && !leaveDates.has(k)).length;
      return row;
    });
    return { month: mm, ...b, rules, rows };
  });
}
