// Final settlement when someone leaves. Worked out from the records, with the same rules as the
// monthly payroll:
// - Salary, allowances, overtime, unpaid leave and absence for the last month (pro-rated to the last
//   working day), unless that month's payroll already includes them. Then the monthly payroll leaves
//   them out, so nobody is paid twice.
// - Unused annual leave, accrued pro rata for the leaving year (entitlement x days employed this year /
//   days in the year, rounded down to half days) plus adjustments, less leave taken. Paid at the
//   payroll daily rate (basic / working days in the last month). Leave taken beyond what was accrued
//   is deducted at the same rate.
// - Pay in lieu of notice, if HR enters working days.
// - Pension on the last month's pensionable pay; the last month's recurring deductions; and the whole
//   outstanding balance of deductions that run beyond the last month (loans, advances).
// - Any other earnings or deductions HR adds (gratuity, air ticket, unreturned items...).
// Draft -> approved by someone else -> paid with a reference. Approved settlements are locked.
import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import type { SettlementLine } from "@/db/schema";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { fmt, m, moneyInput } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { notifyMembers } from "@/modules/notifications/notify";
import { attendanceTotalsTx, payrollSettingsTx } from "@/modules/attendance/service";
import { calculatePayslip, paidDaysIn, payMonthOf, payPeriod, type PayrollRates } from "@/modules/payroll/calc";
import { amountInWords, GREY, letterheadDoc, letterheadTx, safe, signatures, table } from "@/modules/documents/letterhead";
import { countLeaveDays, serviceMonths } from "./days";
import { todayIn } from "./service";

const S = schema.finalSettlements, E = schema.employees;
type Emp = typeof E.$inferSelect;
const r2 = (v: ReturnType<typeof m>) => v.round(2, 1);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date");
const monthName = (month: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
const shortDate = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;
const nextMonth = (month: string) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };
const monthsInclusive = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;

export const SETTLEMENT_STATUS_LABEL = { draft: "Draft", approved: "Approved", paid: "Paid", cancelled: "Cancelled" } as const;

