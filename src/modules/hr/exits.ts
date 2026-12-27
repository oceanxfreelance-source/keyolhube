// Paperless leaving. An employee resigns in the app (or HR starts a termination, contract end or
// retirement). HR accepts and agrees the last working day; the employee is then serving notice and a
// clearance checklist runs: handover (the supervisor), property and HR items (HR), money owed
// (payroll). The employee fills in the exit interview on their phone. When every item is done HR
// completes the exit, which records the leaving on the employee, and the experience certificate can
// be downloaded by the employee and HR.
import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import type { ExitInterview, ExitKind } from "@/db/schema";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { optionalText, parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature } from "@/modules/access/guards";
import { notifyMembers } from "@/modules/notifications/notify";
import { GREY, letterheadDoc, letterheadTx, signatures } from "@/modules/documents/letterhead";
import { hrAccess, membersWith, todayIn, type Access } from "./service";
import { longDate, paragraph } from "./letters";

const X = schema.exits, T = schema.exitTasks, E = schema.employees;
export const EXIT_KIND_LABEL: Record<ExitKind, string> = { resignation: "Resignation", termination: "Termination", contract_end: "End of contract", retirement: "Retirement" };
export const EXIT_STATUS_LABEL = { requested: "Waiting for HR", in_progress: "Serving notice", completed: "Left", withdrawn: "Withdrawn", declined: "Declined" } as const;
export const exitTone = (s: string) => (s === "completed" ? "terminated" : s === "in_progress" ? "active" : s === "requested" ? "pending" : "cancelled");
export const EXIT_REASONS = ["Better pay or benefits", "Career growth", "Studies", "Moving island or abroad", "Family or personal", "Health", "Workload or hours", "Management or team", "Other"] as const;
const DEFAULT_TASKS: { area: "handover" | "property" | "money" | "hr"; title: string; owner: "manager" | "hr" | "payroll" }[] = [
  { area: "handover", title: "Work, files and passwords handed over", owner: "manager" },
  { area: "property", title: "Staff ID and access card returned", owner: "hr" },
  { area: "property", title: "Keys returned", owner: "hr" },
  { area: "money", title: "Salary advances, loans and other money owed settled", owner: "payroll" },
  { area: "hr", title: "Exit interview", owner: "hr" },
  { area: "hr", title: "System and email access removed", owner: "hr" },
  { area: "hr", title: "Final settlement prepared", owner: "hr" },
];
const isHr = (ctx: OrgContext) => can(ctx, "hr.manage") && !ctx.support;
const isPayroll = (ctx: OrgContext) => !ctx.support && (can(ctx, "payroll.prepare") || can(ctx, "payroll.approve") || can(ctx, "hr.manage"));

async function emp(tx: Tx, id: string) { const [e] = await tx.select().from(E).where(eq(E.id, id)); if (!e) throw new NotFoundError("Employee not found."); return e; }
async function managerMember(tx: Tx, e: typeof E.$inferSelect) {
  if (!e.managerId) return null;
  const [m] = await tx.select({ memberId: E.memberId }).from(E).where(eq(E.id, e.managerId));
  return m?.memberId ?? null;
}
async function tell(tx: Tx, ctx: OrgContext, to: (string | null | undefined)[], n: { type: string; title: string; body?: string; link: string }) {
  await notifyMembers(tx, ctx.org.id, [...new Set(to.filter((x): x is string => !!x && x !== ctx.memberId))], n);
}
async function startChecklist(tx: Tx, ctx: OrgContext, exitId: string) {
  await tx.insert(T).values(DEFAULT_TASKS.map((t, i) => ({ orgId: ctx.org.id, exitId, ...t, sort: i * 10 })));
}
async function load(tx: Tx, id: string) {
  const [x] = await tx.select().from(X).where(eq(X.id, parse(uuid, id))).for("update");
  if (!x) throw new NotFoundError("Not found.");
  return x;
}
const canSee = (ctx: OrgContext, a: Access, employeeId: string) => isHr(ctx) || a.me?.id === employeeId || a.reports.includes(employeeId) || (!!ctx.support && can(ctx, "hr.view"));

