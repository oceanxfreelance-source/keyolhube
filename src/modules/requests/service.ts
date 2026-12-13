// Purchase requests and the approval engine.
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import type { RequestStatus, StepAssignee } from "@/db/schema";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, m, moneyInput, quantityInput } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { checkAvailability } from "@/modules/budgets/engine";
import { lineBalance, postLedger } from "@/modules/budgets/service";
import { notifyMembers } from "@/modules/notifications/notify";
import { canTransition, EDITABLE, pickWorkflow, resolveApprovers, stepOutcome, STATUS_LABEL } from "./workflow";

const optUuid = z.union([z.literal(""), uuid]).optional().transform((v) => v || null);
const itemSchema = z.object({ description: text(1, 500, "Item description"), quantity: quantityInput(), unit: z.string().trim().max(30).optional().transform((v) => v || "each"), unitPrice: moneyInput("Unit price", { allowZero: true }) });
export const requestSchema = z.object({
  title: text(3, 200, "Title"),
  description: optionalText(4000),
  departmentId: optUuid,
  activityCodeId: optUuid,
  projectId: optUuid,
  category: optionalText(80),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  requiredDate: z.union([z.literal(""), z.iso.date()]).optional().transform((v) => v || null),
  justification: optionalText(4000),
  notes: optionalText(4000),
  items: z.array(itemSchema).min(1, "Add at least one item").max(100),
});

async function event(tx: Tx, ctx: OrgContext, requestId: string, from: RequestStatus | null, to: RequestStatus, action: string, comment?: string | null) {
  await tx.insert(schema.requestEvents).values({ orgId: ctx.org.id, requestId, fromStatus: from, toStatus: to, action, actorUserId: ctx.user.id, comment: comment ?? null });
}

function formatNumber(fmt: string, year: number, seq: number) {
  return fmt.replace("{YYYY}", String(year)).replace("{YY}", String(year).slice(-2)).replace(/\{SEQ(?::(\d))?\}/, (_m, d) => String(seq).padStart(Number(d ?? 4), "0"));
}

/** Find the budget line for an activity code in the open financial year (department-specific first). */
async function resolveBudgetLine(tx: Tx, activityCodeId: string | null, departmentId: string | null, projectId: string | null) {
  if (!activityCodeId) return null;
  const r = await tx.execute(sql`select l.id from budget_lines l join financial_years y on y.id = l.financial_year_id
    where y.status = 'open' and current_date between y.start_date and y.end_date and l.activity_code_id = ${activityCodeId}
      and (l.department_id is null or l.department_id = ${departmentId}) and (l.project_id is null or l.project_id = ${projectId})
    order by (l.project_id is not null) desc, (l.department_id is not null) desc limit 1`);
  return (r.rows[0] as { id: string } | undefined)?.id ?? null;
}

// ---------------------------------------------------------------- visibility
function visibleWhere(ctx: OrgContext): SQL | undefined {
  if (ctx.permissions.has("requests.view_all") || ctx.support) return undefined;
  const parts: SQL[] = [];
  if (ctx.memberId) {
    parts.push(eq(schema.purchaseRequests.requesterMemberId, ctx.memberId));
    parts.push(sql`exists (select 1 from approval_tasks t where t.request_id = ${schema.purchaseRequests.id} and t.member_id = ${ctx.memberId})`);
  }
  if (ctx.permissions.has("requests.view_department") && ctx.departmentId) parts.push(eq(schema.purchaseRequests.departmentId, ctx.departmentId));
  return parts.length ? or(...parts) : sql`false`;
}

export type RequestFilter = { status?: string; scope?: "mine" | "all"; q?: string };
export async function listRequests(ctx: OrgContext, f: RequestFilter = {}) {
  requireFeature(ctx, "purchase_requests");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const conds: SQL[] = [];
    const v = visibleWhere(ctx); if (v) conds.push(v);
    if (f.scope === "mine" && ctx.memberId) conds.push(eq(schema.purchaseRequests.requesterMemberId, ctx.memberId));
    if (f.status) conds.push(eq(schema.purchaseRequests.status, f.status as RequestStatus));
    if (f.q) conds.push(sql`(${schema.purchaseRequests.title} ilike ${`%${f.q}%`} or ${schema.purchaseRequests.number} ilike ${`%${f.q}%`})`);
    return tx.select({ r: schema.purchaseRequests, requester: schema.users.name, dept: schema.departments.name, code: schema.activityCodes.code })
      .from(schema.purchaseRequests)
      .innerJoin(schema.users, eq(schema.users.id, schema.purchaseRequests.requestedBy))
      .leftJoin(schema.departments, eq(schema.departments.id, schema.purchaseRequests.departmentId))
      .leftJoin(schema.activityCodes, eq(schema.activityCodes.id, schema.purchaseRequests.activityCodeId))
      .where(conds.length ? and(...conds) : undefined).orderBy(desc(schema.purchaseRequests.createdAt)).limit(300);
  });
}