/** Work out the automatic lines. Manual lines are kept as they are. */
async function calculateTx(tx: Tx, emp: Emp, lwd: string, noticeDays: string, manual: SettlementLine[]) {
  const settings = await payrollSettingsTx(tx);
  const month = payMonthOf(lwd, settings.payPeriodStartDay), b = payPeriod(month, settings.payPeriodStartDay), monthStart = `${month}-01`;
  const rates: PayrollRates = { pensionEmployeeRate: String(settings.pensionEmployeeRate), pensionEmployerRate: String(settings.pensionEmployerRate), overtimeRateNormal: String(settings.overtimeRateNormal), overtimeRateHoliday: String(settings.overtimeRateHoliday), standardHoursMonth: String(settings.standardHoursMonth) };
  const holidays = (await tx.select({ d: schema.publicHolidays.holidayDate }).from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, b.start), lte(schema.publicHolidays.holidayDate, b.end)))).map((h) => h.d);
  const workingDays = countLeaveDays(b.start, b.end, holidays);
  const daily = workingDays > 0 ? m(emp.basicSalary).div(workingDays) : m(0);
  const lines: SettlementLine[] = [];
  const earn = (code: string, label: string, amount: ReturnType<typeof m>, note?: string) => { if (!amount.eq(0) || code === "salary") lines.push({ kind: "earning", code, label, amount: r2(amount).toFixed(2), auto: true, note: note ?? null }); };
  const deduct = (code: string, label: string, amount: ReturnType<typeof m>, note?: string) => { if (amount.gt(0)) lines.push({ kind: "deduction", code, label, amount: r2(amount).toFixed(2), auto: true, note: note ?? null }); };

  // 1. The last month: already in a payroll run?
  const inRun = (await tx.execute(sql`select r.run_no, r.status from payslips p join payroll_runs r on r.id = p.run_id
    where p.employee_id = ${emp.id} and r.period_start = ${monthStart} and r.status <> 'cancelled' limit 1`)).rows[0] as { run_no: string; status: string } | undefined;
  const D = schema.employeeDeductions;
  const recurring = await tx.select().from(D).where(and(eq(D.employeeId, emp.id), eq(D.active, true)));
  let employerPension = m(0);
  const paidDays = paidDaysIn(b, emp.joinDate, lwd);
  const includesFinalSalary = !inRun && paidDays > 0;
  if (!includesFinalSalary) {
    earn("salary", `Salary for ${monthName(month)}`, m(0), inRun ? `Paid in payroll ${inRun.run_no} (${inRun.status})` : "No days worked this month");
  } else {
    const allowances = await tx.select().from(schema.employeeAllowances).where(and(eq(schema.employeeAllowances.employeeId, emp.id), eq(schema.employeeAllowances.active, true)));
    const unpaid = await tx.select({ start: schema.leaveRequests.startDate, end: schema.leaveRequests.endDate }).from(schema.leaveRequests)
      .innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, schema.leaveRequests.leaveTypeId))
      .where(and(eq(schema.leaveRequests.employeeId, emp.id), eq(schema.leaveRequests.status, "approved"), eq(schema.leaveTypes.paid, false), lte(schema.leaveRequests.startDate, lwd), gte(schema.leaveRequests.endDate, b.start)));
    const unpaidDays = unpaid.reduce((s, u) => s + countLeaveDays(u.start > b.start ? u.start : b.start, u.end < lwd ? u.end : lwd, holidays), 0);
    const att = (await attendanceTotalsTx(tx, { start: b.start, end: lwd })).get(emp.id);
    const noOt = emp.overtimePolicy === "none";
    const monthRecurring = recurring.filter((x) => x.startMonth <= monthStart && (!x.endMonth || x.endMonth >= monthStart));
    const c = calculatePayslip({
      basicSalary: emp.basicSalary, allowances: allowances.map((x) => ({ name: x.name, amount: x.amount, pensionable: x.pensionable })),
      calendarDays: b.days, paidDays, workingDays, unpaidLeaveDays: unpaidDays, absentDays: att?.absent ?? 0,
      overtimeHours: noOt ? "0" : String(att?.overtime ?? 0), overtimeHolidayHours: noOt ? "0" : String(att?.holidayOvertime ?? 0),
      overtime: { policy: emp.overtimePolicy, rateNormal: emp.overtimeRateNormal, rateHoliday: emp.overtimeRateHoliday, hourlyAmount: emp.overtimeHourlyAmount },
      otherEarnings: "0", otherDeductions: "0", taxDeduction: "0", pensionEnrolled: emp.pensionEnrolled,
      recurringDeductions: monthRecurring.map((x) => ({ name: x.name, amount: x.amount })),
    }, rates);
    earn("salary", `Salary ${shortDate(paidDays === b.days ? b.start : (emp.joinDate > b.start ? emp.joinDate : b.start))} to ${shortDate(lwd)}`, m(c.basicPay), `${paidDays} of ${b.days} days`);
    for (const a of c.allowances) earn("allowance", a.name, m(a.amount), `${paidDays} of ${b.days} days`);
    earn("overtime", "Overtime", m(c.overtimePay), `${att?.overtime ?? 0} h normal, ${att?.holidayOvertime ?? 0} h holiday`);
    deduct("unpaid", "Unpaid leave and absence", m(c.unpaidDeduction), `${unpaidDays + (att?.absent ?? 0)} days at ${fmt(r2(daily))} a day`);
    deduct("pension", `Pension (employee ${rates.pensionEmployeeRate}%)`, m(c.pensionEmployee), `On ${fmt(c.pensionablePay)} pensionable pay`);
    employerPension = m(c.pensionEmployer);
    for (const x of monthRecurring) deduct("recurring", x.name, m(x.amount), `${monthName(month)} instalment`);
  }

  // 2. Outstanding balances of deductions that run past the last month.
  const after = nextMonth(month);
  for (const x of recurring) {
    if (!x.endMonth || x.endMonth.slice(0, 7) < after) continue;
    const from = x.startMonth.slice(0, 7) > after ? x.startMonth.slice(0, 7) : after;
    const n = monthsInclusive(from, x.endMonth.slice(0, 7));
    deduct("balance", `${x.name}: outstanding balance`, m(x.amount).times(n), `${n} remaining instalment${n === 1 ? "" : "s"} of ${fmt(x.amount)}`);
  }

  // 3. Annual leave, accrued pro rata for the leaving year.
  const [annual] = await tx.select().from(schema.leaveTypes).where(and(eq(schema.leaveTypes.code, "ANNUAL"), eq(schema.leaveTypes.active, true)));
  if (annual && Number(annual.daysPerYear) > 0) {
    const year = Number(lwd.slice(0, 4)), y0 = `${year}-01-01`, y1 = `${year}-12-31`;
    const from = emp.joinDate > y0 ? emp.joinDate : y0;
    const eligible = serviceMonths(emp.joinDate, lwd) >= annual.minServiceMonths;
    const accrued = eligible && from <= lwd ? Math.floor((Number(annual.daysPerYear) * daysBetween(from, lwd) / daysBetween(y0, y1)) * 2) / 2 : 0;
    const used = (await tx.execute(sql`select coalesce(sum(days), 0)::text as d from leave_requests where employee_id = ${emp.id} and leave_type_id = ${annual.id} and status = 'approved' and extract(year from start_date) = ${year}`)).rows[0] as { d: string };
    const adj = (await tx.execute(sql`select coalesce(sum(days), 0)::text as d from leave_adjustments where employee_id = ${emp.id} and leave_type_id = ${annual.id} and year = ${year}`)).rows[0] as { d: string };
    const remaining = accrued + Number(adj.d) - Number(used.d);
    const why = `${accrued} accrued${Number(adj.d) ? ` ${Number(adj.d) > 0 ? "+" : "-"} ${Math.abs(Number(adj.d))} adjusted` : ""} - ${Number(used.d)} taken, at ${fmt(r2(daily))} a day`;
    if (!eligible) earn("leave", "Unused annual leave", m(0), `Not yet eligible (${annual.minServiceMonths} months of service needed)`);
    else if (remaining > 0) earn("leave", `Unused annual leave (${remaining} days)`, daily.times(remaining), why);
    else if (remaining < 0) deduct("leave_advance", `Annual leave taken in advance (${-remaining} days)`, daily.times(-remaining), why);
  }

  // 4. Pay in lieu of notice.
  if (m(noticeDays).gt(0)) earn("notice", `Pay in lieu of notice (${m(noticeDays).toString()} working days)`, daily.times(noticeDays), `At ${fmt(r2(daily))} a day`);

  const all = [...lines.filter((l) => !(l.code !== "salary" && l.code !== "leave" && m(l.amount).eq(0))), ...manual];
  const earnings = all.filter((l) => l.kind === "earning").reduce((s, l) => s.plus(l.amount), m(0));
  const deductions = all.filter((l) => l.kind === "deduction").reduce((s, l) => s.plus(l.amount), m(0));
  return { lines: all, totalEarnings: earnings.toFixed(2), totalDeductions: deductions.toFixed(2), net: earnings.minus(deductions).toFixed(2), employerPension: employerPension.toFixed(2), includesFinalSalary };
}

