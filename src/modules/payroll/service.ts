// Monthly payroll. A run is prepared (payslips calculated from employee records, approved leave and
// attendance), adjusted, approved by a second person, then marked paid. Approved payslips are
// frozen by the database. Employees see their own payslips once the run is approved.
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, notInArray, or } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, m } from "@/lib/money";
import { unseal } from "@/lib/sealed";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { attendanceTotalsTx, payrollSettingsTx } from "@/modules/attendance/service";
import { settledInMonthTx } from "@/modules/hr/settlement";
import { serviceChargeForPayrollTx } from "./service-charge";
import { hrAccess, todayIn } from "@/modules/hr/service";
import { countLeaveDays } from "@/modules/hr/days";
import { calculatePayslip, paidDaysIn, payPeriod, type Period, type PayrollRates } from "./calc";

const R = schema.payrollRuns, P = schema.payslips;
export const PAYROLL_STATUS_LABEL = { draft: "Draft", approved: "Approved", paid: "Paid", cancelled: "Cancelled" } as const;
export const monthLabel = (periodStart: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${periodStart}T00:00:00Z`));

const canSee = (ctx: OrgContext) => can(ctx, "payroll.prepare") || can(ctx, "payroll.approve") || !!ctx.support;
function requireSee(ctx: OrgContext) { requireFeature(ctx, "payroll"); if (!canSee(ctx)) throw new ForbiddenError("You do not have access to payroll."); }
const errText = (e: unknown) => `${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ""}`;

// ---------------------------------------------------------------- settings
export async function getPayrollSettings(ctx: OrgContext) {
  requireFeature(ctx, "payroll");
  return withTenant(ctx.org.id, ctx.user.id, (tx) => payrollSettingsTx(tx));
}
const rate = (max: number) => z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter a number, e.g. 7 or 1.25").refine((v) => Number(v) <= max, `At most ${max}`);
export const payrollSettingsSchema = z.object({
  pensionEmployeeRate: rate(100), pensionEmployerRate: rate(100), overtimeRateNormal: rate(5), overtimeRateHoliday: rate(5),
  standardHoursMonth: z.string().trim().regex(/^\d{2,3}(\.\d{1,2})?$/, "Hours, e.g. 208").refine((v) => Number(v) >= 40 && Number(v) <= 400, "Between 40 and 400"),
  payPeriodStartDay: z.coerce.number("Choose a day").int().min(1, "Choose a day").max(28, "Choose a day from 1 to 28"),
});
export async function savePayrollSettings(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "payroll");
  if (!can(ctx, "settings.manage") && !can(ctx, "payroll.approve")) throw new ForbiddenError("You do not have permission to change payroll settings.");
  requireWrite(ctx, can(ctx, "settings.manage") ? "settings.manage" : "payroll.approve");
  const d = parse(payrollSettingsSchema, input);
  if (Number(d.overtimeRateNormal) < 1 || Number(d.overtimeRateHoliday) < 1) throw new ValidationError("Overtime rates cannot be below 1.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const before = await payrollSettingsTx(tx);
    await tx.insert(schema.payrollSettings).values({ orgId: ctx.org.id, ...d }).onConflictDoUpdate({ target: schema.payrollSettings.orgId, set: { ...d, updatedAt: new Date() } });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payroll.settings_updated", subjectType: "payroll_settings", subjectId: ctx.org.id, before, after: d, ...ctx.request });
  });
}

// ---------------------------------------------------------------- calculation from records
type Adjust = { otherEarnings: string; otherEarningsNote: string | null; otherDeductions: string; otherDeductionsNote: string | null; taxDeduction: string; overtimeHours?: string; overtimeHolidayHours?: string };

async function buildPayslips(tx: Tx, ctx: OrgContext, run: typeof R.$inferSelect, keep: Map<string, Adjust>) {
  const monthStart = run.periodStart;
  const b: Period = { start: run.periodFrom, end: run.periodTo, days: Math.round((Date.parse(`${run.periodTo}T00:00:00Z`) - Date.parse(`${run.periodFrom}T00:00:00Z`)) / 864e5) + 1 };
  const settings = await payrollSettingsTx(tx);
  const rates: PayrollRates = { pensionEmployeeRate: String(settings.pensionEmployeeRate), pensionEmployerRate: String(settings.pensionEmployerRate), overtimeRateNormal: String(settings.overtimeRateNormal), overtimeRateHoliday: String(settings.overtimeRateHoliday), standardHoursMonth: String(settings.standardHoursMonth) };
  const E = schema.employees;
  const emps = (await tx.select({ e: E, dept: schema.departments.name }).from(E).leftJoin(schema.departments, eq(schema.departments.id, E.departmentId)).where(lte(E.joinDate, b.end)).orderBy(asc(E.employeeNo)))
    .filter((r) => !r.e.terminationDate || r.e.terminationDate >= b.start);
  // Leavers whose last month is paid in their final settlement are not paid again here.
  const settled = await settledInMonthTx(tx, b);
  const serviceCharge = await serviceChargeForPayrollTx(tx, monthStart);
  emps.splice(0, emps.length, ...emps.filter((r) => !settled.has(r.e.id)));
  const holidays = (await tx.select({ d: schema.publicHolidays.holidayDate }).from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, b.start), lte(schema.publicHolidays.holidayDate, b.end)))).map((h) => h.d);
  const workingDays = countLeaveDays(b.start, b.end, holidays);
  const allowances = await tx.select().from(schema.employeeAllowances).where(eq(schema.employeeAllowances.active, true));
  const D = schema.employeeDeductions;
  const recurring = await tx.select().from(D).where(and(eq(D.active, true), lte(D.startMonth, monthStart), or(isNull(D.endMonth), gte(D.endMonth, monthStart))));
  const unpaid = await tx.select({ employeeId: schema.leaveRequests.employeeId, start: schema.leaveRequests.startDate, end: schema.leaveRequests.endDate }).from(schema.leaveRequests)
    .innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, schema.leaveRequests.leaveTypeId))
    .where(and(eq(schema.leaveRequests.status, "approved"), eq(schema.leaveTypes.paid, false), lte(schema.leaveRequests.startDate, b.end), gte(schema.leaveRequests.endDate, b.start)));
  const att = await attendanceTotalsTx(tx, b);
  const rows: (typeof P.$inferInsert)[] = [];
  for (const { e, dept } of emps) {
    const paidDays = paidDaysIn(b, e.joinDate, e.terminationDate);
    if (paidDays === 0) continue;
    const a = att.get(e.id);
    const adj = keep.get(e.id);
    const unpaidDays = unpaid.filter((u) => u.employeeId === e.id).reduce((s, u) => s + countLeaveDays(u.start > b.start ? u.start : b.start, u.end < b.end ? u.end : b.end, holidays), 0);
    const noOt = e.overtimePolicy === "none";
    const input = {
      basicSalary: e.basicSalary, allowances: allowances.filter((x) => x.employeeId === e.id).map((x) => ({ name: x.name, amount: x.amount, pensionable: x.pensionable })),
      calendarDays: b.days, paidDays, workingDays, unpaidLeaveDays: unpaidDays, absentDays: a?.absent ?? 0,
      overtimeHours: noOt ? "0" : adj?.overtimeHours ?? String(a?.overtime ?? 0), overtimeHolidayHours: noOt ? "0" : adj?.overtimeHolidayHours ?? String(a?.holidayOvertime ?? 0),
      overtime: { policy: e.overtimePolicy, rateNormal: e.overtimeRateNormal, rateHoliday: e.overtimeRateHoliday, hourlyAmount: e.overtimeHourlyAmount },
      otherEarnings: adj?.otherEarnings ?? "0", otherDeductions: adj?.otherDeductions ?? "0", taxDeduction: adj?.taxDeduction ?? "0", pensionEnrolled: e.pensionEnrolled,
      recurringDeductions: recurring.filter((x) => x.employeeId === e.id).map((x) => ({ name: x.name, amount: x.amount })),
      serviceCharge: serviceCharge.get(e.id) ?? "0",
    };
    const c = calculatePayslip(input, rates);
    rows.push({
      orgId: ctx.org.id, runId: run.id, employeeId: e.id, employeeNo: e.employeeNo, fullName: e.fullName, jobTitle: e.jobTitle, department: dept, nationality: e.nationality, bankAccountHint: e.bankAccountHint,
      calendarDays: b.days, paidDays, workingDays, basicSalary: e.basicSalary, basicPay: c.basicPay, allowances: c.allowances, allowancesTotal: c.allowancesTotal,
      overtimeHours: input.overtimeHours, overtimeHolidayHours: input.overtimeHolidayHours, overtimePay: c.overtimePay, serviceCharge: m(input.serviceCharge).toFixed(2), otherEarnings: input.otherEarnings, otherEarningsNote: adj?.otherEarningsNote ?? null,
      unpaidLeaveDays: String(unpaidDays), absentDays: String(a?.absent ?? 0), unpaidDeduction: c.unpaidDeduction, pensionEnrolled: e.pensionEnrolled, pensionablePay: c.pensionablePay,
      pensionEmployee: c.pensionEmployee, pensionEmployer: c.pensionEmployer, taxDeduction: input.taxDeduction, otherDeductions: input.otherDeductions, otherDeductionsNote: adj?.otherDeductionsNote ?? null,
      recurringDeductions: input.recurringDeductions, recurringDeductionsTotal: c.recurringDeductionsTotal,
      overtimePolicy: e.overtimePolicy, overtimeHourly: c.overtimeHourly, overtimeRateNormal: c.overtimeRateNormal, overtimeRateHoliday: c.overtimeRateHoliday,
      gross: c.gross, totalDeductions: c.totalDeductions, net: c.net,
    });
  }
  const negative = rows.find((r) => m(r.net as string).lt(0));
  if (negative) throw new ValidationError(`${negative.fullName}'s deductions are more than their pay this month. Reduce the deductions on their payslip.`);
  // Update in place so payslip ids (and links to them) survive a recalculation.
  const keepIds = rows.map((r) => r.employeeId);
  await tx.delete(P).where(and(eq(P.runId, run.id), keepIds.length ? notInArray(P.employeeId, keepIds) : undefined));
  for (const r of rows) {
    const { orgId: _o, runId: _r, employeeId: _e, ...set } = r;
    await tx.insert(P).values(r).onConflictDoUpdate({ target: [P.runId, P.employeeId], set: { ...set, updatedAt: new Date() } });
  }
  await refreshTotals(tx, run.id);
  return rows.length;
}