export async function getRequest(ctx: OrgContext, id: string) {
  requireFeature(ctx, "purchase_requests");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const conds: SQL[] = [eq(schema.purchaseRequests.id, parse(uuid, id))];
    const v = visibleWhere(ctx); if (v) conds.push(v);
    const [r] = await tx.select().from(schema.purchaseRequests).where(and(...conds));
    if (!r) throw new NotFoundError("Purchase request not found.");
    const items = await tx.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, r.id)).orderBy(asc(schema.purchaseRequestItems.lineNo));
    const events = await tx.select({ e: schema.requestEvents, actor: schema.users.name }).from(schema.requestEvents).leftJoin(schema.users, eq(schema.users.id, schema.requestEvents.actorUserId))
      .where(eq(schema.requestEvents.requestId, r.id)).orderBy(asc(schema.requestEvents.id));
    const tasks = await tx.select({ t: schema.approvalTasks, name: schema.users.name }).from(schema.approvalTasks)
      .innerJoin(schema.organisationMembers, eq(schema.organisationMembers.id, schema.approvalTasks.memberId)).innerJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId))
      .where(eq(schema.approvalTasks.requestId, r.id)).orderBy(asc(schema.approvalTasks.round), asc(schema.approvalTasks.stepNo), asc(schema.approvalTasks.createdAt));
    const [requester] = await tx.select({ name: schema.users.name, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, r.requestedBy));
    const [dept] = r.departmentId ? await tx.select().from(schema.departments).where(eq(schema.departments.id, r.departmentId)) : [];
    const [code] = r.activityCodeId ? await tx.select().from(schema.activityCodes).where(eq(schema.activityCodes.id, r.activityCodeId)) : [];
    const [project] = r.projectId ? await tx.select().from(schema.projects).where(eq(schema.projects.id, r.projectId)) : [];
    const [workflow] = r.workflowId ? await tx.select().from(schema.approvalWorkflows).where(eq(schema.approvalWorkflows.id, r.workflowId)) : [];
    const lineId = r.budgetLineId ?? (EDITABLE.includes(r.status) ? await resolveBudgetLine(tx, r.activityCodeId, r.departmentId, r.projectId) : null);
    const budget = lineId && ctx.features.has("budgets") ? await budgetPanel(tx, lineId) : null;
    return { r, items, events, tasks, requester: requester!, dept: dept ?? null, code: code ?? null, project: project ?? null, workflow: workflow ?? null, budget };
  });
}

async function budgetPanel(tx: Tx, lineId: string) {
  const [l] = await tx.select({ l: schema.budgetLines, code: schema.activityCodes.code, fy: schema.financialYears.label }).from(schema.budgetLines)
    .innerJoin(schema.activityCodes, eq(schema.activityCodes.id, schema.budgetLines.activityCodeId)).innerJoin(schema.financialYears, eq(schema.financialYears.id, schema.budgetLines.financialYearId))
    .where(eq(schema.budgetLines.id, lineId));
  if (!l) return null;
  return { lineId, code: l.code, financialYear: l.fy, controlMode: l.l.controlMode, status: l.l.status, currency: l.l.currency, balance: await lineBalance(tx, lineId) };
}

// ---------------------------------------------------------------- create and edit
async function writeItems(tx: Tx, ctx: OrgContext, requestId: string, items: z.infer<typeof itemSchema>[]) {
  await tx.delete(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, requestId));
  await tx.insert(schema.purchaseRequestItems).values(items.map((it, i) => ({ orgId: ctx.org.id, requestId, lineNo: i + 1, description: it.description, quantity: it.quantity, unit: it.unit, unitPrice: it.unitPrice })));
  return add(...items.map((it) => m(it.quantity).times(m(it.unitPrice)).round(2).toFixed(2)));
}