async function load(tx: Tx, id: string) {
  const [s] = await tx.select().from(S).where(eq(S.id, parse(uuid, id)));
  if (!s) throw new NotFoundError("Settlement not found.");
  return s;
}
function draftOnly(s: typeof S.$inferSelect) { if (s.status !== "draft") throw new ConflictError("Only a draft settlement can be changed."); }
async function save(tx: Tx, ctx: OrgContext, s: typeof S.$inferSelect, emp: Emp, lwd: string, noticeDays: string, manual: SettlementLine[]) {
  const c = await calculateTx(tx, emp, lwd, noticeDays, manual);
  await tx.update(S).set({ lastWorkingDay: lwd, noticeDaysInLieu: noticeDays, ...c }).where(eq(S.id, s.id));
  return c;
}

const startSchema = z.object({ lastWorkingDay: isoDate, reason: text(3, 1000, "Reason"), noticeDaysInLieu: z.string().trim().optional().transform((v) => v || "0").pipe(z.string().regex(/^\d{1,3}(\.5)?$/, "Whole or half days")) });

/** Start a settlement. Records the last working day and reason on the employee (status: left). */
export async function startSettlement(ctx: OrgContext, employeeId: string, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  if (!can(ctx, "hr.salary")) throw new ForbiddenError("You need salary access to prepare a settlement.");
  const d = parse(startSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [emp] = await tx.select().from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!emp) throw new NotFoundError("Employee not found.");
    if (d.lastWorkingDay < emp.joinDate) throw new ValidationError("The last working day is before they joined.", { lastWorkingDay: "Before join date" });
    const [live] = await tx.select({ id: S.id }).from(S).where(and(eq(S.employeeId, emp.id), ne(S.status, "cancelled")));
    if (live) throw new ConflictError("This employee already has a settlement. Open it, or cancel it first.");
    await tx.update(E).set({ status: "terminated", terminationDate: d.lastWorkingDay, terminationReason: d.reason, updatedAt: new Date() }).where(eq(E.id, emp.id));
    const fresh = { ...emp, terminationDate: d.lastWorkingDay };
    const [row] = await tx.insert(S).values({ orgId: ctx.org.id, employeeId: emp.id, lastWorkingDay: d.lastWorkingDay, reason: d.reason, noticeDaysInLieu: d.noticeDaysInLieu, preparedBy: ctx.user.id }).returning();
    const c = await save(tx, ctx, row!, fresh, d.lastWorkingDay, d.noticeDaysInLieu, []);
    if (emp.status !== "terminated" || emp.terminationDate !== d.lastWorkingDay) await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.status_changed", subjectType: "employee", subjectId: emp.id, before: { status: emp.status }, after: { status: "terminated", date: d.lastWorkingDay, reason: d.reason }, ...ctx.request });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "settlement.created", subjectType: "final_settlement", subjectId: row!.id, after: { employee: emp.employeeNo, lastWorkingDay: d.lastWorkingDay, net: c.net }, ...ctx.request });
    return row!.id;
  });
}