async function refreshTotals(tx: Tx, runId: string) {
  const slips = await tx.select().from(P).where(eq(P.runId, runId));
  const sum = (k: "gross" | "totalDeductions" | "net" | "pensionEmployee" | "pensionEmployer") => add(...slips.map((s) => s[k]));
  await tx.update(R).set({ employees: slips.length, gross: sum("gross"), deductions: sum("totalDeductions"), net: sum("net"), pensionEmployee: sum("pensionEmployee"), pensionEmployer: sum("pensionEmployer"), updatedAt: new Date() }).where(eq(R.id, runId));
}

// ---------------------------------------------------------------- runs
export async function listRuns(ctx: OrgContext) {
  requireSee(ctx);
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(R).orderBy(desc(R.periodStart), desc(R.createdAt)).limit(60));
}

export async function createRun(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  const d = parse(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month"), notes: optionalText(500) }), input);
  const thisMonth = todayIn(ctx.org.timeZone).slice(0, 7);
  const next = new Date(`${thisMonth}-01T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
  if (d.month > next.toISOString().slice(0, 7)) throw new ValidationError("Payroll can be prepared up to one month ahead.", { month: "Too far ahead" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const periodStart = `${d.month}-01`;
    const prior = await tx.select({ n: R.runNo }).from(R).where(eq(R.periodStart, periodStart));
    const runNo = `PAY-${d.month}${prior.length ? `-${prior.length + 1}` : ""}`;
    let run;
    try {
      const pp = payPeriod(d.month, (await payrollSettingsTx(tx)).payPeriodStartDay);
      [run] = await tx.insert(R).values({ orgId: ctx.org.id, runNo, periodStart, periodFrom: pp.start, periodTo: pp.end, notes: d.notes, preparedBy: ctx.user.id }).returning();
    } catch (e) {
      if (errText(e).includes("payroll_runs_one_per_month")) throw new ConflictError(`There is already a payroll for ${monthLabel(periodStart)}. Open it, or cancel it first.`);
      throw e;
    }
    const n = await buildPayslips(tx, ctx, run!, new Map());
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payroll.prepared", subjectType: "payroll_run", subjectId: run!.id, after: { runNo, month: d.month, employees: n }, ...ctx.request });
    return run!.id;
  });
}

export async function getRun(ctx: OrgContext, id: string) {
  requireSee(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [run] = await tx.select().from(R).where(eq(R.id, parse(uuid, id)));
    if (!run) throw new NotFoundError("Payroll not found.");
    const slips = await tx.select().from(P).where(eq(P.runId, run.id)).orderBy(asc(P.employeeNo));
    const ids = [run.preparedBy, run.approvedBy, run.paidBy].filter(Boolean) as string[];
    const users = ids.length ? await tx.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, ids)) : [];
    const name = (u: string | null) => users.find((x) => x.id === u)?.name ?? null;
    const selfApprovalBlocked = ctx.approvalsRequired && run.preparedBy === ctx.user.id;
    return {
      run, slips, preparedBy: name(run.preparedBy), approvedBy: name(run.approvedBy), paidBy: name(run.paidBy),
      canEdit: run.status === "draft" && can(ctx, "payroll.prepare") && !ctx.support,
      canApprove: run.status === "draft" && can(ctx, "payroll.approve") && !ctx.support && !selfApprovalBlocked && slips.length > 0,
      approveBlockedReason: run.status === "draft" && can(ctx, "payroll.approve") && selfApprovalBlocked ? "You prepared this payroll, so someone else must approve it." : null,
      canPay: run.status === "approved" && can(ctx, "payroll.approve") && !ctx.support,
      canCancel: ["draft", "approved"].includes(run.status) && (can(ctx, "payroll.approve") || (run.status === "draft" && can(ctx, "payroll.prepare"))) && !ctx.support,
      canBank: can(ctx, "hr.salary") && run.status !== "cancelled",
    };
  });
}

async function lockRun(tx: Tx, id: string) {
  const [run] = await tx.select().from(R).where(eq(R.id, parse(uuid, id))).for("update");
  if (!run) throw new NotFoundError("Payroll not found.");
  return run;
}

/** Re-read employees, leave and attendance into a draft, keeping manual adjustments. */
export async function recalculateRun(ctx: OrgContext, id: string) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const run = await lockRun(tx, id);
    if (run.status !== "draft") throw new ConflictError("Only a draft payroll can be recalculated.");
    const old = await tx.select().from(P).where(eq(P.runId, run.id));
    const keep = new Map(old.map((s) => [s.employeeId, { otherEarnings: s.otherEarnings, otherEarningsNote: s.otherEarningsNote, otherDeductions: s.otherDeductions, otherDeductionsNote: s.otherDeductionsNote, taxDeduction: s.taxDeduction }]));
    const n = await buildPayslips(tx, ctx, run, keep);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payroll.recalculated", subjectType: "payroll_run", subjectId: run.id, after: { employees: n }, ...ctx.request });
  });
}

const amount = z.union([z.literal(""), z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount like 500 or 500.50")]).optional().transform((v) => v || "0");
// Left out = keep the hours already on the payslip; empty = zero.
const hours = z.union([z.literal(""), z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Hours, e.g. 4 or 2.5")]).optional().transform((v) => (v === undefined ? undefined : v || "0"));
export const payslipAdjustSchema = z.object({
  overtimeHours: hours, overtimeHolidayHours: hours,
  otherEarnings: amount, otherEarningsNote: optionalText(200), otherDeductions: amount, otherDeductionsNote: optionalText(200), taxDeduction: amount,
});
export async function adjustPayslip(ctx: OrgContext, payslipId: string, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  const d = parse(payslipAdjustSchema, input);
  if (m(d.otherEarnings).gt(0) && !d.otherEarningsNote) throw new ValidationError("Say what the other earnings are for.", { otherEarningsNote: "Required" });
  if (m(d.otherDeductions).gt(0) && !d.otherDeductionsNote) throw new ValidationError("Say what the other deductions are for.", { otherDeductionsNote: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [slip] = await tx.select().from(P).where(eq(P.id, parse(uuid, payslipId)));
    if (!slip) throw new NotFoundError("Payslip not found.");
    const run = await lockRun(tx, slip.runId);
    if (run.status !== "draft") throw new ConflictError("This payroll is no longer a draft.");
    const settings = await payrollSettingsTx(tx);
    d.overtimeHours ??= slip.overtimeHours; d.overtimeHolidayHours ??= slip.overtimeHolidayHours;
    if (slip.overtimePolicy === "none" && (m(d.overtimeHours!).gt(0) || m(d.overtimeHolidayHours!).gt(0))) throw new ValidationError(`${slip.fullName} is set to receive no overtime. Change this on their employee record first.`, { overtimeHours: "No overtime" });
    const c = calculatePayslip({ basicSalary: slip.basicSalary, allowances: (slip.allowances ?? []).map((a) => ({ ...a, amount: a.amount })), calendarDays: slip.calendarDays, paidDays: slip.paidDays, workingDays: slip.workingDays,
      unpaidLeaveDays: Number(slip.unpaidLeaveDays), absentDays: Number(slip.absentDays), overtimeHours: d.overtimeHours!, overtimeHolidayHours: d.overtimeHolidayHours!, otherEarnings: d.otherEarnings, otherDeductions: d.otherDeductions, taxDeduction: d.taxDeduction, pensionEnrolled: slip.pensionEnrolled,
      // Use the overtime basis captured when the payslip was calculated.
      overtime: slip.overtimeHourly != null ? { policy: slip.overtimePolicy === "none" ? "none" : "custom", hourlyAmount: slip.overtimeHourly, rateNormal: slip.overtimeRateNormal, rateHoliday: slip.overtimeRateHoliday } : undefined },
      { pensionEmployeeRate: String(settings.pensionEmployeeRate), pensionEmployerRate: String(settings.pensionEmployerRate), overtimeRateNormal: String(settings.overtimeRateNormal), overtimeRateHoliday: String(settings.overtimeRateHoliday), standardHoursMonth: String(settings.standardHoursMonth) });
    // The stored allowances are already pro-rated, so keep the stored basic pay and allowance totals.
    const gross = m(slip.basicPay).plus(slip.allowancesTotal).plus(c.overtimePay).plus(d.otherEarnings).plus(slip.serviceCharge).minus(slip.unpaidDeduction);
    const ded = m(slip.pensionEmployee).plus(d.taxDeduction).plus(d.otherDeductions).plus(slip.recurringDeductionsTotal);
    if (gross.minus(ded).lt(0)) throw new ValidationError("Deductions cannot be more than the pay.", { otherDeductions: "Too much" });
    await tx.update(P).set({ overtimeHours: d.overtimeHours, overtimeHolidayHours: d.overtimeHolidayHours, overtimePay: c.overtimePay, otherEarnings: d.otherEarnings, otherEarningsNote: d.otherEarningsNote, otherDeductions: d.otherDeductions, otherDeductionsNote: d.otherDeductionsNote,
      taxDeduction: d.taxDeduction, gross: gross.toFixed(2), totalDeductions: ded.toFixed(2), net: gross.minus(ded).toFixed(2), updatedAt: new Date() }).where(eq(P.id, slip.id));
    await refreshTotals(tx, run.id);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payslip.adjusted", subjectType: "payroll_run", subjectId: run.id,
      before: { employee: slip.employeeNo, overtime: slip.overtimeHours, other: slip.otherEarnings, deductions: slip.otherDeductions, tax: slip.taxDeduction, net: slip.net }, after: { ...d, net: gross.minus(ded).toFixed(2) }, ...ctx.request });
    return run.id;
  });
}

export async function approveRun(ctx: OrgContext, id: string) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.approve");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const run = await lockRun(tx, id);
    if (run.status !== "draft") throw new ConflictError("Only a draft payroll can be approved.");
    if (run.preparedBy === ctx.user.id && ctx.approvalsRequired) throw new ForbiddenError("You prepared this payroll, so someone else must approve it.");
    if (run.employees === 0) throw new ValidationError("This payroll has no payslips.");
    await tx.update(R).set({ status: "approved", approvedBy: ctx.user.id, approvedAt: new Date() }).where(eq(R.id, run.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payroll.approved", subjectType: "payroll_run", subjectId: run.id, after: { runNo: run.runNo, employees: run.employees, net: run.net, selfApproved: run.preparedBy === ctx.user.id }, ...ctx.request });
  });
}

export async function markRunPaid(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.approve");
  const d = parse(z.object({ reference: text(2, 80, "Payment reference") }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const run = await lockRun(tx, id);
    if (run.status !== "approved") throw new ConflictError("Only an approved payroll can be marked paid.");
    await tx.update(R).set({ status: "paid", paidBy: ctx.user.id, paidAt: new Date(), paymentReference: d.reference }).where(eq(R.id, run.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payroll.paid", subjectType: "payroll_run", subjectId: run.id, after: { runNo: run.runNo, reference: d.reference, net: run.net }, ...ctx.request });
  });
}

export async function cancelRun(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "payroll");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const d = parse(z.object({ reason: text(3, 500, "Reason") }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const run = await lockRun(tx, id);
    if (!(can(ctx, "payroll.approve") || (run.status === "draft" && can(ctx, "payroll.prepare")))) throw new ForbiddenError("You cannot cancel this payroll.");
    if (!["draft", "approved"].includes(run.status)) throw new ConflictError("Only a draft or approved payroll can be cancelled.");
    await tx.update(R).set({ status: "cancelled", cancelledReason: d.reason }).where(eq(R.id, run.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payroll.cancelled", subjectType: "payroll_run", subjectId: run.id, before: { status: run.status }, after: { reason: d.reason }, ...ctx.request });
  });
}

// ---------------------------------------------------------------- self-service and payslips
export async function myPayslips(ctx: OrgContext) {
  requireFeature(ctx, "payroll");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) return null;
    return tx.select({ id: P.id, period: R.periodStart, status: R.status, gross: P.gross, deductions: P.totalDeductions, net: P.net }).from(P).innerJoin(R, eq(R.id, P.runId))
      .where(and(eq(P.employeeId, a.me.id), inArray(R.status, ["approved", "paid"]))).orderBy(desc(R.periodStart));
  });
}

/** One payslip: for its employee (once approved) or for payroll staff. */
export async function getPayslip(ctx: OrgContext, id: string) {
  requireFeature(ctx, "payroll");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [row] = await tx.select({ p: P, r: R }).from(P).innerJoin(R, eq(R.id, P.runId)).where(eq(P.id, parse(uuid, id)));
    if (!row) throw new NotFoundError("Payslip not found.");
    const a = await hrAccess(tx, ctx);
    const mine = a.me?.id === row.p.employeeId && ["approved", "paid"].includes(row.r.status);
    if (!mine && !canSee(ctx)) throw new NotFoundError("Payslip not found.");
    return { slip: row.p, run: row.r };
  });
}

// ---------------------------------------------------------------- bank and pension files
const csv = (rows: (string | number | null)[][]) => rows.map((r) => r.map((v) => { const s = String(v ?? ""); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n") + "\r\n";

export async function payrollFile(ctx: OrgContext, id: string, kind: "bank" | "pension" | "register") {
  requireSee(ctx);
  if (kind === "bank" && !can(ctx, "hr.salary")) throw new ForbiddenError("Bank transfer files need salary access.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [run] = await tx.select().from(R).where(eq(R.id, parse(uuid, id)));
    if (!run || run.status === "cancelled") throw new NotFoundError("Payroll not found.");
    const slips = await tx.select().from(P).where(eq(P.runId, run.id)).orderBy(asc(P.employeeNo));
    let body: string;
    if (kind === "bank") {
      const emps = await tx.select({ id: schema.employees.id, enc: schema.employees.bankDetailsEnc }).from(schema.employees).where(inArray(schema.employees.id, slips.map((s) => s.employeeId).concat("00000000-0000-0000-0000-000000000000")));
      const bank = new Map(emps.map((e) => [e.id, e.enc ? JSON.parse(unseal(e.enc)) as { bankName: string; accountName: string; accountNumber: string } : null]));
      body = csv([["Employee no", "Name", "Bank", "Account name", "Account number", "Amount", "Reference"], ...slips.filter((s) => m(s.net).gt(0)).map((s) => {
        const b = bank.get(s.employeeId);
        return [s.employeeNo, s.fullName, b?.bankName ?? "MISSING", b?.accountName ?? "", b?.accountNumber ?? "", s.net, `Salary ${run.periodStart.slice(0, 7)}`];
      })]);
    } else if (kind === "pension") {
      const ids = await tx.select({ id: schema.employees.id, nid: schema.employees.nationalId, pp: schema.employees.passportNo }).from(schema.employees);
      const idOf = new Map(ids.map((e) => [e.id, e.nid ?? e.pp ?? ""]));
      const enrolled = slips.filter((s) => s.pensionEnrolled);
      body = csv([["Employee no", "Name", "ID / passport", "Nationality", "Pensionable pay", "Employee contribution", "Employer contribution", "Total"], ...enrolled.map((s) => [s.employeeNo, s.fullName, idOf.get(s.employeeId) ?? "", s.nationality, s.pensionablePay, s.pensionEmployee, s.pensionEmployer, add(s.pensionEmployee, s.pensionEmployer)]),
        ["", "Total", "", "", add(...enrolled.map((s) => s.pensionablePay)), add(...enrolled.map((s) => s.pensionEmployee)), add(...enrolled.map((s) => s.pensionEmployer)), add(...enrolled.map((s) => add(s.pensionEmployee, s.pensionEmployer)))]]);
    } else {
      body = csv([["Employee no", "Name", "Department", "Paid days", "Basic pay", "Allowances", "Overtime", "Other earnings", "Unpaid days", "Unpaid deduction", "Gross", "Pension (employee)", "Tax", "Other deductions", "Net", "Pension (employer)"],
        ...slips.map((s) => [s.employeeNo, s.fullName, s.department ?? "", `${s.paidDays}/${s.calendarDays}`, s.basicPay, s.allowancesTotal, s.overtimePay, s.otherEarnings, Number(s.unpaidLeaveDays) + Number(s.absentDays), s.unpaidDeduction, s.gross, s.pensionEmployee, s.taxDeduction, add(s.otherDeductions, s.recurringDeductionsTotal), s.net, s.pensionEmployer]),
        ["", "Total", "", "", add(...slips.map((s) => s.basicPay)), add(...slips.map((s) => s.allowancesTotal)), add(...slips.map((s) => s.overtimePay)), add(...slips.map((s) => s.otherEarnings)), "", add(...slips.map((s) => s.unpaidDeduction)), run.gross, run.pensionEmployee, add(...slips.map((s) => s.taxDeduction)), add(...slips.map((s) => add(s.otherDeductions, s.recurringDeductionsTotal))), run.net, run.pensionEmployer]]);
    }
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `payroll.${kind}_file_downloaded`, subjectType: "payroll_run", subjectId: run.id, after: { runNo: run.runNo, rows: slips.length }, ...ctx.request });
    return { filename: `${run.runNo}-${kind}.csv`, body, missingBank: kind === "bank" ? body.includes("MISSING") : false };
  });
}

/** Months that already have an active payroll, for the "prepare" form. */
export async function payrollMonths(ctx: OrgContext) {
  requireSee(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => (await tx.select({ p: R.periodStart }).from(R).where(ne(R.status, "cancelled"))).map((r) => r.p.slice(0, 7)));
}

// ---------------------------------------------------------------- automatic monthly draft
/** Switch the automatic monthly draft on (day 1–28) or off (""). Drafts are prepared in the caller's name. */
export async function saveAutoPrepare(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  const d = parse(z.object({ day: z.union([z.literal(""), z.coerce.number().int().min(1, "Day 1 to 28").max(28, "Day 1 to 28")]) }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const before = await payrollSettingsTx(tx);
    const set = d.day === "" ? { autoPrepareDay: null, autoPrepareUser: null } : { autoPrepareDay: d.day, autoPrepareUser: ctx.user.id };
    await tx.insert(schema.payrollSettings).values({ orgId: ctx.org.id, pensionEmployeeRate: "7.00", pensionEmployerRate: "7.00", overtimeRateNormal: "1.25", overtimeRateHoliday: "1.50", standardHoursMonth: "208.00", workStart: "08:00", lateAfterMinutes: 15, ...set })
      .onConflictDoUpdate({ target: schema.payrollSettings.orgId, set: { ...set, updatedAt: new Date() } });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payroll.auto_prepare_changed", subjectType: "payroll_settings", subjectId: ctx.org.id, before: { day: before.autoPrepareDay ?? null }, after: { day: d.day || null }, ...ctx.request });
  });
}
export async function autoPrepareInfo(ctx: OrgContext) {
  requireSee(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const s = await payrollSettingsTx(tx);
    if (!s.autoPrepareDay || !s.autoPrepareUser) return { day: null, by: null };
    const [u] = await tx.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, s.autoPrepareUser));
    return { day: s.autoPrepareDay, by: u?.name ?? null };
  });
}

/**
 * Called once a day by the scheduler. For each organisation whose day has come and that has no
 * payroll for this month yet (not even a cancelled one), prepare the draft. Each organisation is
 * handled separately; one failure does not stop the others. Returns a summary without personal data.
 */
export async function runAutoPrepare(now = new Date()) {
  const { withSystem } = await import("@/db");
  const { sql } = await import("drizzle-orm");
  const { resolveOrgContext } = await import("@/modules/access/context");
  const due = (await withSystem((tx) => tx.execute(sql`select * from due_auto_payrolls()`))).rows as { org_id: string; slug: string; time_zone: string; auto_prepare_day: number; user_id: string }[];
  const out: { org: string; result: string }[] = [];
  for (const o of due) {
    try {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: o.time_zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
      if (Number(today.slice(8, 10)) < o.auto_prepare_day) { out.push({ org: o.org_id, result: "not yet" }); continue; }
      const month = today.slice(0, 7);
      const [user] = await withTenant(o.org_id, o.user_id, (tx) => tx.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, o.user_id)));
      if (!user) { out.push({ org: o.org_id, result: "user missing" }); continue; }
      const exists = await withTenant(o.org_id, o.user_id, (tx) => tx.select({ id: R.id }).from(R).where(eq(R.periodStart, `${month}-01`)));
      if (exists.length) { out.push({ org: o.org_id, result: "already exists" }); continue; }
      const ctx = await resolveOrgContext(o.slug, user, { ip: null, userAgent: "scheduler" });
      await createRun(ctx, { month, notes: "Prepared automatically" });
      out.push({ org: o.org_id, result: "prepared" });
    } catch (e) {
      out.push({ org: o.org_id, result: `failed: ${(e as Error).message.slice(0, 120)}` });
    }
  }
  return out;
}