export async function createRequest(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "purchase_requests");
  requireWrite(ctx, "requests.create");
  if (!ctx.memberId) throw new ForbiddenError();
  const d = parse(requestSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [settings] = await tx.select().from(schema.organisationSettings);
    const year = new Date().getFullYear();
    const seq = Number(((await tx.execute(sql`select next_doc_number('purchase_request', ${year}) as n`)).rows[0] as { n: number }).n);
    const number = formatNumber(settings!.requestNumberFormat, year, seq);
    const { items, ...fields } = d;
    const [r] = await tx.insert(schema.purchaseRequests).values({ ...fields, departmentId: d.departmentId ?? ctx.departmentId, orgId: ctx.org.id, number, requesterMemberId: ctx.memberId!, requestedBy: ctx.user.id, currency: ctx.org.baseCurrency, estimatedTotal: "0", committedAmount: "0" }).returning();
    const total = await writeItems(tx, ctx, r!.id, items);
    await tx.update(schema.purchaseRequests).set({ estimatedTotal: total }).where(eq(schema.purchaseRequests.id, r!.id));
    await event(tx, ctx, r!.id, null, "draft", "created");
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "request.created", subjectType: "purchase_request", subjectId: r!.id, after: { number, title: d.title, total, items: items.length }, ...ctx.request });
    return r!.id;
  });
}

export async function updateRequest(ctx: OrgContext, id: string, input: unknown) {
  requireWrite(ctx, "requests.create");
  const d = parse(requestSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, id))).for("update");
    if (!r) throw new NotFoundError();
    if (r.requesterMemberId !== ctx.memberId) throw new ForbiddenError("Only the requester can edit this request.");
    if (!EDITABLE.includes(r.status)) throw new ConflictError("This request can no longer be edited.");
    const { items, ...fields } = d;
    const total = await writeItems(tx, ctx, r.id, items);
    await tx.update(schema.purchaseRequests).set({ ...fields, estimatedTotal: total, updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "request.updated", subjectType: "purchase_request", subjectId: r.id, before: { title: r.title, total: r.estimatedTotal }, after: { title: d.title, total }, ...ctx.request });
  });
}

// ---------------------------------------------------------------- approval engine
async function membersForAssignee(tx: Tx, a: StepAssignee, r: { departmentId: string | null; budgetLineId: string | null }): Promise<string[]> {
  if (a.type === "members") {
    if (!a.memberIds.length) return [];
    return (await tx.select({ id: schema.organisationMembers.id }).from(schema.organisationMembers).where(and(inArray(schema.organisationMembers.id, a.memberIds), eq(schema.organisationMembers.status, "active")))).map((x) => x.id);
  }
  if (a.type === "role") {
    return (await tx.select({ id: schema.organisationMembers.id }).from(schema.memberRoles).innerJoin(schema.organisationMembers, eq(schema.organisationMembers.id, schema.memberRoles.memberId))
      .where(and(eq(schema.memberRoles.roleId, a.roleId), eq(schema.organisationMembers.status, "active")))).map((x) => x.id);
  }
  if (a.type === "department_head") {
    if (!r.departmentId) return [];
    const [d] = await tx.select().from(schema.departments).where(eq(schema.departments.id, r.departmentId));
    return d?.headMemberId ? [d.headMemberId] : [];
  }
  if (!r.budgetLineId) return [];
  const [l] = await tx.select().from(schema.budgetLines).where(eq(schema.budgetLines.id, r.budgetLineId));
  return l?.ownerMemberId ? [l.ownerMemberId] : [];
}

async function ownersFallback(tx: Tx) {
  return (await tx.select({ id: schema.organisationMembers.id }).from(schema.memberRoles).innerJoin(schema.roles, eq(schema.roles.id, schema.memberRoles.roleId))
    .innerJoin(schema.organisationMembers, eq(schema.organisationMembers.id, schema.memberRoles.memberId))
    .where(and(eq(schema.roles.key, "owner"), eq(schema.organisationMembers.status, "active")))).map((x) => x.id);
}

