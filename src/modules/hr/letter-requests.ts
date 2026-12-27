// Letter requests, so letters are asked for and delivered in the app instead of on paper.
// - An employee asks for their own letter; a supervisor can ask on behalf of someone in their team.
// - HR (hr.manage) issues it: the system makes the letter (for the Dhivehi service letter HR types the
//   GEMS number), or HR uploads the signed and stamped copy. Either way the PDF is stored with the
//   request and the employee downloads it from the app. HR can also decline with a reason.
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { optionalText, parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { notifyMembers } from "@/modules/notifications/notify";
import { storeFile } from "@/modules/files/service";
import type { LetterKind } from "@/db/schema";
import { councilLetterPdf } from "./council-letter";
import { employmentLetterPdf } from "./letters";
import { hrAccess, membersWith } from "./service";

const R = schema.letterRequests, E = schema.employees;
export const LETTER_KIND_LABEL: Record<LetterKind, string> = {
  service_dv: "Service letter in Dhivehi (ވަޒީފާ ލިޔުން)",
  job: "Employment letter, for applying for a job",
  bank: "Salary letter, for a bank",
};
export const LETTER_STATUS_LABEL = { pending: "Waiting for HR", issued: "Ready", declined: "Declined", cancelled: "Cancelled" } as const;
/** Letters an organisation offers: councils get the Dhivehi service letter first. */
export const letterKindsFor = (type: string): LetterKind[] => (type === "council" ? ["service_dv", "job", "bank"] : ["job", "bank"]);

const requestSchema = z.object({
  employeeId: z.union([uuid, z.literal("")]).optional().transform((v) => v || null),
  kind: z.enum(["job", "bank", "service_dv"], { error: "Choose a letter" }),
  addressedTo: z.string().max(200, "Too long").optional().transform((v) => v?.replace(/\r/g, "").trim() || null),
  note: optionalText(500),
});

export async function requestLetter(ctx: OrgContext, input: unknown) {
  requireFeature(ctx, "hr");
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const d = parse(requestSchema, input);
  if (!letterKindsFor(ctx.org.type).includes(d.kind)) throw new ValidationError("Choose a letter.", { kind: "Not offered here" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const empId = d.employeeId ?? a.me?.id;
    if (!empId) throw new ValidationError("Your user account is not linked to an employee record yet. Ask HR to link it.");
    const self = a.me?.id === empId;
    if (!self && !a.reports.includes(empId) && !can(ctx, "hr.manage")) throw new ForbiddenError("You can ask for letters for yourself and the people you supervise.");
    const [emp] = await tx.select().from(E).where(eq(E.id, empId));
    if (!emp) throw new NotFoundError("Employee not found.");
    if (d.kind === "bank" && emp.status === "terminated") throw new ValidationError("A salary letter is only for people who still work here.", { kind: "Not available" });
    const [open] = await tx.select({ id: R.id }).from(R).where(and(eq(R.employeeId, emp.id), eq(R.kind, d.kind), eq(R.status, "pending")));
    if (open) throw new ConflictError("This letter has already been asked for and is waiting for HR.");
    const [r] = await tx.insert(R).values({ orgId: ctx.org.id, employeeId: emp.id, requestedBy: ctx.user.id, kind: d.kind, addressedTo: d.addressedTo, note: d.note }).returning({ id: R.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "letter.requested", subjectType: "employee", subjectId: emp.id, after: { kind: d.kind, onBehalf: !self }, ...ctx.request });
    const hr = (await membersWith(tx, "hr.manage")).filter((m) => m !== ctx.memberId);
    await notifyMembers(tx, ctx.org.id, hr, { type: "letter.requested", title: `${emp.fullName} asked for a letter`, body: LETTER_KIND_LABEL[d.kind] + (self ? "" : ` (asked by ${ctx.user.name})`), link: `/o/${ctx.org.slug}/letters?tab=requests` });
    return r!.id;
  });
}

export async function cancelLetterRequest(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const [r] = await tx.select().from(R).where(eq(R.id, parse(uuid, id)));
    if (!r) throw new NotFoundError();
    if (r.requestedBy !== ctx.user.id && a.me?.id !== r.employeeId) throw new ForbiddenError("Only the person who asked can cancel this.");
    if (r.status !== "pending") throw new ConflictError("This request has already been dealt with.");
    await tx.update(R).set({ status: "cancelled", decidedAt: new Date() }).where(eq(R.id, r.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "letter.cancelled", subjectType: "employee", subjectId: r.employeeId, after: { kind: r.kind }, ...ctx.request });
  });
}

const rowSelect = { r: R, name: E.fullName, employeeNo: E.employeeNo, jobTitle: E.jobTitle, photoFileId: E.photoFileId, requester: schema.users.name };

/** Letters for me, and the ones I asked for on behalf of my team. */
export async function myLetterRequests(ctx: OrgContext) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const where = a.me ? or(eq(R.employeeId, a.me.id), eq(R.requestedBy, ctx.user.id)) : eq(R.requestedBy, ctx.user.id);
    const rows = await tx.select(rowSelect).from(R).innerJoin(E, eq(E.id, R.employeeId)).innerJoin(schema.users, eq(schema.users.id, R.requestedBy)).where(where).orderBy(desc(R.createdAt)).limit(60);
    const team = a.reports.length ? await tx.select({ id: E.id, name: E.fullName }).from(E).where(and(inArray(E.id, a.reports), inArray(E.status, ["active", "on_notice"]))).orderBy(E.fullName) : [];
    return { me: a.me ? { id: a.me.id, name: a.me.fullName } : null, team, rows };
  });
}

