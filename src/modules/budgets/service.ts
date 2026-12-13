// Budgets: financial years, activity codes, projects, budget lines, revisions, transfers, ledger.
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { LedgerType } from "@/db/schema";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { cmp, m, moneyInput } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit, diff } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requirePermission, requireWrite } from "@/modules/access/guards";
import { fromTotals, type Balance } from "./engine";

const optUuid = z.union([z.literal(""), uuid]).optional().transform((v) => v || null);
const isoDate = z.iso.date("Use a valid date");

/** Post ledger entries (append-only). Used by budgets, approvals, invoices and payments. */
export async function postLedger(tx: Tx, ctx: Pick<OrgContext, "org" | "user">, lineId: string, entries: { entryType: LedgerType; amount: string; sourceType: string; sourceId?: string | null; memo?: string | null }[]) {
  const rows = entries.filter((e) => !m(e.amount).eq(0) || e.entryType === "allocation");
  if (!rows.length) return;
  await tx.insert(schema.budgetLedger).values(rows.map((e) => ({ orgId: ctx.org.id, budgetLineId: lineId, entryType: e.entryType, amount: e.amount, sourceType: e.sourceType, sourceId: e.sourceId ?? null, memo: e.memo ?? null, createdBy: ctx.user.id })));
}

/** Requested (submitted but not yet approved) amounts per budget line, shown but not deducted. */
async function requestedByLine(tx: Tx): Promise<Map<string, string>> {
  const exists = await tx.execute(sql`select to_regclass('public.purchase_requests') is not null as e`);
  if (!(exists.rows[0] as { e: boolean }).e) return new Map();
  const r = await tx.execute(sql`select budget_line_id, coalesce(sum(estimated_total), 0)::text as t from purchase_requests
    where budget_line_id is not null and status in ('submitted', 'under_review', 'awaiting_approval') group by budget_line_id`);
  return new Map((r.rows as { budget_line_id: string; t: string }[]).map((x) => [x.budget_line_id, x.t]));
}

export async function lineBalance(tx: Tx, lineId: string): Promise<Balance> {
  const [b] = await tx.select().from(schema.budgetLineBalances).where(eq(schema.budgetLineBalances.budgetLineId, lineId));
  if (!b) throw new NotFoundError("Budget line not found.");
  const req = await requestedByLine(tx);
  return fromTotals(b, req.get(lineId) ?? "0");
}

// ---------------------------------------------------------------- financial years
const fySchema = z.object({ label: text(1, 40, "Label"), startDate: isoDate, endDate: isoDate })
  .refine((v) => v.endDate > v.startDate, { message: "The end date must be after the start date", path: ["endDate"] });

export async function listYears(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.financialYears).orderBy(desc(schema.financialYears.startDate)));
}
export async function createYear(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "budgets"); requireWrite(ctx, "budgets.manage");
  const d = parse(fySchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    try {
      const [y] = await tx.insert(schema.financialYears).values({ orgId: ctx.org.id, ...d }).returning();
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "budget.year_created", subjectType: "financial_year", subjectId: y!.id, after: d, ...ctx.request });
      return y!.id;
    } catch (e) {
      const msg = `${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ""}`;
      if (/exclu|conflicting key|overlap/i.test(msg)) throw new ConflictError("This financial year overlaps another one.");
      throw e;
    }
  });
}
export async function setYearStatus(ctx: OrgContext, id: string, status: "planning" | "open" | "closed") {
  requireWrite(ctx, "budgets.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [y] = await tx.select().from(schema.financialYears).where(eq(schema.financialYears.id, parse(uuid, id)));
    if (!y) throw new NotFoundError();
    if (y.status === "closed" && status !== "closed" && !ctx.permissions.has("budgets.approve")) throw new ForbiddenError("Reopening a closed year needs budget approval rights.");
    await tx.update(schema.financialYears).set({ status, updatedAt: new Date() }).where(eq(schema.financialYears.id, y.id));
    if (status === "closed") await tx.update(schema.budgetLines).set({ status: "closed", updatedAt: new Date() }).where(eq(schema.budgetLines.financialYearId, y.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `budget.year_${status}`, subjectType: "financial_year", subjectId: y.id, before: { status: y.status }, after: { status }, ...ctx.request });
  });
}