/** Create the tasks for one step. Returns false if nobody could be assigned. */
async function openStep(tx: Tx, ctx: OrgContext, r: typeof schema.purchaseRequests.$inferSelect, round: number, step: { stepNo: number; name: string; mode: "any" | "all"; assignee: StepAssignee } | null) {
  const [settings] = await tx.select().from(schema.organisationSettings);
  const today = new Date().toISOString().slice(0, 10);
  const delegations = (await tx.select().from(schema.approvalDelegations).where(and(isNull(schema.approvalDelegations.revokedAt), lte(schema.approvalDelegations.startsOn, today), gte(schema.approvalDelegations.endsOn, today))))
    .map((d) => ({ from: d.fromMemberId, to: d.toMemberId }));
  const opts = { requesterMemberId: r.requesterMemberId, allowSelfApproval: settings!.allowSelfApproval, delegations };
  let s = step ?? { stepNo: 1, name: "Approval", mode: "any" as const, assignee: { type: "department_head" } as StepAssignee };
  let approvers = resolveApprovers(await membersForAssignee(tx, s.assignee, r), opts);
  if (!approvers.length) {
    // Nobody eligible (no head set, or only the requester): route to the organisation's owners.
    approvers = resolveApprovers(await ownersFallback(tx), opts);
    if (step) s = { ...s, name: `${s.name} (backup: owners)` }; else s = { ...s, name: "Approval (owners)" };
  }
  if (!approvers.length) return false;
  await tx.insert(schema.approvalTasks).values(approvers.map((a) => ({ orgId: ctx.org.id, requestId: r.id, round, stepNo: s.stepNo, stepName: s.name, mode: s.mode, memberId: a.memberId, viaDelegationFrom: a.viaDelegationFrom })));
  await notifyMembers(tx, ctx.org.id, approvers.map((a) => a.memberId), { type: "approval_required", title: `Approval needed: ${r.number}`, body: `${r.title} · ${r.currency} ${r.estimatedTotal}`, link: `/o/${ctx.org.slug}/requests/${r.id}` });
  return true;
}

export async function submitRequest(ctx: OrgContext, id: string) {
  requireWrite(ctx, "requests.create");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, id))).for("update");
    if (!r) throw new NotFoundError();
    if (r.requesterMemberId !== ctx.memberId) throw new ForbiddenError("Only the requester can submit this request.");
    if (!EDITABLE.includes(r.status)) throw new ConflictError("This request has already been submitted.");
    const items = await tx.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, r.id));
    if (!items.length) throw new ValidationError("Add at least one item before submitting.");
    if (m(r.estimatedTotal).eq(0)) throw new ValidationError("The estimated total cannot be zero.");
    // Budget check
    let budgetException = false;
    let lineId: string | null = null;
    if (ctx.features.has("budgets")) {
      if (!r.activityCodeId) throw new ValidationError("Choose an activity code so the budget can be checked.", { activityCodeId: "Required" });
      lineId = await resolveBudgetLine(tx, r.activityCodeId, r.departmentId, r.projectId);
      if (!lineId) budgetException = true; // no budget line for this activity in the open year
      else {
        const [line] = await tx.select().from(schema.budgetLines).where(eq(schema.budgetLines.id, lineId));
        const check = checkAvailability(await lineBalance(tx, lineId), r.estimatedTotal, line!.controlMode, line!.status);
        if (!check.ok) throw new ConflictError(`${check.message} Short by ${r.currency} ${check.shortfall}.`);
        budgetException = check.level === "warn";
      }
    }
    const facts = { amount: r.estimatedTotal, departmentId: r.departmentId, activityCodeId: r.activityCodeId, projectId: r.projectId, category: r.category, priority: r.priority, budgetException };
    const round = Number(((await tx.execute(sql`select coalesce(max(round), 0) + 1 as n from approval_tasks where request_id = ${r.id}`)).rows[0] as { n: number }).n);
    const updated = { ...r, budgetLineId: lineId, budgetException };
    if (!ctx.features.has("approvals") || !ctx.approvalsRequired) {
      await tx.update(schema.purchaseRequests).set({ status: "approved", budgetLineId: lineId, budgetException, submittedAt: new Date(), updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
      await event(tx, ctx, r.id, r.status, "approved", "submitted", !ctx.approvalsRequired
        ? "Approvals are switched off in Settings (owner decision); approved on submission."
        : "Approvals are not enabled for this organisation; approved on submission.");
      if (!ctx.approvalsRequired) await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "request.approved_without_approval", subjectType: "purchase_request", subjectId: r.id, after: { total: r.estimatedTotal, budgetException }, comment: "Approvals switched off by the owner", ...ctx.request });
      await finalApprove(tx, ctx, updated);
      return;
    }
    const workflows = await tx.select().from(schema.approvalWorkflows).where(eq(schema.approvalWorkflows.active, true));
    const wf = pickWorkflow(workflows, facts);
    const steps = wf ? await tx.select().from(schema.approvalSteps).where(eq(schema.approvalSteps.workflowId, wf.id)).orderBy(asc(schema.approvalSteps.stepNo)) : [];
    const first = steps[0] ? { stepNo: steps[0].stepNo, name: steps[0].name, mode: steps[0].mode, assignee: steps[0].assignee } : null;
    if (!(await openStep(tx, ctx, updated, round, first))) throw new ConflictError("No one can approve this request (you cannot approve your own). Ask an administrator to set up approvers.");
    await tx.update(schema.purchaseRequests).set({ status: "awaiting_approval", budgetLineId: lineId, budgetException, workflowId: wf?.id ?? null, submittedAt: new Date(), updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
    await event(tx, ctx, r.id, r.status, "awaiting_approval", r.status === "changes_requested" ? "resubmitted" : "submitted", budgetException ? "Budget exception: exceeds the available budget or has no budget line." : null);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "request.submitted", subjectType: "purchase_request", subjectId: r.id, after: { total: r.estimatedTotal, workflow: wf?.name ?? "default (department head)", budgetException }, ...ctx.request });
  });
}