/** Work the automatic lines out again (after leave, attendance or deductions changed). */
export async function recalculateSettlement(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  const d = parse(startSchema.partial({ reason: true }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await load(tx, id); draftOnly(s);
    const [emp] = await tx.select().from(E).where(eq(E.id, s.employeeId));
    if (d.lastWorkingDay < emp!.joinDate) throw new ValidationError("The last working day is before they joined.", { lastWorkingDay: "Before join date" });
    if (d.lastWorkingDay !== emp!.terminationDate) await tx.update(E).set({ status: "terminated", terminationDate: d.lastWorkingDay, terminationReason: d.reason ?? emp!.terminationReason ?? s.reason, updatedAt: new Date() }).where(eq(E.id, emp!.id));
    if (d.reason) await tx.update(S).set({ reason: d.reason }).where(eq(S.id, s.id));
    const c = await save(tx, ctx, s, { ...emp!, terminationDate: d.lastWorkingDay }, d.lastWorkingDay, d.noticeDaysInLieu, s.lines.filter((l) => !l.auto));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "settlement.recalculated", subjectType: "final_settlement", subjectId: s.id, before: { net: s.net, lastWorkingDay: s.lastWorkingDay }, after: { net: c.net, lastWorkingDay: d.lastWorkingDay }, ...ctx.request });
  });
}

export async function addSettlementLine(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  const d = parse(z.object({ kind: z.enum(["earning", "deduction"]), label: text(2, 120, "Description"), amount: moneyInput("Amount"), note: optionalText(300) }), input);
  if (m(d.amount).lte(0)) throw new ValidationError("Enter an amount above zero.", { amount: "Above zero" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await load(tx, id); draftOnly(s);
    if (s.lines.filter((l) => !l.auto).length >= 40) throw new ValidationError("Too many lines.");
    const [emp] = await tx.select().from(E).where(eq(E.id, s.employeeId));
    const line: SettlementLine = { kind: d.kind, code: "manual", label: d.label, amount: m(d.amount).toFixed(2), auto: false, note: d.note ?? null };
    const c = await save(tx, ctx, s, emp!, s.lastWorkingDay, s.noticeDaysInLieu, [...s.lines.filter((l) => !l.auto), line]);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "settlement.line_added", subjectType: "final_settlement", subjectId: s.id, after: { ...line, net: c.net }, ...ctx.request });
  });
}