// ---------------------------------------------------------------- activity codes, projects, categories
const codeSchema = z.object({
  code: text(1, 40, "Code"), name: text(1, 160, "Name"), description: optionalText(1000),
  parentId: optUuid, departmentId: optUuid,
  active: z.preprocess((v) => v === undefined ? true : v === "on" || v === "true" || v === true, z.boolean()),
});
export async function listActivityCodes(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.activityCodes).orderBy(asc(schema.activityCodes.code)));
}
export async function saveActivityCode(ctx: OrgContext, id: string | null, input: unknown) {
  requireFeature(ctx, "activity_codes"); requireWrite(ctx, "activity_codes.manage");
  const d = parse(codeSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    if (id) {
      const [cur] = await tx.select().from(schema.activityCodes).where(eq(schema.activityCodes.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError();
      if (d.parentId === cur.id) throw new ValidationError("A code cannot be its own parent.");
      const df = diff(cur as unknown as Record<string, unknown>, d);
      if (!df.changed) return cur.id;
      await tx.update(schema.activityCodes).set({ ...d, updatedAt: new Date() }).where(eq(schema.activityCodes.id, cur.id));
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "activity_code.updated", subjectType: "activity_code", subjectId: cur.id, before: df.before, after: df.after, ...ctx.request });
      return cur.id;
    }
    const [r] = await tx.insert(schema.activityCodes).values({ ...d, orgId: ctx.org.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "activity_code.created", subjectType: "activity_code", subjectId: r!.id, after: d, ...ctx.request });
    return r!.id;
  });
}

const projectSchema = z.object({
  code: text(1, 40, "Code"), name: text(1, 160, "Name"), description: optionalText(1000), departmentId: optUuid,
  startDate: z.union([z.literal(""), isoDate]).optional().transform((v) => v || null),
  endDate: z.union([z.literal(""), isoDate]).optional().transform((v) => v || null),
  status: z.enum(["active", "on_hold", "completed", "cancelled"]).default("active"),
});
export async function listProjects(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.projects).orderBy(asc(schema.projects.code)));
}
export async function saveProject(ctx: OrgContext, id: string | null, input: unknown) {
  requireFeature(ctx, "projects"); requireWrite(ctx, "projects.manage");
  const d = parse(projectSchema, input);
  if (d.startDate && d.endDate && d.endDate < d.startDate) throw new ValidationError("The end date must be after the start date.", { endDate: "Must be after the start date" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    if (id) {
      const [cur] = await tx.select().from(schema.projects).where(eq(schema.projects.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError();
      const df = diff(cur as unknown as Record<string, unknown>, d);
      if (!df.changed) return cur.id;
      await tx.update(schema.projects).set({ ...d, updatedAt: new Date() }).where(eq(schema.projects.id, cur.id));
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "project.updated", subjectType: "project", subjectId: cur.id, before: df.before, after: df.after, ...ctx.request });
      return cur.id;
    }
    const [r] = await tx.insert(schema.projects).values({ ...d, orgId: ctx.org.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "project.created", subjectType: "project", subjectId: r!.id, after: d, ...ctx.request });
    return r!.id;
  });
}

// ---------------------------------------------------------------- budget lines
const lineSchema = z.object({
  financialYearId: uuid, activityCodeId: uuid, departmentId: optUuid, projectId: optUuid, ownerMemberId: optUuid,
  originalAmount: moneyInput("Allocation", { allowZero: true }),
  controlMode: z.enum(["warn", "block"]).optional(),
  notes: optionalText(1000),
});