async function finalApprove(tx: Tx, ctx: OrgContext, r: typeof schema.purchaseRequests.$inferSelect) {
  await tx.update(schema.purchaseRequests).set({ status: "approved", approvedAt: new Date(), committedAmount: r.budgetLineId ? r.estimatedTotal : "0", updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
  if (r.budgetLineId) await postLedger(tx, ctx, r.budgetLineId, [{ entryType: "commitment", amount: r.estimatedTotal, sourceType: "purchase_request", sourceId: r.id, memo: `${r.number} approved` }]);
  await notifyMembers(tx, ctx.org.id, [r.requesterMemberId], { type: "request_approved", title: `Approved: ${r.number}`, body: r.title, link: `/o/${ctx.org.slug}/requests/${r.id}` });
}

const decisionSchema = z.object({ decision: z.enum(["approve", "reject", "changes"]), comment: z.string().trim().max(2000).optional().default("") })
  .refine((v) => v.decision === "approve" || v.comment.length >= 3, { message: "Please explain the reason", path: ["comment"] });

export async function decide(ctx: OrgContext, requestId: string, input: unknown) {
  requireWrite(ctx, "approvals.act");
  const d = parse(decisionSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, requestId))).for("update");
    if (!r) throw new NotFoundError();
    if (r.status !== "awaiting_approval") throw new ConflictError("This request is not awaiting approval.");
    const [task] = await tx.select().from(schema.approvalTasks).where(and(eq(schema.approvalTasks.requestId, r.id), eq(schema.approvalTasks.memberId, ctx.memberId ?? "00000000-0000-0000-0000-000000000000"), eq(schema.approvalTasks.status, "pending")));
    if (!task) throw new ForbiddenError("You do not have a pending approval for this request.");
    const [settings] = await tx.select().from(schema.organisationSettings);
    if (r.requesterMemberId === ctx.memberId && !settings!.allowSelfApproval) throw new ForbiddenError("You cannot approve your own request.");
    const newStatus = d.decision === "approve" ? "approved" : d.decision === "reject" ? "rejected" : "changes_requested";
    await tx.update(schema.approvalTasks).set({ status: newStatus, comment: d.comment || null, decidedAt: new Date() }).where(eq(schema.approvalTasks.id, task.id));
    const supersedeOthers = (stepOnly: boolean) => tx.update(schema.approvalTasks).set({ status: "superseded" })
      .where(and(eq(schema.approvalTasks.requestId, r.id), eq(schema.approvalTasks.status, "pending"), ...(stepOnly ? [eq(schema.approvalTasks.stepNo, task.stepNo), eq(schema.approvalTasks.round, task.round)] : [])));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `approval.${d.decision === "approve" ? "approved" : d.decision === "reject" ? "rejected" : "changes_requested"}`, subjectType: "purchase_request", subjectId: r.id,
      before: { status: r.status }, after: { step: task.stepName, decision: d.decision }, comment: d.comment || null, ...ctx.request });
    if (d.decision !== "approve") {
      await supersedeOthers(false);
      const to: RequestStatus = d.decision === "reject" ? "rejected" : "changes_requested";
      if (!canTransition(r.status, to)) throw new ConflictError("Not allowed.");
      await tx.update(schema.purchaseRequests).set({ status: to, updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
      await event(tx, ctx, r.id, r.status, to, d.decision === "reject" ? "rejected" : "changes_requested", d.comment);
      await notifyMembers(tx, ctx.org.id, [r.requesterMemberId], { type: d.decision === "reject" ? "request_rejected" : "changes_requested", title: `${d.decision === "reject" ? "Rejected" : "Changes requested"}: ${r.number}`, body: d.comment, link: `/o/${ctx.org.slug}/requests/${r.id}` });
      return;
    }
    await event(tx, ctx, r.id, r.status, r.status, `approved_step_${task.stepNo}`, d.comment ? `${task.stepName}: ${d.comment}` : task.stepName);
    if (task.mode === "any") await supersedeOthers(true);
    const stepTasks = await tx.select().from(schema.approvalTasks).where(and(eq(schema.approvalTasks.requestId, r.id), eq(schema.approvalTasks.round, task.round), eq(schema.approvalTasks.stepNo, task.stepNo)));
    if (stepOutcome(task.mode, stepTasks.map((t) => t.status)) !== "approved") return; // waiting for other approvers in this step
    const nextStep = r.workflowId ? (await tx.select().from(schema.approvalSteps).where(and(eq(schema.approvalSteps.workflowId, r.workflowId), sql`${schema.approvalSteps.stepNo} > ${task.stepNo}`)).orderBy(asc(schema.approvalSteps.stepNo)).limit(1))[0] : undefined;
    if (nextStep) {
      if (!(await openStep(tx, ctx, r, task.round, { stepNo: nextStep.stepNo, name: nextStep.name, mode: nextStep.mode, assignee: nextStep.assignee }))) throw new ConflictError("No one can approve the next step. Ask an administrator to fix the approval workflow.");
      return;
    }
    await event(tx, ctx, r.id, r.status, "approved", "approved");
    await finalApprove(tx, ctx, r);
  });
}