export async function removeSettlementLine(ctx: OrgContext, id: string, index: number) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await load(tx, id); draftOnly(s);
    const line = s.lines[index];
    if (!line || line.auto) throw new ValidationError("Only lines you added can be removed. Automatic lines come from the records: change the records and recalculate.");
    const [emp] = await tx.select().from(E).where(eq(E.id, s.employeeId));
    const c = await save(tx, ctx, s, emp!, s.lastWorkingDay, s.noticeDaysInLieu, s.lines.filter((l, i) => !l.auto && i !== index));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "settlement.line_removed", subjectType: "final_settlement", subjectId: s.id, before: line, after: { net: c.net }, ...ctx.request });
  });
}

export async function approveSettlement(ctx: OrgContext, id: string) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.approve");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await load(tx, id);
    if (s.status !== "draft") throw new ConflictError("Only a draft settlement can be approved.");
    if (s.preparedBy === ctx.user.id && ctx.approvalsRequired) throw new ForbiddenError("You prepared this settlement, so someone else must approve it.");
    if (m(s.net).lt(0)) throw new ValidationError("The employee owes more than they are owed. Review the deductions, or record what they will repay as a note, before approving.");
    await tx.update(S).set({ status: "approved", approvedBy: ctx.user.id, approvedAt: new Date() }).where(eq(S.id, s.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "settlement.approved", subjectType: "final_settlement", subjectId: s.id, after: { net: s.net }, ...ctx.request });
  });
}

export async function markSettlementPaid(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.approve");
  const d = parse(z.object({ reference: text(2, 120, "Payment reference") }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await load(tx, id);
    if (s.status !== "approved") throw new ConflictError("Only an approved settlement can be marked paid.");
    await tx.update(S).set({ status: "paid", paidBy: ctx.user.id, paidAt: new Date(), paymentReference: d.reference }).where(eq(S.id, s.id));
    // Settled: stop their recurring deductions and allowances.
    await tx.update(schema.employeeDeductions).set({ active: false }).where(and(eq(schema.employeeDeductions.employeeId, s.employeeId), eq(schema.employeeDeductions.active, true)));
    await tx.update(schema.employeeAllowances).set({ active: false }).where(and(eq(schema.employeeAllowances.employeeId, s.employeeId), eq(schema.employeeAllowances.active, true)));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "settlement.paid", subjectType: "final_settlement", subjectId: s.id, after: { reference: d.reference, net: s.net }, ...ctx.request });
    const [emp] = await tx.select({ memberId: E.memberId }).from(E).where(eq(E.id, s.employeeId));
    if (emp?.memberId) await notifyMembers(tx, ctx.org.id, [emp.memberId], { type: "settlement.paid", title: "Your final settlement has been paid", body: `${fmt(s.net, ctx.org.baseCurrency)}, reference ${d.reference}.`, link: `/o/${ctx.org.slug}/employees/${s.employeeId}/settlement` });
  });
}

export async function cancelSettlement(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "payroll");
  const d = parse(z.object({ reason: text(3, 500, "Reason") }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await load(tx, id);
    if (!(can(ctx, "payroll.approve") || (s.status === "draft" && can(ctx, "payroll.prepare"))) || ctx.support) throw new ForbiddenError("You cannot cancel this settlement.");
    if (!["draft", "approved"].includes(s.status)) throw new ConflictError("Only a draft or approved settlement can be cancelled.");
    await tx.update(S).set({ status: "cancelled", cancelledReason: d.reason }).where(eq(S.id, s.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "settlement.cancelled", subjectType: "final_settlement", subjectId: s.id, before: { status: s.status }, after: { reason: d.reason }, ...ctx.request });
  });
}

