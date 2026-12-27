// HR: employee records, allowances, leave types, holidays, leave requests and balances.
// Who sees what: people with hr.view see everyone; a manager sees their direct reports; every
// employee linked to a member account sees their own record. Salaries and bank details need hr.salary.
import { and, asc, desc, eq, gte, ilike, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { m } from "@/lib/money";
import { seal, unseal } from "@/lib/sealed";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { notifyMembers } from "@/modules/notifications/notify";
import type { OrgContext } from "@/modules/access/context";
import { can } from "@/modules/access/context";
import { requireFeature, requirePermission, requireWrite } from "@/modules/access/guards";
import { countLeaveDays, daysUntil, serviceMonths } from "./days";

type Emp = typeof schema.employees.$inferSelect;
const E = schema.employees;

export const EMPLOYMENT_TYPE_LABEL = { permanent: "Permanent", contract: "Fixed-term contract", part_time: "Part time", intern: "Intern", casual: "Casual" } as const;
export const EMPLOYEE_STATUS_LABEL = { active: "Active", on_notice: "Serving notice", terminated: "Left" } as const;
export const LEAVE_STATUS_LABEL = { pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" } as const;

export const MALDIVES_LEAVE_TYPES = [
  { code: "ANNUAL", name: "Annual leave", daysPerYear: "30.0", paid: true, requiresDocument: false, minServiceMonths: 12, gender: null, sortOrder: 1 },
  { code: "SICK", name: "Sick leave", daysPerYear: "30.0", paid: true, requiresDocument: true, minServiceMonths: 0, gender: null, sortOrder: 2 },
  { code: "FAMILY", name: "Family responsibility leave", daysPerYear: "10.0", paid: true, requiresDocument: false, minServiceMonths: 0, gender: null, sortOrder: 3 },
  { code: "MATERNITY", name: "Maternity leave", daysPerYear: "60.0", paid: true, requiresDocument: true, minServiceMonths: 0, gender: "female" as const, sortOrder: 4 },
  { code: "PATERNITY", name: "Paternity leave", daysPerYear: "3.0", paid: true, requiresDocument: false, minServiceMonths: 0, gender: "male" as const, sortOrder: 5 },
  { code: "UNPAID", name: "Unpaid leave", daysPerYear: "0.0", paid: false, requiresDocument: false, minServiceMonths: 0, gender: null, sortOrder: 6 },
];
/** Called when an organisation is created. */
export async function seedLeaveTypes(tx: Tx, orgId: string) {
  await tx.insert(schema.leaveTypes).values(MALDIVES_LEAVE_TYPES.map((t) => ({ orgId, ...t }))).onConflictDoNothing();
}

export function todayIn(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// ---------------------------------------------------------------- access
async function myEmployeeRow(tx: Tx, ctx: OrgContext) {
  if (!ctx.memberId) return null;
  const [e] = await tx.select().from(E).where(eq(E.memberId, ctx.memberId));
  return e ?? null;
}
/** Ids of the employees whose direct manager is the current user's employee record. */
async function reportIds(tx: Tx, me: Emp | null) {
  if (!me) return [] as string[];
  return (await tx.select({ id: E.id }).from(E).where(eq(E.managerId, me.id))).map((r) => r.id);
}
export type Access = { all: boolean; me: Emp | null; reports: string[] };
/** Who the current user is in HR terms: sees everyone, their own record, and their direct reports. */
export async function hrAccess(tx: Tx, ctx: OrgContext): Promise<Access> { return access(tx, ctx); }
async function access(tx: Tx, ctx: OrgContext): Promise<Access> {
  const me = await myEmployeeRow(tx, ctx);
  return { all: can(ctx, "hr.view") || !!ctx.support, me, reports: await reportIds(tx, me) };
}
const sees = (a: Access, id: string) => a.all || a.me?.id === id || a.reports.includes(id);
const salaryVisible = (ctx: OrgContext, a: Access, id: string) => can(ctx, "hr.salary") || a.me?.id === id;

/** Strip ciphertext always, and salary unless allowed. */
function shape(e: Emp, showSalary: boolean) {
  const { bankDetailsEnc, basicSalary, bankAccountHint, ...rest } = e;
  return { ...rest, hasBankDetails: !!bankDetailsEnc, basicSalary: showSalary ? basicSalary : null, bankAccountHint: showSalary ? bankAccountHint : null, overtimeHourlyAmount: showSalary ? rest.overtimeHourlyAmount : null };
}
export type EmployeeView = ReturnType<typeof shape>;

export function hrVisible(ctx: OrgContext) { return ctx.features.has("hr"); }

/** Used by attachments: employee documents and leave certificates. */
export async function hrSubjectAccess(tx: Tx, ctx: OrgContext, type: "employee" | "leave_request", id: string, write: boolean) {
  const a = await access(tx, ctx);
  let empId = id;
  if (type === "leave_request") {
    const [l] = await tx.select({ e: schema.leaveRequests.employeeId }).from(schema.leaveRequests).where(eq(schema.leaveRequests.id, id));
    if (!l) return false;
    empId = l.e;
    if (write) return can(ctx, "hr.manage") || a.me?.id === empId;
    return sees(a, empId) || can(ctx, "leave.approve");
  }
  if (write) return can(ctx, "hr.manage");
  return a.all || a.me?.id === empId;
}

// ---------------------------------------------------------------- employees
const optDate = z.union([z.literal(""), z.iso.date("Enter a valid date")]).optional().transform((v) => v || null);
const optUuid = z.union([z.literal(""), z.uuid()]).optional().transform((v) => v || null);
const moneyInput = z.string().trim().regex(/^\d{1,15}(\.\d{1,2})?$/, "Enter an amount like 15000 or 15000.50");
export const employeeSchema = z.object({
  employeeNo: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,29}$/, "Use letters, numbers, - or _ (up to 30)"),
  fullName: text(2, 160, "Full name"),
  preferredName: optionalText(80),
  gender: z.union([z.literal(""), z.enum(["female", "male"])]).optional().transform((v) => v || null),
  dateOfBirth: optDate,
  nationality: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "2-letter country code, e.g. MV"),
  nationalId: optionalText(40), passportNo: optionalText(40), passportExpiry: optDate, workPermitNo: optionalText(40), workPermitExpiry: optDate, visaExpiry: optDate,
  email: z.union([z.literal(""), z.email("Enter a valid email")]).optional().transform((v) => v || null),
  phone: optionalText(40), address: optionalText(500), emergencyContact: optionalText(120), emergencyPhone: optionalText(40),
  departmentId: optUuid, jobTitle: optionalText(120), managerId: optUuid, memberId: optUuid,
  employmentType: z.enum(["permanent", "contract", "part_time", "intern", "casual"]),
  joinDate: z.iso.date("Enter the date they joined"),
  probationEnd: optDate, contractEnd: optDate,
  basicSalary: z.union([z.literal(""), moneyInput]).optional(),
  pensionEnrolled: z.union([z.literal("on"), z.literal("true"), z.literal(""), z.literal("false"), z.boolean()]).optional().transform((v) => v === true || v === "on" || v === "true"),
  // Share of service charge relative to others (1 = standard, 0 = not eligible).
  serviceChargePoints: z.union([z.literal(""), z.string().trim().regex(/^(10(\.0{1,2})?|\d(\.\d{1,2})?)$/, "0 to 10, e.g. 1 or 1.5")]).optional().transform((v) => v || undefined),
});