// ---------------------------------------------------------------- starting
const day = z.iso.date("Enter the date");
export async function resign(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "hr");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const d = parse(z.object({ proposedLastDay: day, reason: z.string().trim().min(3, "Write your resignation").max(2000) }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    if (!a.me) throw new ValidationError("Your user account is not linked to an employee record yet. Ask HR to link it.");
    const e = a.me;
    if (e.status === "terminated") throw new ValidationError("You have already left.");
    if (d.proposedLastDay < todayIn(ctx.org.timeZone)) throw new ValidationError("Your last day cannot be in the past.", { proposedLastDay: "In the past" });
    const [open] = await tx.select({ id: X.id }).from(X).where(and(eq(X.employeeId, e.id), inArray(X.status, ["requested", "in_progress"])));
    if (open) throw new ConflictError("Your leaving is already in progress.");
    const [r] = await tx.insert(X).values({ orgId: ctx.org.id, employeeId: e.id, kind: "resignation", proposedLastDay: d.proposedLastDay, reason: d.reason, submittedBy: ctx.user.id }).returning({ id: X.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "exit.resigned", subjectType: "employee", subjectId: e.id, after: { lastDay: d.proposedLastDay }, ...ctx.request });
    await tell(tx, ctx, [...await membersWith(tx, "hr.manage"), await managerMember(tx, e as typeof E.$inferSelect)], { type: "exit.resigned", title: `${e.fullName} has resigned`, body: `Proposed last day ${longDate(d.proposedLastDay)}`, link: `/o/${ctx.org.slug}/leaving/${r!.id}` });
    return r!.id;
  });
}

export async function startExit(ctx: OrgContext, employeeId: string, input: unknown) {
  requireFeature(ctx, "hr");
  if (!isHr(ctx)) throw new ForbiddenError("Only HR can start someone's leaving.");
  const d = parse(z.object({ kind: z.enum(["resignation", "termination", "contract_end", "retirement"]), lastWorkingDay: day, reason: z.string().trim().min(3, "Give the reason").max(2000) }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const e = await emp(tx, parse(uuid, employeeId));
    if (e.status === "terminated") throw new ValidationError("This employee has already left.");
    if (d.lastWorkingDay < e.joinDate) throw new ValidationError("The last day is before they joined.", { lastWorkingDay: "Before joining" });
    const [open] = await tx.select({ id: X.id }).from(X).where(and(eq(X.employeeId, e.id), inArray(X.status, ["requested", "in_progress"])));
    if (open) throw new ConflictError("Their leaving is already in progress.");
    const now = new Date();
    const [r] = await tx.insert(X).values({ orgId: ctx.org.id, employeeId: e.id, kind: d.kind, status: "in_progress", proposedLastDay: d.lastWorkingDay, lastWorkingDay: d.lastWorkingDay, reason: d.reason, submittedBy: ctx.user.id, decidedBy: ctx.user.id, decidedAt: now }).returning({ id: X.id });
    await startChecklist(tx, ctx, r!.id);
    await tx.update(E).set({ status: "on_notice", updatedAt: now }).where(eq(E.id, e.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "exit.started", subjectType: "employee", subjectId: e.id, after: { kind: d.kind, lastDay: d.lastWorkingDay }, ...ctx.request });
    await tell(tx, ctx, [e.memberId, await managerMember(tx, e)], { type: "exit.started", title: `${EXIT_KIND_LABEL[d.kind]}: last working day ${longDate(d.lastWorkingDay)}`, body: e.fullName, link: `/o/${ctx.org.slug}/leaving/${r!.id}` });
    return r!.id;
  });
}

export async function decideResignation(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "hr");
  if (!isHr(ctx)) throw new ForbiddenError("Only HR can accept a resignation.");
  const d = parse(z.object({ decision: z.enum(["accept", "decline"]), lastWorkingDay: day.optional().or(z.literal("")).transform((v) => v || null), note: optionalText(500) }), input);
  if (d.decision === "decline" && !d.note) throw new ValidationError("Say why.", { note: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const x = await load(tx, id);
    if (x.status !== "requested") throw new ConflictError("This has already been decided.");
    const a = await hrAccess(tx, ctx);
    if (a.me?.id === x.employeeId) throw new ForbiddenError("You cannot accept your own resignation.");
    const e = await emp(tx, x.employeeId);
    const lwd = d.lastWorkingDay ?? x.proposedLastDay, now = new Date();
    if (d.decision === "accept") {
      if (lwd < e.joinDate) throw new ValidationError("The last day is before they joined.", { lastWorkingDay: "Before joining" });
      await tx.update(X).set({ status: "in_progress", lastWorkingDay: lwd, decidedBy: ctx.user.id, decidedAt: now, decisionNote: d.note }).where(eq(X.id, x.id));
      await startChecklist(tx, ctx, x.id);
      await tx.update(E).set({ status: "on_notice", updatedAt: now }).where(eq(E.id, e.id));
    } else await tx.update(X).set({ status: "declined", decidedBy: ctx.user.id, decidedAt: now, decisionNote: d.note }).where(eq(X.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `exit.${d.decision === "accept" ? "accepted" : "declined"}`, subjectType: "employee", subjectId: e.id, after: { lastDay: d.decision === "accept" ? lwd : null, note: d.note }, ...ctx.request });
    await tell(tx, ctx, [e.memberId, await managerMember(tx, e)], { type: "exit.decided", link: `/o/${ctx.org.slug}/leaving/${x.id}`,
      title: d.decision === "accept" ? `Resignation accepted. Last working day ${longDate(lwd)}` : "Resignation not accepted", body: d.note ?? (d.decision === "accept" ? "Please fill in the exit interview in the app." : undefined) });
  });
}