export type LineRow = Awaited<ReturnType<typeof listLines>>[number];
export async function listLines(ctx: OrgContext, financialYearId: string | null, filter: { lineIds?: string[] } = {}) {
  requirePermission(ctx, "budgets.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const conds = [];
    if (financialYearId) conds.push(eq(schema.budgetLines.financialYearId, financialYearId));
    if (filter.lineIds) conds.push(inArray(schema.budgetLines.id, filter.lineIds.length ? filter.lineIds : ["00000000-0000-0000-0000-000000000000"]));
    const rows = await tx.select({ l: schema.budgetLines, code: schema.activityCodes.code, codeName: schema.activityCodes.name, dept: schema.departments.name, project: schema.projects.code, ownerName: schema.users.name, fy: schema.financialYears.label, b: schema.budgetLineBalances })
      .from(schema.budgetLines)
      .innerJoin(schema.activityCodes, eq(schema.activityCodes.id, schema.budgetLines.activityCodeId))
      .innerJoin(schema.financialYears, eq(schema.financialYears.id, schema.budgetLines.financialYearId))
      .innerJoin(schema.budgetLineBalances, eq(schema.budgetLineBalances.budgetLineId, schema.budgetLines.id))
      .leftJoin(schema.departments, eq(schema.departments.id, schema.budgetLines.departmentId))
      .leftJoin(schema.projects, eq(schema.projects.id, schema.budgetLines.projectId))
      .leftJoin(schema.organisationMembers, eq(schema.organisationMembers.id, schema.budgetLines.ownerMemberId))
      .leftJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(asc(schema.activityCodes.code));
    const req = await requestedByLine(tx);
    return rows.map((r) => ({ ...r.l, code: r.code, codeName: r.codeName, departmentName: r.dept, projectCode: r.project, ownerName: r.ownerName, financialYear: r.fy, balance: fromTotals(r.b, req.get(r.l.id) ?? "0") }));
  });
}

export async function createLine(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "budgets"); requireWrite(ctx, "budgets.manage");
  const d = parse(lineSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [fy] = await tx.select().from(schema.financialYears).where(eq(schema.financialYears.id, d.financialYearId));
    if (!fy) throw new NotFoundError("Financial year not found.");
    if (fy.status === "closed") throw new ConflictError("This financial year is closed.");
    const [settings] = await tx.select().from(schema.organisationSettings);
    try {
      const [l] = await tx.insert(schema.budgetLines).values({
        orgId: ctx.org.id, financialYearId: d.financialYearId, activityCodeId: d.activityCodeId, departmentId: d.departmentId, projectId: d.projectId,
        ownerMemberId: d.ownerMemberId, currency: ctx.org.baseCurrency, originalAmount: d.originalAmount, controlMode: d.controlMode ?? settings!.budgetControlDefault, notes: d.notes, createdBy: ctx.user.id,
      }).returning();
      await postLedger(tx, ctx, l!.id, [{ entryType: "allocation", amount: d.originalAmount, sourceType: "budget_line", sourceId: l!.id, memo: "Original allocation" }]);
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "budget.line_created", subjectType: "budget_line", subjectId: l!.id, after: { ...d, currency: ctx.org.baseCurrency }, ...ctx.request });
      return l!.id;
    } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (code === "23505") throw new ConflictError("A budget line for this activity code (and department/project) already exists in this year.");
      throw e;
    }
  });
}

const lineUpdateSchema = z.object({ ownerMemberId: optUuid, controlMode: z.enum(["warn", "block"]), notes: optionalText(1000) });
export async function updateLine(ctx: OrgContext, id: string, input: unknown) {
  requireWrite(ctx, "budgets.manage");
  const d = parse(lineUpdateSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [cur] = await tx.select().from(schema.budgetLines).where(eq(schema.budgetLines.id, parse(uuid, id)));
    if (!cur) throw new NotFoundError();
    const df = diff(cur as unknown as Record<string, unknown>, d);
    if (!df.changed) return;
    await tx.update(schema.budgetLines).set({ ...d, updatedAt: new Date() }).where(eq(schema.budgetLines.id, cur.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "budget.line_updated", subjectType: "budget_line", subjectId: cur.id, before: df.before, after: df.after, ...ctx.request });
  });
}

export async function setLineStatus(ctx: OrgContext, id: string, status: "open" | "frozen" | "closed", reason: string) {
  requireWrite(ctx, "budgets.approve");
  if (reason.trim().length < 5) throw new ValidationError("Give a reason (at least 5 characters).");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [cur] = await tx.select().from(schema.budgetLines).where(eq(schema.budgetLines.id, parse(uuid, id)));
    if (!cur) throw new NotFoundError();
    if (cur.status === status) return;
    await tx.update(schema.budgetLines).set({ status, updatedAt: new Date() }).where(eq(schema.budgetLines.id, cur.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `budget.line_${status === "open" ? "reopened" : status}`, subjectType: "budget_line", subjectId: cur.id, before: { status: cur.status }, after: { status }, comment: reason, ...ctx.request });
  });
}