export async function listEmployees(ctx: OrgContext, f: { q?: string; departmentId?: string; status?: string } = {}) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    if (!a.all && !a.me) throw new ForbiddenError("You do not have access to employee records.");
    const c: SQL[] = [];
    if (!a.all) c.push(inArray(E.id, [a.me!.id, ...a.reports]));
    if (f.q) c.push(or(ilike(E.fullName, `%${f.q}%`), ilike(E.employeeNo, `%${f.q}%`), ilike(E.jobTitle, `%${f.q}%`))!);
    if (f.departmentId) c.push(eq(E.departmentId, f.departmentId));
    if (f.status === "current") c.push(ne(E.status, "terminated"));
    else if (f.status && ["active", "on_notice", "terminated"].includes(f.status)) c.push(eq(E.status, f.status as Emp["status"]));
    const rows = await tx.select({ e: E, department: schema.departments.name }).from(E).leftJoin(schema.departments, eq(schema.departments.id, E.departmentId))
      .where(c.length ? and(...c) : undefined).orderBy(asc(E.fullName));
    return rows.map((r) => ({ ...shape(r.e, salaryVisible(ctx, a, r.e.id)), department: r.department }));
  });
}

export async function getEmployee(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr");
  const eid = parse(uuid, id);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const [row] = await tx.select().from(E).where(eq(E.id, eid));
    if (!row || !sees(a, row.id)) throw new NotFoundError("Employee not found.");
    const showSalary = salaryVisible(ctx, a, row.id);
    const [dept] = row.departmentId ? await tx.select({ name: schema.departments.name }).from(schema.departments).where(eq(schema.departments.id, row.departmentId)) : [];
    const [mgr] = row.managerId ? await tx.select({ id: E.id, name: E.fullName }).from(E).where(eq(E.id, row.managerId)) : [];
    const reports = await tx.select({ id: E.id, name: E.fullName, jobTitle: E.jobTitle }).from(E).where(and(eq(E.managerId, row.id), ne(E.status, "terminated"))).orderBy(asc(E.fullName));
    const allowances = showSalary ? await tx.select().from(schema.employeeAllowances).where(eq(schema.employeeAllowances.employeeId, row.id)).orderBy(asc(schema.employeeAllowances.createdAt)) : [];
    const deductions = showSalary ? await tx.select().from(schema.employeeDeductions).where(and(eq(schema.employeeDeductions.employeeId, row.id), eq(schema.employeeDeductions.active, true))).orderBy(asc(schema.employeeDeductions.startMonth)) : [];
    const [member] = row.memberId ? await tx.select({ name: schema.users.name, email: schema.users.email }).from(schema.organisationMembers).innerJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId)).where(eq(schema.organisationMembers.id, row.memberId)) : [];
    return { employee: shape(row, showSalary), department: dept?.name ?? null, manager: mgr ?? null, reports, allowances, deductions, account: member ?? null, isMe: a.me?.id === row.id, canSalary: can(ctx, "hr.salary") };
  });
}

export async function myEmployee(ctx: OrgContext) {
  if (!ctx.features.has("hr")) return null;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => { const e = await myEmployeeRow(tx, ctx);
    if (!e) return null;
    const [dept] = e.departmentId ? await tx.select({ name: schema.departments.name }).from(schema.departments).where(eq(schema.departments.id, e.departmentId)) : [];
    return { id: e.id, name: e.fullName, preferred: e.preferredName, job: e.jobTitle, dept: dept?.name ?? null, photo: e.photoFileId };
  });
}

export async function saveEmployee(ctx: OrgContext, id: string | null, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.manage");
  const d = parse(employeeSchema, input);
  if (d.basicSalary && !can(ctx, "hr.salary")) throw new ForbiddenError("You do not have permission to set salaries.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const before = id ? (await tx.select().from(E).where(eq(E.id, parse(uuid, id))))[0] : undefined;
    if (id && !before) throw new NotFoundError("Employee not found.");
    if (d.managerId && d.managerId === id) throw new ValidationError("An employee cannot be their own manager.", { managerId: "Choose someone else" });
    if (d.managerId && id) {
      // Refuse a reporting loop (A manages B manages A).
      let cur: string | null = d.managerId; const seen = new Set<string>();
      while (cur && !seen.has(cur)) { if (cur === id) throw new ValidationError("That would create a reporting loop.", { managerId: "Reporting loop" }); seen.add(cur); cur = (await tx.select({ m: E.managerId }).from(E).where(eq(E.id, cur)))[0]?.m ?? null; }
    }
    const { basicSalary, serviceChargePoints, ...rest } = d;
    const values = { ...rest, ...(can(ctx, "hr.salary") ? { basicSalary: basicSalary || before?.basicSalary || "0", ...(serviceChargePoints ? { serviceChargePoints } : {}) } : {}) };
    try {
      if (before) {
        await tx.update(E).set({ ...values, updatedAt: new Date() }).where(eq(E.id, before.id));
        const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => String((before as Record<string, unknown>)[k] ?? "") !== String(v ?? "")).map(([k, v]) => [k, k === "basicSalary" ? "changed" : v]));
        await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.updated", subjectType: "employee", subjectId: before.id, after: changed, ...ctx.request });
        return before.id;
      }
      const [row] = await tx.insert(E).values({ orgId: ctx.org.id, ...values, basicSalary: values.basicSalary ?? "0", createdBy: ctx.user.id }).returning({ id: E.id });
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.created", subjectType: "employee", subjectId: row!.id, after: { employeeNo: d.employeeNo, name: d.fullName }, ...ctx.request });
      return row!.id;
    } catch (e) {
      const msg = `${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ""}`;
      if (msg.includes("employees_org_id_employee_no_key")) throw new ValidationError("Another employee already uses that number.", { employeeNo: "Already used" });
      if (msg.includes("employees_one_per_member")) throw new ValidationError("That user account is already linked to another employee.", { memberId: "Already linked" });
      throw e;
    }
  });
}