export async function withdrawResignation(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const x = await load(tx, id);
    if (x.submittedBy !== ctx.user.id || x.status !== "requested") throw new ConflictError("Only a resignation still waiting for HR can be withdrawn.");
    await tx.update(X).set({ status: "withdrawn" }).where(eq(X.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "exit.withdrawn", subjectType: "employee", subjectId: x.employeeId, ...ctx.request });
    await tell(tx, ctx, await membersWith(tx, "hr.manage"), { type: "exit.withdrawn", title: "A resignation was withdrawn", link: `/o/${ctx.org.slug}/leaving/${x.id}` });
  });
}

// ---------------------------------------------------------------- checklist
function mayTick(ctx: OrgContext, a: Access, owner: "manager" | "hr" | "payroll", employeeId: string) {
  if (ctx.support || a.me?.id === employeeId) return false;
  if (isHr(ctx)) return true;
  if (owner === "manager") return a.reports.includes(employeeId);
  if (owner === "payroll") return isPayroll(ctx);
  return false;
}
export async function setTask(ctx: OrgContext, taskId: string, input: unknown) {
  requireFeature(ctx, "hr");
  const d = parse(z.object({ done: z.union([z.literal("1"), z.literal("0")]).transform((v) => v === "1"), note: optionalText(500) }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [t] = await tx.select().from(T).where(eq(T.id, parse(uuid, taskId))).for("update");
    if (!t) throw new NotFoundError("Item not found.");
    const [x] = await tx.select().from(X).where(eq(X.id, t.exitId));
    if (x!.status !== "in_progress") throw new ConflictError("This leaving is not in progress.");
    const a = await hrAccess(tx, ctx);
    if (!mayTick(ctx, a, t.owner, x!.employeeId)) throw new ForbiddenError(t.owner === "manager" ? "Only their supervisor or HR can confirm this." : t.owner === "payroll" ? "Only payroll or HR can confirm this." : "Only HR can confirm this.");
    await tx.update(T).set(d.done ? { doneBy: ctx.user.id, doneAt: new Date(), note: d.note ?? t.note } : { doneBy: null, doneAt: null }).where(eq(T.id, t.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: d.done ? "exit.task_done" : "exit.task_undone", subjectType: "employee", subjectId: x!.employeeId, after: { item: t.title, note: d.note }, ...ctx.request });
  });
}
export async function addTask(ctx: OrgContext, exitId: string, input: unknown) {
  requireFeature(ctx, "hr");
  if (!isHr(ctx)) throw new ForbiddenError("Only HR can add items.");
  const d = parse(z.object({ title: z.string().trim().min(2, "What should be returned?").max(120), area: z.enum(["property", "handover", "money", "hr"]).default("property") }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const x = await load(tx, exitId);
    if (x.status !== "in_progress") throw new ConflictError("This leaving is not in progress.");
    const owner = d.area === "handover" ? "manager" : d.area === "money" ? "payroll" : "hr";
    await tx.insert(T).values({ orgId: ctx.org.id, exitId: x.id, area: d.area, title: d.title, owner, sort: 25 });
  });
}
export async function removeTask(ctx: OrgContext, taskId: string) {
  requireFeature(ctx, "hr");
  if (!isHr(ctx)) throw new ForbiddenError("Only HR can remove items.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [t] = await tx.delete(T).where(and(eq(T.id, parse(uuid, taskId)), isNull(T.doneAt))).returning();
    if (!t) throw new ConflictError("Only an item that is not done can be removed.");
  });
}