export async function lineDetail(ctx: OrgContext, id: string) {
  requirePermission(ctx, "budgets.view");
  const [line] = await listLines(ctx, null, { lineIds: [parse(uuid, id)] });
  if (!line) throw new NotFoundError("Budget line not found.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const ledger = await tx.select({ e: schema.budgetLedger, by: schema.users.name }).from(schema.budgetLedger).leftJoin(schema.users, eq(schema.users.id, schema.budgetLedger.createdBy))
      .where(eq(schema.budgetLedger.budgetLineId, line.id)).orderBy(desc(schema.budgetLedger.seq));
    const adjustments = await tx.select({ a: schema.budgetAdjustments, by: schema.users.name }).from(schema.budgetAdjustments).leftJoin(schema.users, eq(schema.users.id, schema.budgetAdjustments.requestedBy))
      .where(eq(schema.budgetAdjustments.budgetLineId, line.id)).orderBy(desc(schema.budgetAdjustments.createdAt));
    const transfers = await tx.select({ t: schema.budgetTransfers, by: schema.users.name }).from(schema.budgetTransfers).leftJoin(schema.users, eq(schema.users.id, schema.budgetTransfers.requestedBy))
      .where(sql`${schema.budgetTransfers.fromLineId} = ${line.id} or ${schema.budgetTransfers.toLineId} = ${line.id}`).orderBy(desc(schema.budgetTransfers.createdAt));
    return { line, ledger, adjustments, transfers };
  });
}

// ---------------------------------------------------------------- revisions and transfers (requested, then approved by someone else)
const adjSchema = z.object({ kind: z.enum(["revision", "supplementary"]), amount: moneyInput("Amount", { allowNegative: true }), reason: text(5, 500, "Reason") })
  .refine((v) => v.kind !== "supplementary" || cmp(v.amount, "0") > 0, { message: "A supplementary allocation must be positive", path: ["amount"] });

export async function requestAdjustment(ctx: OrgContext, lineId: string, input: unknown) {
  requireWrite(ctx, "budgets.manage");
  const d = parse(adjSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [l] = await tx.select().from(schema.budgetLines).where(eq(schema.budgetLines.id, parse(uuid, lineId)));
    if (!l) throw new NotFoundError();
    if (l.status === "closed") throw new ConflictError("This budget line is closed.");
    const [a] = await tx.insert(schema.budgetAdjustments).values({ orgId: ctx.org.id, budgetLineId: l.id, kind: d.kind, amount: d.amount, reason: d.reason, requestedBy: ctx.user.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "budget.adjustment_requested", subjectType: "budget_adjustment", subjectId: a!.id, after: { lineId: l.id, ...d }, ...ctx.request });
    return a!.id;
  });
}

const transferSchema = z.object({ fromLineId: uuid, toLineId: uuid, amount: moneyInput("Amount"), reason: text(5, 500, "Reason") })
  .refine((v) => v.fromLineId !== v.toLineId, { message: "Choose two different budget lines", path: ["toLineId"] });

export async function requestTransfer(ctx: OrgContext, input: unknown) {
  requireWrite(ctx, "budgets.manage");
  const d = parse(transferSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const lines = await tx.select().from(schema.budgetLines).where(inArray(schema.budgetLines.id, [d.fromLineId, d.toLineId]));
    if (lines.length !== 2) throw new NotFoundError("Budget line not found.");
    if (lines[0]!.currency !== lines[1]!.currency) throw new ValidationError("Both budget lines must use the same currency.");
    if (lines.some((l) => l.status !== "open")) throw new ConflictError("Both budget lines must be open.");
    const avail = (await lineBalance(tx, d.fromLineId)).available;
    if (cmp(d.amount, avail) > 0) throw new ValidationError(`Only ${avail} is available on the source line.`, { amount: "More than the available budget" });
    const [t] = await tx.insert(schema.budgetTransfers).values({ orgId: ctx.org.id, ...d, requestedBy: ctx.user.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "budget.transfer_requested", subjectType: "budget_transfer", subjectId: t!.id, after: d, ...ctx.request });
    return t!.id;
  });
}