/** The employee's settlement, for HR, payroll, and (once approved) the employee themselves. */
export async function getSettlement(ctx: OrgContext, employeeId: string) {
  requireFeature(ctx, "payroll");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [emp] = await tx.select().from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!emp) throw new NotFoundError("Employee not found.");
    const staff = can(ctx, "payroll.prepare") || can(ctx, "payroll.approve");
    const self = !!emp.memberId && emp.memberId === ctx.memberId;
    if (!staff && !self) throw new NotFoundError("Employee not found.");
    const rows = await tx.select().from(S).where(eq(S.employeeId, emp.id)).orderBy(desc(S.createdAt));
    const s = rows.find((r) => r.status !== "cancelled") ?? null;
    if (!staff && (!s || !["approved", "paid"].includes(s.status))) return { emp, settlement: null, cancelled: [], names: {}, can: {} as Record<string, boolean> };
    const ids = [s?.preparedBy, s?.approvedBy, s?.paidBy].filter((x): x is string => !!x);
    const names = Object.fromEntries((ids.length ? await tx.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, ids)) : []).map((u) => [u.id, u.name]));
    const w = !ctx.support;
    return {
      emp, settlement: s, cancelled: staff ? rows.filter((r) => r.status === "cancelled") : [], names,
      can: {
        start: w && !s && can(ctx, "payroll.prepare") && can(ctx, "hr.salary"),
        edit: w && s?.status === "draft" && can(ctx, "payroll.prepare"),
        approve: w && s?.status === "draft" && can(ctx, "payroll.approve") && !(s.preparedBy === ctx.user.id && ctx.approvalsRequired),
        approveBlocked: w && s?.status === "draft" && can(ctx, "payroll.approve") && s.preparedBy === ctx.user.id && ctx.approvalsRequired,
        pay: w && s?.status === "approved" && can(ctx, "payroll.approve"),
        cancel: w && !!s && (s.status === "approved" ? can(ctx, "payroll.approve") : s.status === "draft" && (can(ctx, "payroll.prepare") || can(ctx, "payroll.approve"))),
      },
    };
  });
}

export async function listSettlements(ctx: OrgContext) {
  requireFeature(ctx, "payroll");
  if (!(can(ctx, "payroll.prepare") || can(ctx, "payroll.approve"))) return [];
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select({ id: S.id, employeeId: S.employeeId, employeeNo: E.employeeNo, name: E.fullName, lastWorkingDay: S.lastWorkingDay, status: S.status, net: S.net })
    .from(S).innerJoin(E, eq(E.id, S.employeeId)).where(ne(S.status, "cancelled")).orderBy(asc(sql`case ${S.status} when 'draft' then 0 when 'approved' then 1 else 2 end`), desc(S.lastWorkingDay)).limit(100));
}

/** Employees whose last month's salary is paid in their settlement, for the monthly payroll to leave out. */
export async function settledInMonthTx(tx: Tx, b: { start: string; end: string }) {
  const rows = await tx.select({ e: S.employeeId }).from(S).where(and(ne(S.status, "cancelled"), eq(S.includesFinalSalary, true), gte(S.lastWorkingDay, b.start), lte(S.lastWorkingDay, b.end)));
  return new Set(rows.map((r) => r.e));
}

