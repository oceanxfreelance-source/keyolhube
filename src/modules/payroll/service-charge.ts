// Service charge distribution. Each month: the amount collected, and how to share it.
// - Basis: days worked (attendance: present or late = 1, half day = 0.5, plus paid leave if chosen)
//   or calendar days employed in the month.
// - Weighting: equal per day, or by each person's points (e.g. 1 for staff, 1.5 for supervisors,
//   0.5 for trainees). Points 0 = not eligible.
// - Optional: leave out people on probation, or with fewer than N days.
// Share = amount x (days x points) / total. Worked out in laari with the largest-remainder method, so
// the shares always add up to the amount exactly. A second person approves; the shares are then paid
// on that month's payslips (not pensionable). Locked once that month's payroll is approved.
import "server-only";
import Big from "big.js";
import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { fmt, m, moneyInput } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { notifyMembers } from "@/modules/notifications/notify";
import { countLeaveDays } from "@/modules/hr/days";
import { GREY, letterheadDoc, signatures, table } from "@/modules/documents/letterhead";
import { monthBounds, paidDaysInMonth } from "./calc";

const M = schema.serviceChargeMonths, SH = schema.serviceChargeShares, E = schema.employees;
export const SC_STATUS_LABEL = { draft: "Draft", approved: "Approved", cancelled: "Cancelled" } as const;
const monthName = (start: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${start.slice(0, 7)}-01T00:00:00Z`));

/** Split `amount` in proportion to the weights, to the cent, with the shares adding up exactly. */
export function distribute(amount: string, rows: { id: string; weight: Big }[]): Map<string, string> {
  const out = new Map<string, string>();
  const total = rows.reduce((t, r) => t.plus(r.weight), new Big(0));
  if (total.eq(0)) return out;
  const cents = new Big(amount).times(100).round(0, 0);
  const exact = rows.map((r) => ({ id: r.id, v: cents.times(r.weight).div(total) }));
  const base = exact.map((x) => ({ id: x.id, c: x.v.round(0, 0), rem: x.v.minus(x.v.round(0, 0)) }));
  let left = Number(cents.minus(base.reduce((t, x) => t.plus(x.c), new Big(0))));
  // Hand out the remaining cents to the largest remainders (ties: in the order given).
  for (const x of [...base].sort((a, b) => b.rem.cmp(a.rem))) { if (left <= 0) break; x.c = x.c.plus(1); left--; }
  for (const x of base) out.set(x.id, x.c.div(100).toFixed(2));
  return out;
}

const prepSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose the month"),
  amount: moneyInput("Service charge collected"),
  basis: z.enum(["attendance", "employed"]),
  weighting: z.enum(["equal", "points"]),
  includePaidLeave: z.union([z.literal("on"), z.literal(""), z.boolean()]).optional().transform((v) => v === true || v === "on"),
  excludeProbation: z.union([z.literal("on"), z.literal(""), z.boolean()]).optional().transform((v) => v === true || v === "on"),
  minDays: z.coerce.number().int().min(0, "0 to 31").max(31, "0 to 31").optional().default(0),
  notes: optionalText(1000),
});
type Prep = z.infer<typeof prepSchema>;

async function payrollLocked(tx: Tx, periodStart: string) {
  const [r] = await tx.select({ no: schema.payrollRuns.runNo, status: schema.payrollRuns.status }).from(schema.payrollRuns)
    .where(and(eq(schema.payrollRuns.periodStart, periodStart), inArray(schema.payrollRuns.status, ["approved", "paid"])));
  return r ?? null;
}

async function computeTx(tx: Tx, d: Prep) {
  const b = monthBounds(d.month);
  const emps = (await tx.select().from(E).where(lte(E.joinDate, b.end)).orderBy(asc(E.fullName))).filter((e) => !e.terminationDate || e.terminationDate >= b.start);
  const ids = emps.map((e) => e.id);
  const holidays = (await tx.select({ d: schema.publicHolidays.holidayDate }).from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, b.start), lte(schema.publicHolidays.holidayDate, b.end)))).map((h) => h.d);
  const days = new Map<string, number>();
  if (d.basis === "employed") for (const e of emps) days.set(e.id, paidDaysInMonth(d.month, e.joinDate, e.terminationDate));
  else if (ids.length) {
    const A = schema.attendanceRecords;
    for (const r of await tx.select({ e: A.employeeId, s: A.status }).from(A).where(and(inArray(A.employeeId, ids), gte(A.workDate, b.start), lte(A.workDate, b.end)))) {
      const v = r.s === "present" || r.s === "late" ? 1 : r.s === "half_day" ? 0.5 : 0;
      days.set(r.e, (days.get(r.e) ?? 0) + v);
    }
    if (d.includePaidLeave) {
      const L = schema.leaveRequests;
      const leave = await tx.select({ e: L.employeeId, s: L.startDate, t: L.endDate, n: L.days }).from(L).innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, L.leaveTypeId))
        .where(and(inArray(L.employeeId, ids), eq(L.status, "approved"), eq(schema.leaveTypes.paid, true), lte(L.startDate, b.end), gte(L.endDate, b.start)));
      for (const l of leave) days.set(l.e, (days.get(l.e) ?? 0) + (l.s >= b.start && l.t <= b.end ? Number(l.n) : countLeaveDays(l.s > b.start ? l.s : b.start, l.t < b.end ? l.t : b.end, holidays)));
    }
  }
  const rows = emps.map((e) => {
    const dd = days.get(e.id) ?? 0, pts = d.weighting === "points" ? Number(e.serviceChargePoints) : Number(e.serviceChargePoints) > 0 ? 1 : 0;
    const reason = Number(e.serviceChargePoints) === 0 ? "Not eligible (0 points)"
      : d.excludeProbation && e.probationEnd && e.probationEnd > b.end ? "On probation"
      : dd === 0 ? "No days in the month"
      : dd < d.minDays ? `Fewer than ${d.minDays} days` : null;
    return { e, days: dd, points: pts, reason, weight: reason ? new Big(0) : new Big(dd).times(pts) };
  });
  const elig = rows.filter((r) => !r.reason);
  if (!elig.length) throw new ValidationError(d.basis === "attendance" ? "Nobody has attendance days in that month. Use days employed instead, or record attendance first." : "Nobody is eligible in that month.");
  const shares = distribute(d.amount, elig.map((r) => ({ id: r.e.id, weight: r.weight })));
  return rows.map((r) => ({ employeeId: r.e.id, days: r.days.toFixed(1), points: r.points.toFixed(2), amount: shares.get(r.e.id) ?? "0.00", excludedReason: r.reason }));
}

/** Prepare (or redo, while a draft) the service charge for a month. */
export async function prepareServiceCharge(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.prepare");
  if (!can(ctx, "hr.salary")) throw new ForbiddenError("You need salary access to prepare service charge.");
  const d = parse(prepSchema, input);
  if (m(d.amount).lte(0)) throw new ValidationError("Enter the amount collected.", { amount: "Above zero" });
  const periodStart = `${d.month}-01`;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const locked = await payrollLocked(tx, periodStart);
    if (locked) throw new ConflictError(`Payroll ${locked.no} for ${monthName(periodStart)} is already ${locked.status}, so its service charge can no longer change.`);
    const [cur] = await tx.select().from(M).where(and(eq(M.periodStart, periodStart), ne(M.status, "cancelled")));
    if (cur && cur.status !== "draft") throw new ConflictError("This month's service charge is approved. Cancel it first to change it.");
    const shares = await computeTx(tx, d);
    const distributed = shares.reduce((t, s) => t.plus(s.amount), m(0)).toFixed(2), people = shares.filter((s) => !s.excludedReason).length;
    const vals = { amount: m(d.amount).toFixed(2), basis: d.basis, weighting: d.weighting, includePaidLeave: d.includePaidLeave, minDays: d.minDays, excludeProbation: d.excludeProbation, notes: d.notes, distributed, people };
    let id: string;
    if (cur) { await tx.update(M).set(vals).where(eq(M.id, cur.id)); await tx.delete(SH).where(eq(SH.monthId, cur.id)); id = cur.id; }
    else id = (await tx.insert(M).values({ orgId: ctx.org.id, periodStart, preparedBy: ctx.user.id, ...vals }).returning({ id: M.id }))[0]!.id;
    await tx.insert(SH).values(shares.map((s) => ({ orgId: ctx.org.id, monthId: id, ...s })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: cur ? "service_charge.recalculated" : "service_charge.prepared", subjectType: "service_charge", subjectId: id, after: { month: d.month, ...vals }, ...ctx.request });
    return id;
  });
}

export async function approveServiceCharge(ctx: OrgContext, id: string) {
  requireFeature(ctx, "payroll"); requireWrite(ctx, "payroll.approve");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(M).where(eq(M.id, parse(uuid, id)));
    if (!x) throw new NotFoundError("Service charge not found.");
    if (x.status !== "draft") throw new ConflictError("Only a draft can be approved.");
    if (x.preparedBy === ctx.user.id && ctx.approvalsRequired) throw new ForbiddenError("You prepared this service charge, so someone else must approve it.");
    const locked = await payrollLocked(tx, x.periodStart);
    if (locked) throw new ConflictError(`Payroll ${locked.no} for this month is already ${locked.status}.`);
    await tx.update(M).set({ status: "approved", approvedBy: ctx.user.id, approvedAt: new Date() }).where(eq(M.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "service_charge.approved", subjectType: "service_charge", subjectId: x.id, after: { month: x.periodStart, amount: x.amount, people: x.people }, ...ctx.request });
    // Tell each person their share.
    const rows = await tx.select({ member: E.memberId, amount: SH.amount }).from(SH).innerJoin(E, eq(E.id, SH.employeeId)).where(eq(SH.monthId, x.id));
    for (const r of rows) if (r.member && m(r.amount).gt(0)) await notifyMembers(tx, ctx.org.id, [r.member], { type: "service_charge.approved", title: `Service charge for ${monthName(x.periodStart)}`, body: `Your share is ${fmt(r.amount, ctx.org.baseCurrency)}. It will be paid with your salary.`, link: `/o/${ctx.org.slug}/payroll` });
  });
}

export async function cancelServiceCharge(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "payroll");
  const d = parse(z.object({ reason: text(3, 500, "Reason") }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(M).where(eq(M.id, parse(uuid, id)));
    if (!x) throw new NotFoundError("Service charge not found.");
    if (ctx.support || !(can(ctx, "payroll.approve") || (x.status === "draft" && can(ctx, "payroll.prepare")))) throw new ForbiddenError("You cannot cancel this service charge.");
    if (x.status === "cancelled") throw new ConflictError("Already cancelled.");
    const locked = await payrollLocked(tx, x.periodStart);
    if (locked) throw new ConflictError(`Payroll ${locked.no} for this month is already ${locked.status}, so its service charge is final.`);
    await tx.update(M).set({ status: "cancelled", cancelledReason: d.reason }).where(eq(M.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "service_charge.cancelled", subjectType: "service_charge", subjectId: x.id, before: { status: x.status }, after: { reason: d.reason }, ...ctx.request });
  });
}

export async function listServiceCharge(ctx: OrgContext) {
  requireFeature(ctx, "payroll");
  if (!(can(ctx, "payroll.prepare") || can(ctx, "payroll.approve"))) return [];
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(M).where(ne(M.status, "cancelled")).orderBy(asc(M.periodStart)));
}

export async function getServiceCharge(ctx: OrgContext, month: string) {
  requireFeature(ctx, "payroll");
  if (!(can(ctx, "payroll.prepare") || can(ctx, "payroll.approve"))) throw new ForbiddenError("Payroll prepares the service charge.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError("Choose a month.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(M).where(and(eq(M.periodStart, `${month}-01`), ne(M.status, "cancelled")));
    const locked = await payrollLocked(tx, `${month}-01`);
    if (!x) return { month: null, shares: [], locked, names: {} as Record<string, string> };
    const shares = await tx.select({ s: SH, name: E.fullName, no: E.employeeNo, job: E.jobTitle, dept: schema.departments.name }).from(SH).innerJoin(E, eq(E.id, SH.employeeId))
      .leftJoin(schema.departments, eq(schema.departments.id, E.departmentId)).where(eq(SH.monthId, x.id)).orderBy(asc(schema.departments.name), asc(E.fullName));
    const ids = [x.preparedBy, x.approvedBy].filter((v): v is string => !!v);
    const names = Object.fromEntries((await tx.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, ids))).map((u) => [u.id, u.name]));
    return { month: x, locked, names, shares: shares.map((r) => ({ ...r.s, name: r.name, no: r.no, jobTitle: r.job, department: r.dept })) };
  });
}

/** For payroll: approved shares for the month. */
export async function serviceChargeForPayrollTx(tx: Tx, periodStart: string) {
  const [x] = await tx.select({ id: M.id }).from(M).where(and(eq(M.periodStart, periodStart), eq(M.status, "approved")));
  if (!x) return new Map<string, string>();
  return new Map((await tx.select({ e: SH.employeeId, a: SH.amount }).from(SH).where(eq(SH.monthId, x.id))).filter((r) => m(r.a).gt(0)).map((r) => [r.e, r.a]));
}

/** The distribution sheet for the staff notice board: who got what, and how it was worked out. */
export async function serviceChargePdf(ctx: OrgContext, month: string) {
  const { month: x, shares, names } = await getServiceCharge(ctx, month);
  if (!x) throw new NotFoundError("No service charge for that month.");
  const cur = ctx.org.baseCurrency;
  const s = await letterheadDoc(ctx, { title: `Service charge ${month}`, watermark: x.status === "draft" ? "DRAFT" : null });
  s.text(`SERVICE CHARGE DISTRIBUTION - ${monthName(x.periodStart).toUpperCase()}`, s.M, 12.5, s.bold); s.y -= 18;
  const how = `${fmt(x.amount, cur)} shared among ${x.people} people by ${x.basis === "attendance" ? `days worked${x.includePaidLeave ? " (including paid leave)" : ""}` : "days employed"}${x.weighting === "points" ? " x points" : ", equally per day"}${x.minDays ? `, minimum ${x.minDays} days` : ""}${x.excludeProbation ? ", excluding staff on probation" : ""}.`;
  s.text(how, s.M, 9, s.font, GREY); s.y -= 18;
  const rows = shares;
  table(s, [
    { h: "Employee", w: 170, v: (i) => `${rows[i]!.name} (${rows[i]!.no})` },
    { h: "Department", w: 110, v: (i) => rows[i]!.department ?? "" },
    { h: "Days", w: 45, right: true, v: (i) => String(Number(rows[i]!.days)) },
    ...(x.weighting === "points" ? [{ h: "Points", w: 45, right: true, v: (i: number) => String(Number(rows[i]!.points)) }] : []),
    { h: `Share (${cur})`, w: 80, right: true, v: (i) => (rows[i]!.excludedReason ? rows[i]!.excludedReason!.slice(0, 22) : fmt(rows[i]!.amount)), total: fmt(x.distributed) },
  ], rows.length, 8);
  signatures(s, [
    { title: "Prepared by", name: names[x.preparedBy] ?? null, date: x.createdAt.toISOString().slice(0, 10) },
    { title: "Approved by", name: x.approvedBy ? names[x.approvedBy] ?? null : null, date: x.approvedAt ? x.approvedAt.toISOString().slice(0, 10) : "" },
  ]);
  await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "service_charge.printed", subjectType: "service_charge", subjectId: x.id, ...ctx.request }));
  return { bytes: await s.doc.save(), filename: `service-charge-${month}.pdf` };
}