export async function cancelRequest(ctx: OrgContext, id: string, reason: string) {
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  if (reason.trim().length < 3) throw new ValidationError("Give a reason for cancelling.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, id))).for("update");
    if (!r) throw new NotFoundError();
    const own = r.requesterMemberId === ctx.memberId;
    const early = ["draft", "submitted", "awaiting_approval", "changes_requested"].includes(r.status);
    if (!(own && early) && !ctx.permissions.has("procurement.process") && !ctx.permissions.has("settings.manage")) throw new ForbiddenError();
    if (!canTransition(r.status, "cancelled")) throw new ConflictError("This request cannot be cancelled now.");
    await tx.update(schema.approvalTasks).set({ status: "superseded" }).where(and(eq(schema.approvalTasks.requestId, r.id), eq(schema.approvalTasks.status, "pending")));
    if (r.budgetLineId && !m(r.committedAmount).eq(0)) await postLedger(tx, ctx, r.budgetLineId, [{ entryType: "commitment_release", amount: m(r.committedAmount).times(-1).toFixed(2), sourceType: "purchase_request", sourceId: r.id, memo: `${r.number} cancelled` }]);
    await tx.update(schema.purchaseRequests).set({ status: "cancelled", committedAmount: "0", updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
    await event(tx, ctx, r.id, r.status, "cancelled", "cancelled", reason);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "request.cancelled", subjectType: "purchase_request", subjectId: r.id, before: { status: r.status, committed: r.committedAmount }, comment: reason, ...ctx.request });
  });
}

/** Procurement takes over an approved request, and later marks it complete. */
export async function moveRequest(ctx: OrgContext, id: string, to: "in_procurement" | "completed", comment = "") {
  requireWrite(ctx, "procurement.process");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, id))).for("update");
    if (!r) throw new NotFoundError();
    if (!canTransition(r.status, to)) throw new ConflictError(`A request that is ${STATUS_LABEL[r.status].toLowerCase()} cannot move to ${STATUS_LABEL[to].toLowerCase()}.`);
    await tx.update(schema.purchaseRequests).set({ status: to, updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
    await event(tx, ctx, r.id, r.status, to, to, comment || null);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `request.${to}`, subjectType: "purchase_request", subjectId: r.id, before: { status: r.status }, after: { status: to }, ...ctx.request });
    if (to === "in_procurement") await notifyMembers(tx, ctx.org.id, [r.requesterMemberId], { type: "request_in_procurement", title: `In procurement: ${r.number}`, body: r.title, link: `/o/${ctx.org.slug}/requests/${r.id}` });
  });
}

// ---------------------------------------------------------------- approvals inbox
export async function myApprovals(ctx: OrgContext) {
  requireFeature(ctx, "approvals");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    if (!ctx.memberId) return { pending: [], history: [] };
    const base = () => tx.select({ t: schema.approvalTasks, r: schema.purchaseRequests, requester: schema.users.name }).from(schema.approvalTasks)
      .innerJoin(schema.purchaseRequests, eq(schema.purchaseRequests.id, schema.approvalTasks.requestId)).innerJoin(schema.users, eq(schema.users.id, schema.purchaseRequests.requestedBy));
    const pending = await base().where(and(eq(schema.approvalTasks.memberId, ctx.memberId), eq(schema.approvalTasks.status, "pending"))).orderBy(asc(schema.approvalTasks.createdAt));
    const history = await base().where(and(eq(schema.approvalTasks.memberId, ctx.memberId), ne(schema.approvalTasks.status, "pending"), ne(schema.approvalTasks.status, "superseded"))).orderBy(desc(schema.approvalTasks.decidedAt)).limit(50);
    const panels = new Map<string, Awaited<ReturnType<typeof budgetPanel>>>();
    for (const p of pending) if (p.r.budgetLineId && !panels.has(p.r.budgetLineId)) panels.set(p.r.budgetLineId, await budgetPanel(tx, p.r.budgetLineId));
    return { pending: pending.map((p) => ({ ...p, budget: p.r.budgetLineId ? panels.get(p.r.budgetLineId) ?? null : null })), history };
  });
}