/** The settlement statement on the letterhead, with signatures and the employee's acknowledgement. */
export async function settlementPdf(ctx: OrgContext, employeeId: string) {
  const { emp, settlement: s, names } = await getSettlement(ctx, employeeId);
  if (!s) throw new NotFoundError("No settlement to print.");
  const today = todayIn(ctx.org.timeZone);
  const cur = ctx.org.baseCurrency;
  const l = await withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const lh = await letterheadTx(tx);
    const dept = emp.departmentId ? (await tx.select({ n: schema.departments.name }).from(schema.departments).where(eq(schema.departments.id, emp.departmentId)))[0]?.n : null;
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "settlement.printed", subjectType: "final_settlement", subjectId: s.id, ...ctx.request });
    return { lh, dept };
  });
  const sheet = await letterheadDoc(ctx, { title: `Final settlement ${emp.employeeNo}`, watermark: s.status === "draft" ? "DRAFT" : null });
  sheet.text(`Ref: ${l.lh.letterRefPrefix ?? ""}FS/${emp.employeeNo}/${s.lastWorkingDay.replace(/-/g, "")}`, sheet.M, 9.5); sheet.right(shortDate(today), sheet.W - sheet.M, 9.5); sheet.y -= 26;
  sheet.text("FINAL SETTLEMENT STATEMENT", sheet.M, 13, sheet.bold); sheet.y -= 22;
  const facts: [string, string][] = [["Employee", `${emp.fullName} (${emp.employeeNo})`], ["Position", [emp.jobTitle, l.dept].filter(Boolean).join(", ") || "-"],
    ["ID", emp.nationalId ?? emp.passportNo ?? "-"], ["Joined", shortDate(emp.joinDate)], ["Last working day", shortDate(s.lastWorkingDay)], ["Reason", s.reason]];
  for (const [k, v] of facts) { sheet.text(k, sheet.M, 9.5, sheet.font, GREY); sheet.text(safe(v).slice(0, 90), sheet.M + 110, 9.5); sheet.y -= 14; }
  sheet.y -= 10;
  for (const kind of ["earning", "deduction"] as const) {
    const rows = s.lines.filter((x) => x.kind === kind && !(m(x.amount).eq(0) && kind === "deduction"));
    if (!rows.length) continue;
    sheet.text(kind === "earning" ? "What is paid" : "What is deducted", sheet.M, 10.5, sheet.bold); sheet.y -= 20;
    table(sheet, [
      { h: "Description", w: 230, v: (i) => rows[i]!.label },
      { h: "Details", w: 175, v: (i) => rows[i]!.note ?? "" },
      { h: `Amount (${cur})`, w: 90, right: true, v: (i) => fmt(rows[i]!.amount), total: fmt(kind === "earning" ? s.totalEarnings : s.totalDeductions) },
    ], rows.length, 8.5);
    sheet.y -= 8;
  }
  sheet.ensure(60);
  sheet.text("Net amount payable", sheet.M, 11.5, sheet.bold); sheet.right(fmt(s.net, cur), sheet.W - sheet.M, 11.5, sheet.bold); sheet.y -= 15;
  if (m(s.net).gt(0) && cur === "MVR") { sheet.text(safe(amountInWords(s.net)), sheet.M, 9, sheet.font, GREY); sheet.y -= 13; }
  if (m(s.employerPension).gt(0)) { sheet.text(`Employer pension contribution for the last month, paid to the pension office separately: ${fmt(s.employerPension, cur)}.`, sheet.M, 8.5, sheet.font, GREY); sheet.y -= 12; }
  if (s.status === "paid") { sheet.text(`Paid on ${shortDate(s.paidAt!.toISOString().slice(0, 10))}, reference ${safe(s.paymentReference)}.`, sheet.M, 9.5); sheet.y -= 12; }
  signatures(sheet, [
    { title: l.lh.preparedTitle, name: names[s.preparedBy] ?? null, date: "" },
    { title: l.lh.approvedTitle, name: s.approvedBy ? names[s.approvedBy] ?? null : null, date: s.approvedAt ? shortDate(s.approvedAt.toISOString().slice(0, 10)) : "" },
  ]);
  sheet.y -= 14;
  sheet.text("Employee acknowledgement", sheet.M, 10, sheet.bold); sheet.y -= 14;
  for (const t of [`I, ${emp.fullName}, confirm that I have received the amount above in full and final settlement of all amounts`, `due to me from ${ctx.org.name} in respect of my employment.`]) { sheet.text(safe(t), sheet.M, 9); sheet.y -= 12; }
  signatures(sheet, [{ title: "Employee signature", name: emp.fullName, date: "" }]);
  return { bytes: await sheet.doc.save(), filename: `final-settlement-${emp.employeeNo}.pdf` };
}

/** Whether the employee has a final settlement on record (not cancelled), for their file checklist. */
export async function hasSettlementFor(ctx: OrgContext, employeeId: string) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => (await tx.select({ id: S.id }).from(S).where(and(eq(S.employeeId, employeeId), ne(S.status, "cancelled"))).limit(1)).length > 0);
}