export const bankSchema = z.object({ bankName: text(2, 120, "Bank name"), accountName: text(2, 160, "Account name"), accountNumber: z.string().trim().regex(/^[A-Za-z0-9 -]{4,40}$/, "Enter a valid account number") });
export async function setEmployeeBank(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.salary");
  const d = parse(bankSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select().from(E).where(eq(E.id, parse(uuid, id)));
    if (!e) throw new NotFoundError();
    const hint = `••••${d.accountNumber.replace(/\W/g, "").slice(-4)}`;
    await tx.update(E).set({ bankDetailsEnc: seal(JSON.stringify(d)), bankAccountHint: hint, updatedAt: new Date() }).where(eq(E.id, e.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.bank_details_changed", subjectType: "employee", subjectId: e.id, before: { account: e.bankAccountHint }, after: { bank: d.bankName, account: hint }, ...ctx.request });
  });
}
export async function revealEmployeeBank(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr"); requirePermission(ctx, "hr.salary");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select().from(E).where(eq(E.id, parse(uuid, id)));
    if (!e) throw new NotFoundError();
    if (!e.bankDetailsEnc) return null;
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.bank_details_viewed", subjectType: "employee", subjectId: e.id, ...ctx.request });
    return JSON.parse(unseal(e.bankDetailsEnc)) as z.infer<typeof bankSchema>;
  });
}

export async function setEmployeeStatus(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.manage");
  const d = parse(z.object({ status: z.enum(["active", "on_notice", "terminated"]), date: optDate, reason: optionalText(1000) }), input);
  if (d.status === "terminated" && (!d.date || !d.reason || d.reason.length < 3)) throw new ValidationError("Enter the last working day and the reason.", { date: d.date ? "" : "Required", reason: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select().from(E).where(eq(E.id, parse(uuid, id)));
    if (!e) throw new NotFoundError();
    const set = d.status === "terminated" ? { status: d.status, terminationDate: d.date, terminationReason: d.reason } : { status: d.status, terminationDate: null, terminationReason: null };
    await tx.update(E).set({ ...set, updatedAt: new Date() }).where(eq(E.id, e.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.status_changed", subjectType: "employee", subjectId: e.id, before: { status: e.status }, after: { status: d.status, date: d.date, reason: d.reason }, ...ctx.request });
  });
}

export async function addAllowance(ctx: OrgContext, employeeId: string, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.salary");
  const d = parse(z.object({ name: text(2, 80, "Name"), amount: moneyInput, pensionable: z.union([z.literal("on"), z.literal(""), z.boolean()]).optional().transform((v) => v === true || v === "on") }), input);
  if (m(d.amount).lte(0)) throw new ValidationError("Enter an amount above zero.", { amount: "Above zero" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select({ id: E.id }).from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!e) throw new NotFoundError();
    const [a] = await tx.insert(schema.employeeAllowances).values({ orgId: ctx.org.id, employeeId: e.id, ...d }).returning({ id: schema.employeeAllowances.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.allowance_added", subjectType: "employee", subjectId: e.id, after: { name: d.name, amount: d.amount, pensionable: d.pensionable }, ...ctx.request });
    return a!.id;
  });
}
export async function stopAllowance(ctx: OrgContext, allowanceId: string) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.salary");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [a] = await tx.update(schema.employeeAllowances).set({ active: false }).where(eq(schema.employeeAllowances.id, parse(uuid, allowanceId))).returning();
    if (!a) throw new NotFoundError();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.allowance_stopped", subjectType: "employee", subjectId: a.employeeId, after: { name: a.name }, ...ctx.request });
    return a.employeeId;
  });
}

