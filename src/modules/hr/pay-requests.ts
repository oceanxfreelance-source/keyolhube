// Paperless pay requests: overtime claims and salary advances.
// - Overtime: the employee (or their supervisor or HR, for them) claims hours worked on a day. The
//   supervisor or anyone with attendance.manage approves; the approved hours are written onto that
//   day's attendance record as manual overtime, which payroll pays at the working-day or holiday rate.
// - Salary advance: the employee asks for an amount and a repayment period. Payroll approvers decide;
//   on approval the repayments become monthly deductions that payroll takes automatically.
import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { fmt, m, moneyInput } from "@/lib/money";
import { optionalText, parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature } from "@/modules/access/guards";
import { notifyMembers } from "@/modules/notifications/notify";
import { isHoliday, mayRecord, monthLocked, payrollSettingsTx } from "@/modules/attendance/service";
import { WEEKEND } from "./days";
import { instalments, payMonthOf } from "@/modules/payroll/calc";
export { instalments };
import { hrAccess, membersWith, todayIn, type Access } from "./service";

const OT = schema.overtimeClaims, SA = schema.salaryAdvances, E = schema.employees;
export const PAY_REQUEST_STATUS = { pending: "Waiting for approval", approved: "Approved", rejected: "Not approved", cancelled: "Cancelled" } as const;
const monthName = (d: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d.slice(0, 7)}-01T00:00:00Z`));
const addMonths = (month: string, n: number) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
export const mayApproveAdvance = (ctx: OrgContext) => !ctx.support && (can(ctx, "payroll.approve") || can(ctx, "payroll.prepare"));

async function targetEmployee(tx: Tx, ctx: OrgContext, a: Access, employeeId: string | null, what: string) {
  const id = employeeId ?? a.me?.id;
  if (!id) throw new ValidationError("Your user account is not linked to an employee record yet. Ask HR to link it.");
  const self = a.me?.id === id;
  if (!self && !a.reports.includes(id) && !can(ctx, "hr.manage")) throw new ForbiddenError(`You can ${what} for yourself and the people you supervise.`);
  const [emp] = await tx.select().from(E).where(eq(E.id, id));
  if (!emp) throw new NotFoundError("Employee not found.");
  if (emp.status === "terminated") throw new ValidationError("This employee has left.");
  return { emp, self };
}
async function managerMember(tx: Tx, emp: typeof E.$inferSelect) {
  if (!emp.managerId) return null;
  const [mgr] = await tx.select({ memberId: E.memberId, status: E.status }).from(E).where(eq(E.id, emp.managerId));
  return mgr && mgr.status !== "terminated" ? mgr.memberId : null;
}
async function notifyEmployee(tx: Tx, ctx: OrgContext, employeeId: string, requestedBy: string, n: { type: string; title: string; body?: string; link: string }) {
  const [emp] = await tx.select({ memberId: E.memberId }).from(E).where(eq(E.id, employeeId));
  const req = await tx.select({ id: schema.organisationMembers.id }).from(schema.organisationMembers).where(eq(schema.organisationMembers.userId, requestedBy));
  await notifyMembers(tx, ctx.org.id, [emp?.memberId, ...req.map((r) => r.id)].filter((x): x is string => !!x && x !== ctx.memberId), n);
}

// ---------------------------------------------------------------- overtime claims
const hours = z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Hours, e.g. 2 or 1.5").refine((v) => Number(v) > 0 && Number(v) <= 16, "Between 0.25 and 16 hours")
  .refine((v) => Number.isInteger(Number(v) * 4), "Use quarter hours: .25, .5 or .75");
const claimSchema = z.object({ employeeId: z.union([uuid, z.literal("")]).optional().transform((v) => v || null), workDate: z.iso.date("Enter the day"), hours, reason: z.string().trim().min(3, "Say what the extra work was").max(500) });

export async function claimOvertime(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "attendance");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const d = parse(claimSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const { emp, self } = await targetEmployee(tx, ctx, a, d.employeeId, "claim overtime");
    if (d.workDate > todayIn(ctx.org.timeZone)) throw new ValidationError("Claim overtime after you have worked it.", { workDate: "In the future" });
    if (d.workDate < emp.joinDate) throw new ValidationError("That day is before the joining date.", { workDate: "Before joining" });
    if (emp.overtimePolicy === "none") throw new ValidationError("Overtime is not paid for this employee's job.", { hours: "Not paid" });
    if (await monthLocked(tx, d.workDate)) throw new ConflictError("Payroll for that day is already approved. Speak to HR.");
    const [open] = await tx.select({ id: OT.id }).from(OT).where(and(eq(OT.employeeId, emp.id), eq(OT.workDate, d.workDate), inArray(OT.status, ["pending", "approved"])));
    if (open) throw new ConflictError("There is already an overtime claim for that day.");
    const [r] = await tx.insert(OT).values({ orgId: ctx.org.id, employeeId: emp.id, workDate: d.workDate, hours: d.hours, reason: d.reason, requestedBy: ctx.user.id }).returning({ id: OT.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "overtime.claimed", subjectType: "employee", subjectId: emp.id, after: { date: d.workDate, hours: d.hours, onBehalf: !self }, ...ctx.request });
    const mgr = await managerMember(tx, emp);
    const to = (mgr ? [mgr] : await membersWith(tx, "attendance.manage")).filter((x) => x !== emp.memberId && x !== ctx.memberId);
    await notifyMembers(tx, ctx.org.id, to, { type: "overtime.claimed", title: `${emp.fullName} claimed ${Number(d.hours)} hours of overtime`, body: `${d.workDate}: ${d.reason.slice(0, 120)}`, link: `/o/${ctx.org.slug}/pay-requests?tab=approve` });
    return r!.id;
  });
}

export async function decideOvertime(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "attendance");
  const d = parse(z.object({ decision: z.enum(["approve", "reject"]), approvedHours: z.union([hours, z.literal("")]).optional().transform((v) => v || null), note: optionalText(300) }), input);
  if (d.decision === "reject" && !d.note) throw new ValidationError("Say why it is not approved.", { note: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(OT).where(eq(OT.id, parse(uuid, id))).for("update");
    if (!x) throw new NotFoundError("Claim not found.");
    if (x.status !== "pending") throw new ConflictError("This claim has already been decided.");
    const a = await hrAccess(tx, ctx);
    if (a.me?.id === x.employeeId) throw new ForbiddenError("You cannot approve your own overtime.");
    if (!mayRecord(ctx, a, x.employeeId)) throw new ForbiddenError("Only HR or the employee's supervisor can decide this.");
    const approved = d.approvedHours ?? x.hours;
    if (d.decision === "approve") {
      if (await monthLocked(tx, x.workDate)) throw new ConflictError("Payroll for that day is approved, so its attendance is locked.");
      const A = schema.attendanceRecords;
      const [rec] = await tx.select().from(A).where(and(eq(A.employeeId, x.employeeId), eq(A.workDate, x.workDate)));
      if (!rec) throw new ConflictError("There is no attendance for that day. Record the day in Attendance first, then approve.");
      const holiday = (await isHoliday(tx, x.workDate)) || WEEKEND.includes(new Date(`${x.workDate}T00:00:00Z`).getUTCDay()) && new Date(`${x.workDate}T00:00:00Z`).getUTCDay() === 5;
      await tx.update(A).set({ overtimeHours: approved, overtimeHoliday: holiday, overtimeSource: "manual", updatedAt: new Date() }).where(eq(A.id, rec.id));
    }
    await tx.update(OT).set({ status: d.decision === "approve" ? "approved" : "rejected", approvedHours: d.decision === "approve" ? approved : null, decidedBy: ctx.user.id, decidedAt: new Date(), decisionNote: d.note }).where(eq(OT.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `overtime.${d.decision === "approve" ? "approved" : "rejected"}`, subjectType: "employee", subjectId: x.employeeId, after: { date: x.workDate, claimed: x.hours, approved: d.decision === "approve" ? approved : null, note: d.note }, ...ctx.request });
    await notifyEmployee(tx, ctx, x.employeeId, x.requestedBy, { type: "overtime.decided", link: `/o/${ctx.org.slug}/pay-requests`,
      title: d.decision === "approve" ? `Overtime on ${x.workDate} approved: ${Number(approved)} hours` : `Overtime on ${x.workDate} was not approved`, body: d.note ?? undefined });
  });
}

// ---------------------------------------------------------------- salary advances
const advanceSchema = z.object({ employeeId: z.union([uuid, z.literal("")]).optional().transform((v) => v || null), amount: moneyInput("Amount"), months: z.coerce.number("Choose the months").int().min(1).max(12), reason: z.string().trim().min(3, "Say what the advance is for").max(500) });

export async function requestAdvance(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "payroll");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const d = parse(advanceSchema, input);
  if (m(d.amount).lte(0)) throw new ValidationError("Enter the amount.", { amount: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const { emp, self } = await targetEmployee(tx, ctx, a, d.employeeId, "ask for an advance");
    const [open] = await tx.select({ id: SA.id }).from(SA).where(and(eq(SA.employeeId, emp.id), eq(SA.status, "pending")));
    if (open) throw new ConflictError("There is already an advance request waiting for approval.");
    const [r] = await tx.insert(SA).values({ orgId: ctx.org.id, employeeId: emp.id, amount: m(d.amount).toFixed(2), months: d.months, reason: d.reason, requestedBy: ctx.user.id }).returning({ id: SA.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "advance.requested", subjectType: "employee", subjectId: emp.id, after: { amount: d.amount, months: d.months, onBehalf: !self }, ...ctx.request });
    const to = [...new Set([...(await membersWith(tx, "payroll.approve")), ...(await membersWith(tx, "payroll.prepare"))])].filter((x) => x !== emp.memberId && x !== ctx.memberId);
    await notifyMembers(tx, ctx.org.id, to, { type: "advance.requested", title: `${emp.fullName} asked for a salary advance of ${ctx.org.baseCurrency} ${fmt(d.amount)}`, body: `Repay over ${d.months} month${d.months === 1 ? "" : "s"}: ${d.reason.slice(0, 120)}`, link: `/o/${ctx.org.slug}/pay-requests?tab=approve` });
    return r!.id;
  });
}

export async function decideAdvance(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "payroll");
  if (!mayApproveAdvance(ctx)) throw new ForbiddenError("Only payroll approvers can decide salary advances.");
  const d = parse(z.object({ decision: z.enum(["approve", "reject"]), months: z.coerce.number().int().min(1).max(12).optional(), firstMonth: z.string().regex(/^\d{4}-\d{2}$/, "Choose the month").optional(), note: optionalText(300) }), input);
  if (d.decision === "reject" && !d.note) throw new ValidationError("Say why it is not approved.", { note: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(SA).where(eq(SA.id, parse(uuid, id))).for("update");
    if (!x) throw new NotFoundError("Request not found.");
    if (x.status !== "pending") throw new ConflictError("This request has already been decided.");
    const a = await hrAccess(tx, ctx);
    if (a.me?.id === x.employeeId) throw new ForbiddenError("You cannot approve your own advance.");
    const months = d.months ?? x.months;
    let first: string | null = null;
    if (d.decision === "approve") {
      if (!d.firstMonth) throw new ValidationError("Choose the first repayment month.", { firstMonth: "Required" });
      first = d.firstMonth;
      const R = schema.payrollRuns;
      const [closed] = await tx.select({ id: R.id }).from(R).where(and(eq(R.periodStart, `${first}-01`), inArray(R.status, ["approved", "paid"])));
      if (closed) throw new ValidationError(`Payroll for ${monthName(`${first}-01`)} is already approved. Start repayments from a later month.`, { firstMonth: "Already paid" });
      const { each, last } = instalments(x.amount, months);
      const D = schema.employeeDeductions, name = `Salary advance (${monthName(x.createdAt.toISOString())})`;
      const end = addMonths(first, months - 1);
      if (months === 1 || each === last) await tx.insert(D).values({ orgId: ctx.org.id, employeeId: x.employeeId, name, amount: each, startMonth: `${first}-01`, endMonth: `${end}-01`, createdBy: ctx.user.id, advanceId: x.id });
      else {
        await tx.insert(D).values({ orgId: ctx.org.id, employeeId: x.employeeId, name, amount: each, startMonth: `${first}-01`, endMonth: `${addMonths(first, months - 2)}-01`, createdBy: ctx.user.id, advanceId: x.id });
        await tx.insert(D).values({ orgId: ctx.org.id, employeeId: x.employeeId, name: `${name}, last`, amount: last, startMonth: `${end}-01`, endMonth: `${end}-01`, createdBy: ctx.user.id, advanceId: x.id });
      }
    }
    await tx.update(SA).set({ status: d.decision === "approve" ? "approved" : "rejected", months, firstMonth: first ? `${first}-01` : null, decidedBy: ctx.user.id, decidedAt: new Date(), decisionNote: d.note }).where(eq(SA.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `advance.${d.decision === "approve" ? "approved" : "rejected"}`, subjectType: "employee", subjectId: x.employeeId, after: { amount: x.amount, months, firstMonth: first, note: d.note }, ...ctx.request });
    const plan = first ? instalments(x.amount, months) : null;
    await notifyEmployee(tx, ctx, x.employeeId, x.requestedBy, { type: "advance.decided", link: `/o/${ctx.org.slug}/pay-requests`,
      title: d.decision === "approve" ? `Your salary advance of ${ctx.org.baseCurrency} ${fmt(x.amount)} is approved` : "Your salary advance was not approved",
      body: d.decision === "approve" ? `Repaid ${ctx.org.baseCurrency} ${fmt(plan!.each)} a month from ${monthName(`${first}-01`)}${months > 1 ? ` for ${months} months` : ""}.${d.note ? ` ${d.note}` : ""}` : d.note ?? undefined });
  });
}

export async function cancelPayRequest(ctx: OrgContext, kind: "overtime" | "advance", id: string) {
  const T = kind === "overtime" ? OT : SA;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select({ id: T.id, status: T.status, requestedBy: T.requestedBy, employeeId: T.employeeId }).from(T).where(eq(T.id, parse(uuid, id))).for("update");
    if (!x || x.requestedBy !== ctx.user.id) throw new NotFoundError("Request not found.");
    if (x.status !== "pending") throw new ConflictError("Only a waiting request can be cancelled.");
    await tx.update(T).set({ status: "cancelled" }).where(eq(T.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `${kind}.cancelled`, subjectType: "employee", subjectId: x.employeeId, ...ctx.request });
  });
}

// ---------------------------------------------------------------- lists
/** My requests (and those I made for my team), plus what I may decide. */
export async function payRequests(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const selfIds = a.me ? [a.me.id] : [];
    const ot = ctx.features.has("attendance") ? await tx.select({ r: OT, name: E.fullName, employeeNo: E.employeeNo }).from(OT).innerJoin(E, eq(E.id, OT.employeeId)).orderBy(desc(OT.createdAt)).limit(300) : [];
    const adv = ctx.features.has("payroll") ? await tx.select({ r: SA, name: E.fullName, employeeNo: E.employeeNo, basic: E.basicSalary }).from(SA).innerJoin(E, eq(E.id, SA.employeeId)).orderBy(desc(SA.createdAt)).limit(300) : [];
    const isMine = (r: { employeeId: string; requestedBy: string }) => selfIds.includes(r.employeeId) || r.requestedBy === ctx.user.id;
    const canOt = (employeeId: string) => employeeId !== a.me?.id && mayRecord(ctx, a, employeeId);
    const canAdv = (employeeId: string) => employeeId !== a.me?.id && mayApproveAdvance(ctx);
    return {
      me: a.me ? { id: a.me.id, name: a.me.fullName, overtimeNone: a.me.overtimePolicy === "none" } : null,
      team: a.reports.length ? (await tx.select({ id: E.id, name: E.fullName }).from(E).where(and(inArray(E.id, a.reports), ne(E.status, "terminated")))) : [],
      overtime: { mine: ot.filter((x) => isMine(x.r)).slice(0, 30), toDecide: ot.filter((x) => x.r.status === "pending" && canOt(x.r.employeeId)), decided: ot.filter((x) => x.r.status !== "pending" && x.r.status !== "cancelled" && x.r.decidedBy === ctx.user.id).slice(0, 10) },
      advances: { mine: adv.filter((x) => isMine(x.r)).slice(0, 30), toDecide: adv.filter((x) => x.r.status === "pending" && canAdv(x.r.employeeId)), decided: adv.filter((x) => x.r.status !== "pending" && x.r.status !== "cancelled" && x.r.decidedBy === ctx.user.id).slice(0, 10) },
      canDecideAny: can(ctx, "attendance.manage") || a.reports.length > 0 || mayApproveAdvance(ctx),
      nextPayMonth: payMonthOf(todayIn(ctx.org.timeZone), (await payrollSettingsTx(tx)).payPeriodStartDay),
    };
  });
}