/** HR's list: everything waiting, then the latest decided. */
export async function letterInbox(ctx: OrgContext) {
  requireFeature(ctx, "hr");
  if (!can(ctx, "hr.manage")) throw new ForbiddenError("Only HR can see letter requests.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const base = () => tx.select(rowSelect).from(R).innerJoin(E, eq(E.id, R.employeeId)).innerJoin(schema.users, eq(schema.users.id, R.requestedBy));
    const pending = await base().where(eq(R.status, "pending")).orderBy(R.createdAt);
    const done = await base().where(inArray(R.status, ["issued", "declined"])).orderBy(desc(R.decidedAt)).limit(30);
    return { pending, done };
  });
}

/** Issue a requested letter: generated by the system, or the signed copy HR uploads. */
export async function issueLetterRequest(ctx: OrgContext, id: string, input: { reference?: unknown; signed?: File | null }) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.manage");
  const rid = parse(uuid, id);
  const r = await withTenant(ctx.org.id, ctx.user.id, async (tx) => (await tx.select().from(R).where(eq(R.id, rid)))[0]);
  if (!r) throw new NotFoundError();
  if (r.status !== "pending") throw new ConflictError("This request has already been dealt with.");
  let pdf: { bytes: Uint8Array; filename: string; reference: string | null };
  const signed = input.signed && input.signed.size > 0 ? input.signed : null;
  if (signed) {
    const ref = parse(z.string().trim().max(80, "Too long").optional().transform((v) => v || null), input.reference);
    pdf = { bytes: new Uint8Array(await signed.arrayBuffer()), filename: signed.name || "letter.pdf", reference: ref };
  } else if (r.kind === "service_dv") {
    const f = await councilLetterPdf(ctx, r.employeeId, input.reference);
    pdf = f;
  } else {
    const f = await employmentLetterPdf(ctx, r.employeeId, r.kind, r.addressedTo);
    pdf = f;
  }
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const file = await storeFile(tx, ctx, { name: pdf.filename, bytes: Buffer.from(pdf.bytes) }, ["application/pdf"], 10 * 1048576);
    const [u] = await tx.update(R).set({ status: "issued", fileId: file.id, reference: pdf.reference, decidedBy: ctx.user.id, decidedAt: new Date() }).where(and(eq(R.id, rid), eq(R.status, "pending"))).returning();
    if (!u) throw new ConflictError("This request has already been dealt with.");
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "letter.issued", subjectType: "employee", subjectId: u.employeeId, after: { kind: u.kind, reference: u.reference, signedCopy: !!signed }, ...ctx.request });
    await notifyRequester(tx, ctx, u, `Your ${LETTER_KIND_LABEL[u.kind].split(",")[0]!.split(" (")[0]!.toLowerCase()} is ready`, "Open Letters in the app to download it.");
  });
}

export async function declineLetterRequest(ctx: OrgContext, id: string, input: unknown) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.manage");
  const reason = parse(z.object({ reason: z.string().trim().min(3, "Say why, so they know what to do").max(300) }), input).reason;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [u] = await tx.update(R).set({ status: "declined", declineReason: reason, decidedBy: ctx.user.id, decidedAt: new Date() }).where(and(eq(R.id, parse(uuid, id)), eq(R.status, "pending"))).returning();
    if (!u) throw new ConflictError("This request has already been dealt with.");
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "letter.declined", subjectType: "employee", subjectId: u.employeeId, after: { kind: u.kind, reason }, ...ctx.request });
    await notifyRequester(tx, ctx, u, "Your letter request was declined", reason);
  });
}

async function notifyRequester(tx: Parameters<Parameters<typeof withTenant>[2]>[0], ctx: OrgContext, r: typeof R.$inferSelect, title: string, body: string) {
  const [emp] = await tx.select({ memberId: E.memberId }).from(E).where(eq(E.id, r.employeeId));
  const members = await tx.select({ id: schema.organisationMembers.id }).from(schema.organisationMembers).where(eq(schema.organisationMembers.userId, r.requestedBy));
  const to = [emp?.memberId, ...members.map((m) => m.id)].filter((x): x is string => !!x);
  await notifyMembers(tx, ctx.org.id, to, { type: "letter.decided", title, body, link: `/o/${ctx.org.slug}/letters` });
}

/** The issued PDF, for the employee, whoever asked, or HR. */
export async function issuedLetterFile(ctx: OrgContext, id: string) {
  requireFeature(ctx, "hr");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const [r] = await tx.select().from(R).where(eq(R.id, parse(uuid, id)));
    if (!r || r.status !== "issued" || !r.fileId) throw new NotFoundError();
    if (a.me?.id !== r.employeeId && r.requestedBy !== ctx.user.id && !can(ctx, "hr.manage")) throw new NotFoundError();
    const [f] = await tx.select().from(schema.files).where(eq(schema.files.id, r.fileId));
    const [b] = f ? await tx.select().from(schema.fileBlobs).where(eq(schema.fileBlobs.storageKey, f.storageKey)) : [];
    if (!f || !b) throw new NotFoundError();
    return { name: f.originalName, content: new Uint8Array(b.content) };
  });
}