// ---------------------------------------------------------------- exit interview
const choice = z.enum(["yes", "maybe", "no"], { error: "Choose one" });
export async function saveInterview(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "hr");
  const d = parse(z.object({ reason: z.enum(EXIT_REASONS, { error: "Choose the main reason" }), liked: optionalText(1000), improve: optionalText(1000), recommend: choice, returnLater: choice }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const x = await load(tx, id);
    const a = await hrAccess(tx, ctx);
    if (a.me?.id !== x.employeeId) throw new ForbiddenError("Only the person leaving fills in their exit interview.");
    if (x.status !== "in_progress") throw new ConflictError("The exit interview opens once your leaving is accepted.");
    const answers: ExitInterview = { reason: d.reason, liked: d.liked, improve: d.improve, recommend: d.recommend, returnLater: d.returnLater };
    await tx.update(X).set({ interview: answers, interviewAt: new Date() }).where(eq(X.id, x.id));
    await tx.update(T).set({ doneBy: ctx.user.id, doneAt: new Date() }).where(and(eq(T.exitId, x.id), eq(T.title, "Exit interview"), isNull(T.doneAt)));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "exit.interview_done", subjectType: "employee", subjectId: x.employeeId, ...ctx.request });
    await tell(tx, ctx, await membersWith(tx, "hr.manage"), { type: "exit.interview", title: `${a.me.fullName} filled in their exit interview`, link: `/o/${ctx.org.slug}/leaving/${x.id}` });
  });
}

// ---------------------------------------------------------------- completing
export async function completeExit(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr");
  if (!isHr(ctx)) throw new ForbiddenError("Only HR can complete a leaving.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const x = await load(tx, id);
    if (x.status !== "in_progress") throw new ConflictError("This leaving is not in progress.");
    const open = await tx.select({ title: T.title }).from(T).where(and(eq(T.exitId, x.id), isNull(T.doneAt)));
    if (open.length) throw new ValidationError(`Still to do: ${open.map((o) => o.title).join(", ")}.`);
    if (x.lastWorkingDay! > todayIn(ctx.org.timeZone)) throw new ValidationError(`Their last working day is ${longDate(x.lastWorkingDay!)}. Complete the leaving on or after that day.`);
    const e = await emp(tx, x.employeeId), now = new Date();
    // The short reason: the exit interview's main reason for resignations, or HR's reason otherwise.
    const why = x.kind === "resignation" ? `Resignation${x.interview?.reason ? `: ${x.interview.reason}` : ""}` : `${EXIT_KIND_LABEL[x.kind]}: ${x.reason}`;
    await tx.update(E).set({ status: "terminated", terminationDate: x.lastWorkingDay, terminationReason: why.slice(0, 1000), updatedAt: now }).where(eq(E.id, e.id));
    await tx.update(X).set({ status: "completed", completedBy: ctx.user.id, completedAt: now }).where(eq(X.id, x.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "exit.completed", subjectType: "employee", subjectId: e.id, after: { lastDay: x.lastWorkingDay, kind: x.kind }, ...ctx.request });
    await tell(tx, ctx, [e.memberId], { type: "exit.completed", title: "Your clearance is complete", body: "Your experience certificate is ready to download.", link: `/o/${ctx.org.slug}/leaving/${x.id}` });
  });
}

// ---------------------------------------------------------------- reading
export async function leavingOverview(ctx: OrgContext) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const cols = { x: X, name: E.fullName, employeeNo: E.employeeNo, jobTitle: E.jobTitle, photoFileId: E.photoFileId };
    const mine = a.me ? (await tx.select(cols).from(X).innerJoin(E, eq(E.id, X.employeeId)).where(eq(X.employeeId, a.me.id)).orderBy(desc(X.submittedAt)).limit(5)) : [];
    const scope = isHr(ctx) || (ctx.support && can(ctx, "hr.view")) ? undefined : a.reports.length ? inArray(X.employeeId, a.reports) : null;
    const others = scope === null ? [] : await tx.select(cols).from(X).innerJoin(E, eq(E.id, X.employeeId))
      .where(and(scope, inArray(X.status, ["requested", "in_progress", "completed"]))).orderBy(desc(X.submittedAt)).limit(100);
    const rows = others.filter((r) => r.x.employeeId !== a.me?.id);
    const ids = rows.filter((r) => r.x.status === "in_progress").map((r) => r.x.id);
    const progress = ids.length ? await tx.select({ exitId: T.exitId, done: T.doneAt }).from(T).where(inArray(T.exitId, ids)) : [];
    const prog = (id: string) => { const ts = progress.filter((p) => p.exitId === id); return { done: ts.filter((t) => t.done).length, total: ts.length }; };
    return { me: a.me ? { id: a.me.id, status: a.me.status } : null, mine, open: rows.filter((r) => r.x.status === "requested" || r.x.status === "in_progress").map((r) => ({ ...r, progress: prog(r.x.id) })),
      past: rows.filter((r) => r.x.status === "completed").slice(0, 20), hr: isHr(ctx) };
  });
}