// ---------------------------------------------------------------- workflows (admin)
const stepSchema = z.object({
  name: text(2, 80, "Step name"), mode: z.enum(["any", "all"]),
  type: z.enum(["members", "role", "department_head", "budget_owner"]), memberIds: z.array(uuid).default([]), roleId: optUuid,
});
export const workflowSchema = z.object({
  name: text(2, 120, "Name"), description: optionalText(500), priority: z.coerce.number().int().min(1).max(9999).default(100),
  active: z.preprocess((v) => v === undefined ? true : v === "on" || v === "true" || v === true, z.boolean()),
  minAmount: z.union([z.literal(""), moneyInput("Minimum", { allowZero: true })]).optional().transform((v) => v || null),
  maxAmount: z.union([z.literal(""), moneyInput("Maximum")]).optional().transform((v) => v || null),
  departmentIds: z.array(uuid).default([]), activityCodeIds: z.array(uuid).default([]), categories: z.array(z.string().trim().min(1)).default([]),
  priorities: z.array(z.enum(["low", "normal", "high", "urgent"])).default([]), budgetExceptionOnly: z.preprocess((v) => v === "on" || v === true, z.boolean()).default(false),
  steps: z.array(stepSchema).min(1, "Add at least one step").max(8),
}).refine((v) => !v.minAmount || !v.maxAmount || m(v.maxAmount).gt(m(v.minAmount)), { message: "The maximum must be more than the minimum", path: ["maxAmount"] });

export async function listWorkflows(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const wfs = await tx.select().from(schema.approvalWorkflows).orderBy(asc(schema.approvalWorkflows.priority), asc(schema.approvalWorkflows.createdAt));
    const steps = await tx.select().from(schema.approvalSteps).orderBy(asc(schema.approvalSteps.stepNo));
    return wfs.map((w) => ({ ...w, steps: steps.filter((s) => s.workflowId === w.id) }));
  });
}

export async function saveWorkflow(ctx: OrgContext, id: string | null, input: unknown) {
  requireFeature(ctx, "approvals"); requireWrite(ctx, "approval_workflows.manage");
  const d = parse(workflowSchema, input);
  for (const s of d.steps) {
    if (s.type === "members" && !s.memberIds.length) throw new ValidationError(`Step "${s.name}": choose at least one person.`);
    if (s.type === "role" && !s.roleId) throw new ValidationError(`Step "${s.name}": choose a role.`);
  }
  const conditions = { minAmount: d.minAmount, maxAmount: d.maxAmount, departmentIds: d.departmentIds, activityCodeIds: d.activityCodeIds, categories: d.categories, priorities: d.priorities, budgetExceptionOnly: d.budgetExceptionOnly };
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    let wfId = id;
    if (id) {
      const [cur] = await tx.select().from(schema.approvalWorkflows).where(eq(schema.approvalWorkflows.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError();
      await tx.update(schema.approvalWorkflows).set({ name: d.name, description: d.description, priority: d.priority, active: d.active, conditions, updatedAt: new Date() }).where(eq(schema.approvalWorkflows.id, cur.id));
      await tx.delete(schema.approvalSteps).where(eq(schema.approvalSteps.workflowId, cur.id));
    } else {
      const [w] = await tx.insert(schema.approvalWorkflows).values({ orgId: ctx.org.id, name: d.name, description: d.description, priority: d.priority, active: d.active, conditions }).returning();
      wfId = w!.id;
    }
    await tx.insert(schema.approvalSteps).values(d.steps.map((s, i) => ({
      orgId: ctx.org.id, workflowId: wfId!, stepNo: i + 1, name: s.name, mode: s.mode,
      assignee: (s.type === "members" ? { type: "members", memberIds: s.memberIds } : s.type === "role" ? { type: "role", roleId: s.roleId! } : { type: s.type }) as StepAssignee,
    })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: id ? "workflow.updated" : "workflow.created", subjectType: "approval_workflow", subjectId: wfId, after: { name: d.name, conditions, steps: d.steps.map((s) => ({ name: s.name, mode: s.mode, type: s.type })) }, ...ctx.request });
    return wfId!;
  });
}