export async function decideAdjustment(ctx: OrgContext, id: string, approve: boolean, comment = "") {
  requireWrite(ctx, "budgets.approve");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [a] = await tx.select().from(schema.budgetAdjustments).where(eq(schema.budgetAdjustments.id, parse(uuid, id))).for("update");
    if (!a || a.status !== "pending") throw new NotFoundError("No pending change found.");
    if (a.requestedBy === ctx.user.id && ctx.approvalsRequired) throw new ForbiddenError("Someone else must approve a budget change you requested.");
    if (approve && a.kind === "revision" && cmp(a.amount, "0") < 0) {
      const b = await lineBalance(tx, a.budgetLineId);
      if (cmp(m(a.amount).abs().toFixed(2), b.available) > 0) throw new ConflictError(`The reduction is larger than the available budget (${b.available}).`);
    }
    await tx.update(schema.budgetAdjustments).set({ status: approve ? "approved" : "rejected", decidedBy: ctx.user.id, decidedAt: new Date(), decisionComment: comment || null }).where(eq(schema.budgetAdjustments.id, a.id));
    if (approve) await postLedger(tx, ctx, a.budgetLineId, [{ entryType: a.kind, amount: a.amount, sourceType: "budget_adjustment", sourceId: a.id, memo: a.reason }]);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: approve ? "budget.adjustment_approved" : "budget.adjustment_rejected", subjectType: "budget_adjustment", subjectId: a.id, after: { kind: a.kind, amount: a.amount }, comment: comment || null, ...ctx.request });
  });
}

export async function decideTransfer(ctx: OrgContext, id: string, approve: boolean, comment = "") {
  requireWrite(ctx, "budgets.approve");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [t] = await tx.select().from(schema.budgetTransfers).where(eq(schema.budgetTransfers.id, parse(uuid, id))).for("update");
    if (!t || t.status !== "pending") throw new NotFoundError("No pending transfer found.");
    if (t.requestedBy === ctx.user.id && ctx.approvalsRequired) throw new ForbiddenError("Someone else must approve a transfer you requested.");
    if (approve) {
      const avail = (await lineBalance(tx, t.fromLineId)).available;
      if (cmp(t.amount, avail) > 0) throw new ConflictError(`The source line now has only ${avail} available.`);
      await postLedger(tx, ctx, t.fromLineId, [{ entryType: "transfer_out", amount: m(t.amount).times(-1).toFixed(2), sourceType: "budget_transfer", sourceId: t.id, memo: t.reason }]);
      await postLedger(tx, ctx, t.toLineId, [{ entryType: "transfer_in", amount: t.amount, sourceType: "budget_transfer", sourceId: t.id, memo: t.reason }]);
    }
    await tx.update(schema.budgetTransfers).set({ status: approve ? "approved" : "rejected", decidedBy: ctx.user.id, decidedAt: new Date(), decisionComment: comment || null }).where(eq(schema.budgetTransfers.id, t.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: approve ? "budget.transfer_approved" : "budget.transfer_rejected", subjectType: "budget_transfer", subjectId: t.id, after: { from: t.fromLineId, to: t.toLineId, amount: t.amount }, comment: comment || null, ...ctx.request });
  });
}

export async function pendingChanges(ctx: OrgContext) {
  requirePermission(ctx, "budgets.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const adjustments = await tx.select({ a: schema.budgetAdjustments, code: schema.activityCodes.code, by: schema.users.name }).from(schema.budgetAdjustments)
      .innerJoin(schema.budgetLines, eq(schema.budgetLines.id, schema.budgetAdjustments.budgetLineId)).innerJoin(schema.activityCodes, eq(schema.activityCodes.id, schema.budgetLines.activityCodeId))
      .leftJoin(schema.users, eq(schema.users.id, schema.budgetAdjustments.requestedBy)).where(eq(schema.budgetAdjustments.status, "pending")).orderBy(asc(schema.budgetAdjustments.createdAt));
    const transfers = await tx.execute(sql`select t.*, fa.code as from_code, ta.code as to_code, u.name as by from budget_transfers t
      join budget_lines fl on fl.id = t.from_line_id join activity_codes fa on fa.id = fl.activity_code_id
      join budget_lines tl on tl.id = t.to_line_id join activity_codes ta on ta.id = tl.activity_code_id
      left join users u on u.id = t.requested_by where t.status = 'pending' order by t.created_at`);
    return { adjustments, transfers: transfers.rows as { id: string; amount: string; reason: string; from_code: string; to_code: string; by: string; requested_by: string; created_at: Date }[] };
  });
}