/** A deduction taken every month, e.g. a loan repayment: from the start month, for a number of months or until stopped. */
export async function addDeduction(ctx: OrgContext, employeeId: string, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.salary");
  const d = parse(z.object({
    name: text(2, 80, "Name"), amount: moneyInput,
    startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose the first month"),
    months: z.union([z.literal(""), z.coerce.number().int().min(1, "At least 1").max(360, "At most 360")]).optional(),
  }), input);
  if (m(d.amount).lte(0)) throw new ValidationError("Enter an amount above zero.", { amount: "Above zero" });
  const start = `${d.startMonth}-01`;
  let end: string | null = null;
  if (typeof d.months === "number") { const x = new Date(`${start}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + d.months - 1); end = x.toISOString().slice(0, 10); }
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select({ id: E.id }).from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!e) throw new NotFoundError();
    const [row] = await tx.insert(schema.employeeDeductions).values({ orgId: ctx.org.id, employeeId: e.id, name: d.name, amount: d.amount, startMonth: start, endMonth: end, createdBy: ctx.user.id }).returning({ id: schema.employeeDeductions.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.deduction_added", subjectType: "employee", subjectId: e.id, after: { name: d.name, amount: d.amount, from: start, to: end }, ...ctx.request });
    return row!.id;
  });
}
export async function stopDeduction(ctx: OrgContext, deductionId: string) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.salary");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.update(schema.employeeDeductions).set({ active: false }).where(eq(schema.employeeDeductions.id, parse(uuid, deductionId))).returning();
    if (!r) throw new NotFoundError();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.deduction_stopped", subjectType: "employee", subjectId: r.employeeId, after: { name: r.name }, ...ctx.request });
    return r.employeeId;
  });
}

export async function employeeFormOptions(ctx: OrgContext, excludeId?: string) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const departments = await tx.select({ id: schema.departments.id, name: schema.departments.name }).from(schema.departments).where(eq(schema.departments.active, true)).orderBy(asc(schema.departments.name));
    const managers = (await tx.select({ id: E.id, name: E.fullName }).from(E).where(ne(E.status, "terminated")).orderBy(asc(E.fullName))).filter((x) => x.id !== excludeId);
    const linked = await tx.select({ m: E.memberId, id: E.id }).from(E);
    const taken = new Set(linked.filter((x) => x.m && x.id !== excludeId).map((x) => x.m));
    const members = (await tx.select({ id: schema.organisationMembers.id, name: schema.users.name, email: schema.users.email }).from(schema.organisationMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId)).where(eq(schema.organisationMembers.status, "active")).orderBy(asc(schema.users.name))).filter((x) => !taken.has(x.id));
    const n = ((await tx.execute(sql`select count(*)::int as n from employees`)).rows[0] as { n: number } | undefined)?.n ?? 0;
    return { departments, managers, members, nextNo: `EMP${String(n + 1).padStart(3, "0")}` };
  });
}

// ---------------------------------------------------------------- alerts and dashboard
export type HrAlert = { employeeId: string; name: string; kind: "work_permit" | "passport" | "visa" | "probation" | "contract"; date: string; days: number };
const ALERT_WINDOW = { work_permit: 60, passport: 90, visa: 60, probation: 30, contract: 60 } as const;
export const ALERT_LABEL = { work_permit: "Work permit expires", passport: "Passport expires", visa: "Visa expires", probation: "Probation ends", contract: "Contract ends" } as const;

export async function hrOverview(ctx: OrgContext) {
  requireFeature(ctx, "hr");
  const today = todayIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const scope = a.all ? undefined : inArray(E.id, a.me ? [a.me.id, ...a.reports] : ["00000000-0000-0000-0000-000000000000"]);
    const emps = await tx.select().from(E).where(and(ne(E.status, "terminated"), scope));
    const alerts: HrAlert[] = [];
    for (const e of emps) {
      const add = (kind: HrAlert["kind"], date: string | null) => { if (!date) return; const days = daysUntil(date, today); if (days <= ALERT_WINDOW[kind]) alerts.push({ employeeId: e.id, name: e.fullName, kind, date, days }); };
      add("work_permit", e.workPermitExpiry); add("passport", e.passportExpiry); add("visa", e.visaExpiry);
      if (e.probationEnd && e.probationEnd >= today) add("probation", e.probationEnd);
      if (e.contractEnd) add("contract", e.contractEnd);
    }
    alerts.sort((x, y) => x.days - y.days);
    const onLeave = await tx.select({ id: schema.leaveRequests.id, employeeId: E.id, name: E.fullName, type: schema.leaveTypes.name, end: schema.leaveRequests.endDate }).from(schema.leaveRequests)
      .innerJoin(E, eq(E.id, schema.leaveRequests.employeeId)).innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, schema.leaveRequests.leaveTypeId))
      .where(and(eq(schema.leaveRequests.status, "approved"), lte(schema.leaveRequests.startDate, today), gte(schema.leaveRequests.endDate, today), scope)).orderBy(asc(E.fullName));
    const toDecide = await pendingForMe(tx, ctx, a);
    const byDept = new Map<string, number>();
    for (const e of emps) byDept.set(e.departmentId ?? "", (byDept.get(e.departmentId ?? "") ?? 0) + 1);
    const depts = await tx.select({ id: schema.departments.id, name: schema.departments.name }).from(schema.departments);
    const dn = new Map(depts.map((d) => [d.id, d.name]));
    const headcount = [...byDept.entries()].map(([id, n]) => ({ label: dn.get(id) ?? "No department", value: n })).sort((x, y) => y.value - x.value);
    const expats = emps.filter((e) => e.nationality !== "MV").length;
    const newJoiners = emps.filter((e) => daysUntil(e.joinDate, today) > -31 && e.joinDate <= today).length;
    return { total: emps.length, expats, locals: emps.length - expats, newJoiners, alerts, onLeave, toDecide: toDecide.length, headcount, scopeAll: a.all };
  });
}

// ---------------------------------------------------------------- leave types and holidays
const leaveTypeSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{1,16}$/, "Letters, numbers or _ (up to 16)"),
  name: text(2, 80, "Name"),
  daysPerYear: z.string().trim().regex(/^\d{1,3}(\.[05])?$/, "Whole or half days, e.g. 30 or 2.5"),
  paid: z.union([z.literal("on"), z.boolean()]).optional().transform((v) => v === true || v === "on"),
  requiresDocument: z.union([z.literal("on"), z.boolean()]).optional().transform((v) => v === true || v === "on"),
  minServiceMonths: z.coerce.number().int().min(0).max(120),
  gender: z.union([z.literal(""), z.enum(["female", "male"])]).optional().transform((v) => v || null),
  active: z.union([z.literal("on"), z.boolean()]).optional().transform((v) => v === true || v === "on"),
});
export async function listLeaveTypes(ctx: OrgContext, activeOnly = false) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.leaveTypes).where(activeOnly ? eq(schema.leaveTypes.active, true) : undefined).orderBy(asc(schema.leaveTypes.sortOrder), asc(schema.leaveTypes.name)));
}
export async function saveLeaveType(ctx: OrgContext, id: string | null, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "leave.manage");
  const d = parse(leaveTypeSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    try {
      if (id) {
        const [r] = await tx.update(schema.leaveTypes).set(d).where(eq(schema.leaveTypes.id, parse(uuid, id))).returning({ id: schema.leaveTypes.id });
        if (!r) throw new NotFoundError();
        await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "leave_type.updated", subjectType: "leave_type", subjectId: r.id, after: d, ...ctx.request });
        return r.id;
      }
      const [r] = await tx.insert(schema.leaveTypes).values({ orgId: ctx.org.id, ...d, active: true, sortOrder: 50 }).returning({ id: schema.leaveTypes.id });
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "leave_type.created", subjectType: "leave_type", subjectId: r!.id, after: d, ...ctx.request });
      return r!.id;
    } catch (e) {
      if (`${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ""}`.includes("leave_types_org_id_code_key")) throw new ValidationError("That code is already used.", { code: "Already used" });
      throw e;
    }
  });
}
export async function listHolidays(ctx: OrgContext, year: number) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, `${year}-01-01`), lte(schema.publicHolidays.holidayDate, `${year}-12-31`))).orderBy(asc(schema.publicHolidays.holidayDate)));
}
export async function addHoliday(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "leave.manage");
  const d = parse(z.object({ holidayDate: z.iso.date("Enter a date"), name: text(2, 80, "Name") }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const r = await tx.insert(schema.publicHolidays).values({ orgId: ctx.org.id, ...d }).onConflictDoNothing().returning({ id: schema.publicHolidays.id });
    if (!r.length) throw new ValidationError("There is already a holiday on that date.", { holidayDate: "Already a holiday" });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "holiday.added", subjectType: "holiday", subjectId: r[0]!.id, after: d, ...ctx.request });
  });
}
export async function removeHoliday(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "leave.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [h] = await tx.delete(schema.publicHolidays).where(eq(schema.publicHolidays.id, parse(uuid, id))).returning();
    if (!h) throw new NotFoundError();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "holiday.removed", subjectType: "holiday", subjectId: h.id, before: { date: h.holidayDate, name: h.name }, ...ctx.request });
  });
}

// ---------------------------------------------------------------- balances
export type Balance = { typeId: string; code: string; name: string; paid: boolean; requiresDocument: boolean; entitled: number; adjusted: number; taken: number; pending: number; remaining: number | null; eligible: boolean; reason: string | null };

async function balancesTx(tx: Tx, emp: Emp, year: number, today: string): Promise<Balance[]> {
  const types = await tx.select().from(schema.leaveTypes).where(eq(schema.leaveTypes.active, true)).orderBy(asc(schema.leaveTypes.sortOrder), asc(schema.leaveTypes.name));
  const used = await tx.execute(sql`select leave_type_id, status, sum(days)::text as days from leave_requests
    where employee_id = ${emp.id} and status in ('approved', 'pending') and extract(year from start_date) = ${year} group by leave_type_id, status`);
  const adj = await tx.execute(sql`select leave_type_id, sum(days)::text as days from leave_adjustments where employee_id = ${emp.id} and year = ${year} group by leave_type_id`);
  const u = new Map<string, number>(), a = new Map<string, number>();
  for (const r of used.rows as { leave_type_id: string; status: string; days: string }[]) u.set(`${r.leave_type_id}:${r.status}`, Number(r.days));
  for (const r of adj.rows as { leave_type_id: string; days: string }[]) a.set(r.leave_type_id, Number(r.days));
  const yearEnd = `${year}-12-31`;
  const asOf = today < yearEnd ? today : yearEnd;
  return types.filter((t) => !t.gender || !emp.gender || t.gender === emp.gender).map((t) => {
    const months = serviceMonths(emp.joinDate, asOf);
    const eligible = months >= t.minServiceMonths;
    const unlimited = Number(t.daysPerYear) === 0;
    const entitled = unlimited || !eligible ? 0 : Number(t.daysPerYear);
    const adjusted = a.get(t.id) ?? 0, taken = u.get(`${t.id}:approved`) ?? 0, pending = u.get(`${t.id}:pending`) ?? 0;
    return { typeId: t.id, code: t.code, name: t.name, paid: t.paid, requiresDocument: t.requiresDocument, entitled, adjusted, taken, pending, remaining: unlimited ? null : entitled + adjusted - taken - pending, eligible,
      reason: eligible ? null : `Available after ${t.minServiceMonths} months of service` };
  });
}
export async function leaveBalances(ctx: OrgContext, employeeId: string, year: number) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const [emp] = await tx.select().from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!emp || !(sees(a, emp.id) || can(ctx, "leave.approve"))) throw new NotFoundError("Employee not found.");
    return balancesTx(tx, emp, year, todayIn(ctx.org.timeZone));
  });
}
export async function adjustLeave(ctx: OrgContext, employeeId: string, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "leave.manage");
  const d = parse(z.object({ leaveTypeId: uuid, year: z.coerce.number().int().min(2000).max(2100), days: z.string().trim().regex(/^-?\d{1,3}(\.[05])?$/, "Whole or half days, e.g. 5 or -2.5"), reason: text(3, 500, "Reason") }), input);
  if (Number(d.days) === 0) throw new ValidationError("Enter a number of days other than zero.", { days: "Not zero" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [emp] = await tx.select({ id: E.id }).from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!emp) throw new NotFoundError();
    await tx.insert(schema.leaveAdjustments).values({ orgId: ctx.org.id, employeeId: emp.id, leaveTypeId: d.leaveTypeId, year: d.year, days: d.days, reason: d.reason, createdBy: ctx.user.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "leave.adjusted", subjectType: "employee", subjectId: emp.id, after: d, ...ctx.request });
  });
}

// ---------------------------------------------------------------- leave requests
const leaveRequestSchema = z.object({
  employeeId: optUuid, leaveTypeId: uuid, startDate: z.iso.date("Enter the first day"), endDate: z.iso.date("Enter the last day"),
  halfDay: z.union([z.literal("on"), z.boolean()]).optional().transform((v) => v === true || v === "on"),
  reason: optionalText(1000),
});

/** Request leave for yourself, or (hr.manage) for someone else. */
export async function requestLeave(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "hr");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const d = parse(leaveRequestSchema, input);
  if (d.endDate < d.startDate) throw new ValidationError("The last day is before the first day.", { endDate: "Before the first day" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const empId = d.employeeId ?? a.me?.id;
    if (!empId) throw new ValidationError("Your user account is not linked to an employee record. Ask HR to link it.");
    if (empId !== a.me?.id && !can(ctx, "hr.manage")) throw new ForbiddenError("You can only request leave for yourself.");
    const [emp] = await tx.select().from(E).where(eq(E.id, empId));
    if (!emp) throw new NotFoundError("Employee not found.");
    if (emp.status === "terminated") throw new ValidationError("This employee has left.");
    if (d.startDate < emp.joinDate) throw new ValidationError("Leave cannot start before the joining date.", { startDate: "Before joining" });
    if (d.startDate.slice(0, 4) !== d.endDate.slice(0, 4)) throw new ValidationError("Split leave that crosses into a new year into two requests, one for each year.", { endDate: "Same year as the first day" });
    const [type] = await tx.select().from(schema.leaveTypes).where(and(eq(schema.leaveTypes.id, d.leaveTypeId), eq(schema.leaveTypes.active, true)));
    if (!type) throw new ValidationError("Choose a leave type.", { leaveTypeId: "Required" });
    if (type.gender && emp.gender && type.gender !== emp.gender) throw new ValidationError(`${type.name} does not apply to this employee.`, { leaveTypeId: "Not applicable" });
    const hol = await tx.select({ d: schema.publicHolidays.holidayDate }).from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, d.startDate), lte(schema.publicHolidays.holidayDate, d.endDate)));
    const days = countLeaveDays(d.startDate, d.endDate, hol.map((h) => h.d), d.halfDay);
    if (days <= 0) throw new ValidationError("Those dates are all weekends or public holidays.", { startDate: "No working days" });
    const bal = (await balancesTx(tx, emp, Number(d.startDate.slice(0, 4)), todayIn(ctx.org.timeZone))).find((b) => b.typeId === type.id);
    if (bal && !bal.eligible) throw new ValidationError(`${type.name}: ${bal.reason}.`, { leaveTypeId: "Not yet available" });
    if (bal && bal.remaining != null && days > bal.remaining) throw new ValidationError(`Only ${bal.remaining} day(s) of ${type.name.toLowerCase()} left this year; this request is ${days}.`, { endDate: "More than the balance" });
    try {
      const [r] = await tx.insert(schema.leaveRequests).values({ orgId: ctx.org.id, employeeId: emp.id, leaveTypeId: type.id, startDate: d.startDate, endDate: d.endDate, days: String(days), reason: d.reason, requestedBy: ctx.user.id }).returning({ id: schema.leaveRequests.id });
      const approver = await leaveApproverTx(tx, emp);
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "leave.requested", subjectType: "leave_request", subjectId: r!.id, after: { employee: emp.employeeNo, type: type.code, from: d.startDate, to: d.endDate, days, approver: approver.kind === "supervisor" ? approver.name : "HR" }, ...ctx.request });
      // Tell whoever decides it: the supervisor, or HR when there is no supervisor who can approve.
      const to = approver.kind === "supervisor" ? [approver.memberId] : await membersWith(tx, "leave.approve");
      await notifyMembers(tx, ctx.org.id, to.filter((m) => m !== emp.memberId), { type: "leave.requested", title: `${emp.fullName} requested ${days} day${days === 1 ? "" : "s"} of ${type.name.toLowerCase()}`, body: `${d.startDate}${d.endDate !== d.startDate ? ` to ${d.endDate}` : ""}${d.reason ? `: ${d.reason.slice(0, 120)}` : ""}`, link: `/o/${ctx.org.slug}/leave?tab=approvals` });
      return r!.id;
    } catch (e) {
      if (`${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ""}`.includes("overlaps")) throw new ConflictError("These dates overlap another leave request.");
      throw e;
    }
  });
}

/** Can the current user decide this employee's leave? HR (leave.approve), or their supervisor if HR has
 *  given that supervisor the Supervisor role (leave.approve_team). Never their own. */
export function mayDecide(ctx: OrgContext, a: Access, employeeId: string) {
  if (a.me?.id === employeeId) return false;
  return can(ctx, "leave.approve") || (can(ctx, "leave.approve_team") && a.reports.includes(employeeId));
}

// ---------------------------------------------------------------- supervisors
/** Active members holding a permission through any of their roles. */
export async function membersWith(tx: Tx, permission: string, memberIds?: string[]) {
  if (memberIds && !memberIds.length) return [];
  const rows = await tx.execute(sql`select distinct m.id from organisation_members m join member_roles mr on mr.member_id = m.id join role_permissions rp on rp.role_id = mr.role_id
    where m.status = 'active' and rp.permission_key = ${permission} ${memberIds ? sql`and m.id in (${sql.join(memberIds.map((x) => sql`${x}`), sql`, `)})` : sql``}`);
  return (rows.rows as { id: string }[]).map((r) => r.id);
}
export type LeaveApprover = { kind: "supervisor"; employeeId: string; name: string; memberId: string } | { kind: "hr"; reason: "none" | "no_account" | "no_role"; supervisor: string | null };
/** Who decides this employee's leave: their supervisor if they have an account and the Supervisor role, otherwise HR. */
async function leaveApproverTx(tx: Tx, emp: Pick<Emp, "managerId">): Promise<LeaveApprover> {
  if (!emp.managerId) return { kind: "hr", reason: "none", supervisor: null };
  const [sup] = await tx.select({ id: E.id, name: E.fullName, memberId: E.memberId, status: E.status }).from(E).where(eq(E.id, emp.managerId));
  if (!sup || sup.status === "terminated") return { kind: "hr", reason: "none", supervisor: null };
  if (!sup.memberId) return { kind: "hr", reason: "no_account", supervisor: sup.name };
  if (!(await membersWith(tx, "leave.approve_team", [sup.memberId])).length) return { kind: "hr", reason: "no_role", supervisor: sup.name };
  return { kind: "supervisor", employeeId: sup.id, name: sup.name, memberId: sup.memberId };
}

/** HR gives or takes away the Supervisor role for an employee's user account. */
export async function setSupervisorRole(ctx: OrgContext, employeeId: string, on: boolean) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select().from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!e) throw new NotFoundError("Employee not found.");
    if (!e.memberId) throw new ValidationError("This employee has no user account yet. Invite them and link the account first.");
    if (on && e.status === "terminated") throw new ValidationError("This employee has left.");
    const [role] = await tx.select({ id: schema.roles.id }).from(schema.roles).where(and(eq(schema.roles.key, "supervisor"), eq(schema.roles.isSystem, true)));
    if (!role) throw new ConflictError("The Supervisor role is missing. Contact support.");
    const MR = schema.memberRoles;
    const [has] = await tx.select({ id: MR.id }).from(MR).where(and(eq(MR.memberId, e.memberId), eq(MR.roleId, role.id)));
    if (on && !has) await tx.insert(MR).values({ orgId: ctx.org.id, memberId: e.memberId, roleId: role.id });
    if (!on && has) await tx.delete(MR).where(eq(MR.id, has.id));
    if (on === !!has) return;
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: on ? "employee.supervisor_granted" : "employee.supervisor_removed", subjectType: "employee", subjectId: e.id, after: { employee: e.employeeNo }, ...ctx.request });
    await notifyMembers(tx, ctx.org.id, [e.memberId], on
      ? { type: "supervisor.granted", title: "You are now a supervisor", body: "Leave requests from the people you supervise will come to you for approval.", link: `/o/${ctx.org.slug}/leave?tab=approvals` }
      : { type: "supervisor.removed", title: "Your supervisor role was removed", body: "Leave requests from your team now go to HR." });
  });
}

/** For the employee profile: their supervisor role and team, and who approves their own leave. */
export async function supervisorInfo(ctx: OrgContext, employeeId: string) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const [e] = await tx.select().from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!e || !sees(a, e.id)) throw new NotFoundError();
    const team = await tx.select({ id: E.id, name: E.fullName, jobTitle: E.jobTitle }).from(E).where(and(eq(E.managerId, e.id), ne(E.status, "terminated"))).orderBy(asc(E.fullName));
    const isSupervisor = !!e.memberId && (await membersWith(tx, "leave.approve_team", [e.memberId])).length > 0;
    const [role] = e.memberId ? await tx.select({ id: schema.roles.id }).from(schema.memberRoles).innerJoin(schema.roles, eq(schema.roles.id, schema.memberRoles.roleId)).where(and(eq(schema.memberRoles.memberId, e.memberId), eq(schema.roles.key, "supervisor"))) : [];
    return { hasAccount: !!e.memberId, isSupervisor, hasSupervisorRole: !!role, team, approver: await leaveApproverTx(tx, e) };
  });
}
async function pendingForMe(tx: Tx, ctx: OrgContext, a: Access) {
  const rows = await tx.select({ id: schema.leaveRequests.id, employeeId: schema.leaveRequests.employeeId }).from(schema.leaveRequests).where(eq(schema.leaveRequests.status, "pending"));
  return rows.filter((r) => mayDecide(ctx, a, r.employeeId));
}

export async function decideLeave(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "hr");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const d = parse(z.object({ decision: z.enum(["approve", "reject"]), note: optionalText(1000) }), input);
  if (d.decision === "reject" && (!d.note || d.note.length < 3)) throw new ValidationError("Give a reason for rejecting.", { note: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const [l] = await tx.select().from(schema.leaveRequests).where(eq(schema.leaveRequests.id, parse(uuid, id))).for("update");
    if (!l) throw new NotFoundError("Leave request not found.");
    if (a.me?.id === l.employeeId) throw new ForbiddenError("You cannot approve or reject your own leave.");
    if (!mayDecide(ctx, a, l.employeeId)) throw new ForbiddenError("Only the employee's supervisor (with the Supervisor role) or HR can decide this.");
    if (l.status !== "pending") throw new ConflictError("This request has already been decided.");
    const status = d.decision === "approve" ? "approved" : "rejected";
    await tx.update(schema.leaveRequests).set({ status, decidedBy: ctx.user.id, decidedAt: new Date(), decisionNote: d.note }).where(eq(schema.leaveRequests.id, l.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `leave.${status}`, subjectType: "leave_request", subjectId: l.id, after: { note: d.note }, ...ctx.request });
    const [emp] = await tx.select({ memberId: E.memberId }).from(E).where(eq(E.id, l.employeeId));
    if (emp?.memberId) await notifyMembers(tx, ctx.org.id, [emp.memberId], { type: `leave.${status}`, title: `Your leave from ${l.startDate} was ${status} by ${ctx.user.name}`, body: d.note ?? undefined, link: `/o/${ctx.org.slug}/leave` });
  });
}

export async function cancelLeave(ctx: OrgContext, id: string, reason: string) {
  requireFeature(ctx, "hr");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const [l] = await tx.select().from(schema.leaveRequests).where(eq(schema.leaveRequests.id, parse(uuid, id))).for("update");
    if (!l) throw new NotFoundError("Leave request not found.");
    const mine = a.me?.id === l.employeeId;
    if (!mine && !can(ctx, "hr.manage")) throw new ForbiddenError("You cannot cancel this leave.");
    if (!["pending", "approved"].includes(l.status)) throw new ConflictError("Only pending or approved leave can be cancelled.");
    if (l.status === "approved" && mine && !can(ctx, "hr.manage") && l.startDate <= todayIn(ctx.org.timeZone)) throw new ConflictError("Leave that has started can only be cancelled by HR.");
    await tx.update(schema.leaveRequests).set({ status: "cancelled", decisionNote: l.decisionNote ?? (reason.trim().slice(0, 500) || null) }).where(eq(schema.leaveRequests.id, l.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "leave.cancelled", subjectType: "leave_request", subjectId: l.id, before: { status: l.status }, after: { reason: reason.trim().slice(0, 500) }, ...ctx.request });
  });
}

export type LeaveRow = { id: string; employeeId: string; employee: string; employeeNo: string; type: string; startDate: string; endDate: string; days: string; status: keyof typeof LEAVE_STATUS_LABEL; reason: string | null; decisionNote: string | null; decidedBy: string | null; createdAt: Date; canDecide: boolean; canCancel: boolean; waitingFor: string | null };
export async function listLeave(ctx: OrgContext, f: { scope: "mine" | "team" | "all"; status?: string; year?: number; employeeId?: string }) {
  requireFeature(ctx, "hr");
  const today = todayIn(ctx.org.timeZone);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const L = schema.leaveRequests;
    const c: SQL[] = [];
    if (f.employeeId) { if (!(sees(a, f.employeeId) || can(ctx, "leave.approve"))) throw new NotFoundError(); c.push(eq(L.employeeId, f.employeeId)); }
    else if (f.scope === "mine") c.push(eq(L.employeeId, a.me?.id ?? "00000000-0000-0000-0000-000000000000"));
    else if (f.scope === "team") { if (!can(ctx, "leave.approve") && !a.all) c.push(inArray(L.employeeId, a.reports.length ? a.reports : ["00000000-0000-0000-0000-000000000000"])); }
    else if (!a.all && !can(ctx, "leave.approve")) throw new ForbiddenError();
    if (f.status && f.status in LEAVE_STATUS_LABEL) c.push(eq(L.status, f.status as LeaveRow["status"]));
    if (f.year) c.push(sql`extract(year from ${L.startDate}) = ${f.year}`);
    const decider = sql<string | null>`(select name from users u where u.id = ${L.decidedBy})`;
    const rows = await tx.select({ l: L, employee: E.fullName, employeeNo: E.employeeNo, type: schema.leaveTypes.name, decider }).from(L).innerJoin(E, eq(E.id, L.employeeId)).innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, L.leaveTypeId))
      .where(c.length ? and(...c) : undefined).orderBy(desc(L.startDate)).limit(300);
    // Who each pending request is waiting for.
    const waiting = new Map<string, string>();
    for (const empId of new Set(rows.filter((r) => r.l.status === "pending").map((r) => r.l.employeeId))) {
      const [emp] = await tx.select({ managerId: E.managerId }).from(E).where(eq(E.id, empId));
      const ap = await leaveApproverTx(tx, { managerId: emp?.managerId ?? null });
      waiting.set(empId, ap.kind === "supervisor" ? `${ap.name} (supervisor)` : "HR");
    }
    return rows.map((r): LeaveRow => ({ waitingFor: r.l.status === "pending" ? waiting.get(r.l.employeeId) ?? "HR" : null, id: r.l.id, employeeId: r.l.employeeId, employee: r.employee, employeeNo: r.employeeNo, type: r.type, startDate: r.l.startDate, endDate: r.l.endDate, days: r.l.days, status: r.l.status, reason: r.l.reason, decisionNote: r.l.decisionNote, decidedBy: r.decider, createdAt: r.l.createdAt,
      canDecide: !ctx.support && r.l.status === "pending" && mayDecide(ctx, a, r.l.employeeId),
      canCancel: !ctx.support && ["pending", "approved"].includes(r.l.status) && (can(ctx, "hr.manage") || (a.me?.id === r.l.employeeId && (r.l.status === "pending" || r.l.startDate > today))) }));
  });
}

/** Who is off on each day of a month (approved leave), for the calendar. */
export async function leaveCalendar(ctx: OrgContext, month: string) {
  requireFeature(ctx, "hr");
  const mm = /^\d{4}-\d{2}$/.test(month) ? month : todayIn(ctx.org.timeZone).slice(0, 7);
  const start = `${mm}-01`;
  const endD = new Date(`${start}T00:00:00Z`); endD.setUTCMonth(endD.getUTCMonth() + 1); endD.setUTCDate(0);
  const end = endD.toISOString().slice(0, 10);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const scope = a.all || can(ctx, "leave.approve") ? undefined : inArray(schema.leaveRequests.employeeId, a.me ? [a.me.id, ...a.reports] : ["00000000-0000-0000-0000-000000000000"]);
    const rows = await tx.select({ id: schema.leaveRequests.id, employeeId: E.id, name: E.fullName, type: schema.leaveTypes.code, start: schema.leaveRequests.startDate, end: schema.leaveRequests.endDate, status: schema.leaveRequests.status }).from(schema.leaveRequests)
      .innerJoin(E, eq(E.id, schema.leaveRequests.employeeId)).innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, schema.leaveRequests.leaveTypeId))
      .where(and(inArray(schema.leaveRequests.status, ["approved", "pending"]), lte(schema.leaveRequests.startDate, end), gte(schema.leaveRequests.endDate, start), scope)).orderBy(asc(E.fullName));
    const holidays = await tx.select().from(schema.publicHolidays).where(and(gte(schema.publicHolidays.holidayDate, start), lte(schema.publicHolidays.holidayDate, end)));
    return { month: mm, start, end, rows, holidays };
  });
}

export async function leaveFormOptions(ctx: OrgContext) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const types = await tx.select().from(schema.leaveTypes).where(eq(schema.leaveTypes.active, true)).orderBy(asc(schema.leaveTypes.sortOrder));
    const employees = can(ctx, "hr.manage") ? await tx.select({ id: E.id, name: E.fullName, no: E.employeeNo }).from(E).where(ne(E.status, "terminated")).orderBy(asc(E.fullName)) : [];
    const balances = a.me ? await balancesTx(tx, a.me, Number(todayIn(ctx.org.timeZone).slice(0, 4)), todayIn(ctx.org.timeZone)) : [];
    return { me: a.me ? { id: a.me.id, name: a.me.fullName, gender: a.me.gender } : null, types, employees, balances, team: (a.reports.length > 0 && can(ctx, "leave.approve_team")) || can(ctx, "leave.approve"), all: a.all || can(ctx, "leave.approve") };
  });
}

// ---------------------------------------------------------------- overtime arrangement per employee
export const OVERTIME_POLICY_LABEL = { default: "Organisation's overtime rates", custom: "Own overtime rates", none: "No overtime (e.g. senior staff)" } as const;
const multiplier = z.union([z.literal(""), z.string().trim().regex(/^\d(\.\d{1,2})?$/, "A multiplier, e.g. 1.25")]).optional().transform((v) => v || null);
export async function setEmployeeOvertime(ctx: OrgContext, employeeId: string, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.salary");
  const d = parse(z.object({ policy: z.enum(["default", "custom", "none"]), rateNormal: multiplier, rateHoliday: multiplier,
    hourlyAmount: z.union([z.literal(""), moneyInput]).optional().transform((v) => v || null) }), input);
  for (const k of ["rateNormal", "rateHoliday"] as const) if (d[k] && (Number(d[k]) < 1 || Number(d[k]) > 5)) throw new ValidationError("Overtime multipliers are between 1 and 5.", { [k]: "1 to 5" });
  if (d.policy === "custom" && (!d.rateNormal || !d.rateHoliday)) throw new ValidationError("Enter both multipliers for own overtime rates.", { rateNormal: d.rateNormal ? "" : "Required", rateHoliday: d.rateHoliday ? "" : "Required" });
  if (d.hourlyAmount && m(d.hourlyAmount).lte(0)) throw new ValidationError("Enter an hourly amount above zero, or leave it empty.", { hourlyAmount: "Above zero" });
  const set = d.policy === "none" ? { overtimePolicy: d.policy, overtimeRateNormal: null, overtimeRateHoliday: null, overtimeHourlyAmount: null }
    : { overtimePolicy: d.policy, overtimeRateNormal: d.policy === "custom" ? d.rateNormal : null, overtimeRateHoliday: d.policy === "custom" ? d.rateHoliday : null, overtimeHourlyAmount: d.hourlyAmount };
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select().from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!e) throw new NotFoundError();
    await tx.update(E).set({ ...set, updatedAt: new Date() }).where(eq(E.id, e.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.overtime_changed", subjectType: "employee", subjectId: e.id,
      before: { policy: e.overtimePolicy, normal: e.overtimeRateNormal, holiday: e.overtimeRateHoliday, hourly: e.overtimeHourlyAmount }, after: set, ...ctx.request });
  });
}

// ---------------------------------------------------------------- leave balances for everyone
/** Remaining leave per employee and leave type for a year, for HR. */
export async function leaveBalanceReport(ctx: OrgContext, year: number) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    if (!a.all) throw new ForbiddenError("Only HR can see everyone's leave balances.");
    const today = todayIn(ctx.org.timeZone);
    const emps = (await tx.select().from(E).where(ne(E.status, "terminated")).orderBy(asc(E.fullName)));
    const types = (await tx.select().from(schema.leaveTypes).where(eq(schema.leaveTypes.active, true)).orderBy(asc(schema.leaveTypes.sortOrder)));
    const rows = [];
    for (const e of emps) rows.push({ id: e.id, name: e.fullName, no: e.employeeNo, balances: await balancesTx(tx, e, year, today) });
    return { year, types: types.map((t) => ({ id: t.id, code: t.code, name: t.name })), rows };
  });
}

/** Facts for an employment letter. The employee may get their own; HR gets anyone's (salary needs salary access). */
export async function employmentLetterFacts(ctx: OrgContext, id: string, withSalary: boolean) {
  requireFeature(ctx, "hr");
  const eid = parse(uuid, id);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await access(tx, ctx);
    const [row] = await tx.select().from(E).where(eq(E.id, eid));
    if (!row || !sees(a, row.id)) throw new NotFoundError("Employee not found.");
    const isMe = a.me?.id === row.id;
    if (!isMe && !can(ctx, "hr.manage")) throw new ForbiddenError("Only HR can issue letters for other employees.");
    if (withSalary && !salaryVisible(ctx, a, row.id)) throw new ForbiddenError("A letter with salary details needs salary access.");
    const [dept] = row.departmentId ? await tx.select({ name: schema.departments.name }).from(schema.departments).where(eq(schema.departments.id, row.departmentId)) : [];
    const allowances = withSalary ? await tx.select({ name: schema.employeeAllowances.name, amount: schema.employeeAllowances.amount }).from(schema.employeeAllowances)
      .where(and(eq(schema.employeeAllowances.employeeId, row.id), eq(schema.employeeAllowances.active, true))).orderBy(asc(schema.employeeAllowances.createdAt)) : [];
    const bank = withSalary && row.bankDetailsEnc ? JSON.parse(unseal(row.bankDetailsEnc)) as { bankName: string; accountName: string; accountNumber: string } : null;
    return { e: row, department: dept?.name ?? null, allowances, bank, isMe };
  });
}

/** The signed-in employee's current monthly salary: basic plus active allowances. */
export async function mySalary(ctx: OrgContext) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const me = await myEmployeeRow(tx, ctx);
    if (!me || me.basicSalary == null) return null;
    const allowances = await tx.select({ name: schema.employeeAllowances.name, amount: schema.employeeAllowances.amount }).from(schema.employeeAllowances)
      .where(and(eq(schema.employeeAllowances.employeeId, me.id), eq(schema.employeeAllowances.active, true))).orderBy(asc(schema.employeeAllowances.createdAt));
    const total = [me.basicSalary, ...allowances.map((a) => a.amount)].reduce((t, v) => m(t).plus(m(v)), m("0")).toFixed(2);
    return { basic: me.basicSalary, allowances, total };
  });
}