export async function deleteWorkflow(ctx: OrgContext, id: string) {
  requireWrite(ctx, "approval_workflows.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [w] = await tx.select().from(schema.approvalWorkflows).where(eq(schema.approvalWorkflows.id, parse(uuid, id)));
    if (!w) throw new NotFoundError();
    const used = await tx.select({ id: schema.purchaseRequests.id }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.workflowId, w.id)).limit(1);
    if (used.length) {
      await tx.update(schema.approvalWorkflows).set({ active: false, updatedAt: new Date() }).where(eq(schema.approvalWorkflows.id, w.id));
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "workflow.deactivated", subjectType: "approval_workflow", subjectId: w.id, comment: "Used by existing requests, so it was deactivated instead of deleted.", ...ctx.request });
      return "deactivated";
    }
    await tx.delete(schema.approvalWorkflows).where(eq(schema.approvalWorkflows.id, w.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "workflow.deleted", subjectType: "approval_workflow", subjectId: w.id, before: { name: w.name }, ...ctx.request });
    return "deleted";
  });
}

const delegationSchema = z.object({ fromMemberId: optUuid, toMemberId: uuid, startsOn: z.iso.date(), endsOn: z.iso.date(), reason: optionalText(300) })
  .refine((v) => v.endsOn >= v.startsOn, { message: "The end date must be on or after the start date", path: ["endsOn"] });
export async function createDelegation(ctx: OrgContext, input: unknown) {
  requireWrite(ctx, "approvals.act");
  const d = parse(delegationSchema, input);
  const from = d.fromMemberId ?? ctx.memberId;
  if (!from) throw new ForbiddenError();
  if (from !== ctx.memberId && !ctx.permissions.has("approval_workflows.manage")) throw new ForbiddenError("You can only delegate your own approvals.");
  if (from === d.toMemberId) throw new ValidationError("Choose someone else.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.insert(schema.approvalDelegations).values({ orgId: ctx.org.id, fromMemberId: from, toMemberId: d.toMemberId, startsOn: d.startsOn, endsOn: d.endsOn, reason: d.reason, createdBy: ctx.user.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "approval.delegation_created", subjectType: "approval_delegation", subjectId: x!.id, after: { from, to: d.toMemberId, startsOn: d.startsOn, endsOn: d.endsOn }, ...ctx.request });
  });
}
export async function revokeDelegation(ctx: OrgContext, id: string) {
  requireWrite(ctx, "approvals.act");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(schema.approvalDelegations).where(eq(schema.approvalDelegations.id, parse(uuid, id)));
    if (!x) throw new NotFoundError();
    if (x.fromMemberId !== ctx.memberId && !ctx.permissions.has("approval_workflows.manage")) throw new ForbiddenError();
    await tx.update(schema.approvalDelegations).set({ revokedAt: new Date() }).where(eq(schema.approvalDelegations.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "approval.delegation_revoked", subjectType: "approval_delegation", subjectId: x.id, ...ctx.request });
  });
}
export async function listDelegations(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const rows = await tx.execute(sql`select d.*, fu.name as from_name, tu.name as to_name from approval_delegations d
      join organisation_members fm on fm.id = d.from_member_id join users fu on fu.id = fm.user_id
      join organisation_members tm on tm.id = d.to_member_id join users tu on tu.id = tm.user_id
      where d.revoked_at is null and d.ends_on >= current_date order by d.starts_on`);
    return rows.rows as { id: string; from_member_id: string; to_member_id: string; starts_on: string; ends_on: string; reason: string | null; from_name: string; to_name: string }[];
  });
}

/** Which workflow would a request use? (preview in the workflow builder) */
export async function previewRoute(ctx: OrgContext, facts: { amount: string; departmentId: string | null; activityCodeId: string | null; category: string | null; priority: string; budgetException: boolean }) {
  const wfs = await listWorkflows(ctx);
  return pickWorkflow(wfs, { ...facts, projectId: null });
}

/** Names of active members, for pickers (approver steps, delegations). */
export async function memberDirectory(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => tx.select({ id: schema.organisationMembers.id, name: schema.users.name, email: schema.users.email }).from(schema.organisationMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId)).where(eq(schema.organisationMembers.status, "active")).orderBy(asc(schema.users.name)));
}