export async function exitDetail(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select().from(X).where(eq(X.id, parse(uuid, id)));
    if (!x) throw new NotFoundError("Not found.");
    const a = await hrAccess(tx, ctx);
    if (!canSee(ctx, a, x.employeeId)) throw new NotFoundError("Not found.");
    const e = await emp(tx, x.employeeId);
    const tasks = await tx.select({ t: T, by: schema.users.name }).from(T).leftJoin(schema.users, eq(schema.users.id, T.doneBy)).where(eq(T.exitId, x.id)).orderBy(asc(T.sort), asc(T.createdAt));
    const D = schema.employeeDeductions;
    const owed = isPayroll(ctx) || isHr(ctx) ? await tx.select({ name: D.name, amount: D.amount, startMonth: D.startMonth, endMonth: D.endMonth }).from(D).where(and(eq(D.employeeId, e.id), eq(D.active, true), isNotNull(D.endMonth))) : [];
    const self = a.me?.id === x.employeeId;
    return {
      x: { ...x, interview: self || isHr(ctx) ? x.interview : null }, e: { id: e.id, name: e.fullName, employeeNo: e.employeeNo, jobTitle: e.jobTitle, joinDate: e.joinDate, photoFileId: e.photoFileId },
      tasks: tasks.map(({ t, by }) => ({ ...t, by, canTick: x.status === "in_progress" && mayTick(ctx, a, t.owner, x.employeeId) })),
      owed: owed.filter((o) => o.endMonth! >= `${todayIn(ctx.org.timeZone).slice(0, 7)}-01`),
      self, hr: isHr(ctx), canWithdraw: x.status === "requested" && x.submittedBy === ctx.user.id,
    };
  });
}

/** The experience certificate on the letterhead, once the leaving is complete. */
export async function experienceCertificatePdf(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr");
  const { x, e } = await exitDetail(ctx, id);
  if (x.status !== "completed" || !x.lastWorkingDay) throw new ConflictError("The certificate is ready once the leaving is complete.");
  const l = await withTenant(ctx.org.id, ctx.user.id, (tx) => letterheadTx(tx));
  const today = todayIn(ctx.org.timeZone);
  const ref = `${l.letterRefPrefix ?? ""}EC/${e.employeeNo}/${x.lastWorkingDay.replace(/-/g, "")}`;
  const s = await letterheadDoc(ctx, { title: `Experience certificate ${e.employeeNo}` });
  s.text(`Ref: ${ref}`, s.M, 9.5); s.right(longDate(today), s.W - s.M, 9.5); s.y -= 40;
  s.center("EXPERIENCE CERTIFICATE", 15); s.y -= 34;
  s.text("TO WHOM IT MAY CONCERN", s.M, 10.5, s.bold); s.y -= 26;
  paragraph(s, `This is to certify that ${e.name} (employee no. ${e.employeeNo}) worked with ${ctx.org.name}${e.jobTitle ? ` as ${e.jobTitle}` : ""} from ${longDate(e.joinDate)} to ${longDate(x.lastWorkingDay)}.`);
  paragraph(s, x.kind === "resignation" ? `${e.name} left the organisation on resignation, and has completed clearance. We wish them every success in the future.` : `${e.name} has completed clearance with the organisation.`);
  paragraph(s, "This certificate is issued at the employee's request. For verification, please contact us using the details on this letterhead and quote the reference number above.", 10, 4);
  signatures(s, [{ title: l.approvedTitle, name: null, date: "" }]);
  s.text("Official stamp", s.M + (s.W - 2 * s.M) * 0.6, 8.5, s.font, GREY);
  await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "exit.certificate", subjectType: "employee", subjectId: e.id, after: { reference: ref }, ...ctx.request }));
  return { bytes: await s.doc.save(), filename: `experience-certificate-${e.employeeNo}.pdf` };
}

/** The employee's open (or latest completed) exit, for their profile page. */
export async function exitForEmployee(ctx: OrgContext, employeeId: string) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [x] = await tx.select({ id: X.id, status: X.status, kind: X.kind }).from(X).where(and(eq(X.employeeId, employeeId), inArray(X.status, ["requested", "in_progress", "completed"]))).orderBy(desc(X.submittedAt)).limit(1);
    return x ?? null;
  });
}
