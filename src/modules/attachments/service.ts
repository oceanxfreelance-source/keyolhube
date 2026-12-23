// Files attached to records. Who may download an attachment follows who may see the record.
import { and, desc, eq, isNull } from "drizzle-orm";
import { schema, withTenant, type Tx } from "@/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { hrSubjectAccess } from "@/modules/hr/service";
import { storeFile } from "@/modules/files/service";

export const SUBJECTS = {
  document: { view: [], write: ["documents.manage"] }, // policy library: every member with the documents feature
  employee: { view: [], write: ["hr.manage"] }, // checked against the employee record
  leave_request: { view: [], write: [] }, // the employee themself, their manager, or HR
} as const;
export type SubjectType = keyof typeof SUBJECTS;
const ALLOWED = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const MAX = 4 * 1048576; // Vercel limits request bodies to 4.5 MB

const has = (ctx: OrgContext, perms: readonly string[]) => perms.length === 0 || perms.some((p) => ctx.permissions.has(p));

export async function canViewSubject(tx: Tx, ctx: OrgContext, type: string, id: string) {
  const s = SUBJECTS[type as SubjectType];
  if (!s) return false;
  if (type === "document") return ctx.features.has("documents");
  if (type === "employee" || type === "leave_request") return ctx.features.has("hr") && hrSubjectAccess(tx, ctx, type, id, false);
  return has(ctx, s.view);
}

export async function attach(ctx: OrgContext, type: SubjectType, subjectId: string, file: File, opts: { kind?: string; label?: string } = {}) {
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  if (!(file instanceof File) || file.size === 0) throw new ValidationError("Choose a file to upload.");
  const id = parse(uuid, subjectId);
  if (type === "employee" || type === "leave_request") {
    const ok = await withTenant(ctx.org.id, ctx.user.id, (tx) => hrSubjectAccess(tx, ctx, type, id, true));
    if (!ok) throw new ForbiddenError();
  } else if (!has(ctx, SUBJECTS[type].write)) throw new ForbiddenError();
  const bytes = Buffer.from(await file.arrayBuffer());
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const f = await storeFile(tx, ctx, { name: file.name, bytes }, ALLOWED, MAX);
    const [a] = await tx.insert(schema.attachments).values({ orgId: ctx.org.id, fileId: f.id, subjectType: type, subjectId: id, kind: opts.kind?.slice(0, 40) || "other", label: opts.label?.slice(0, 200) || null, uploadedBy: ctx.user.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attachment.added", subjectType: type, subjectId: id, after: { file: f.originalName, size: f.sizeBytes, kind: a!.kind }, ...ctx.request });
    return a!.id;
  });
}

export async function listAttachments(tx: Tx, type: SubjectType, subjectId: string) {
  return tx.select({ a: schema.attachments, name: schema.files.originalName, size: schema.files.sizeBytes, mime: schema.files.mimeType, by: schema.users.name })
    .from(schema.attachments).innerJoin(schema.files, eq(schema.files.id, schema.attachments.fileId)).leftJoin(schema.users, eq(schema.users.id, schema.attachments.uploadedBy))
    .where(and(eq(schema.attachments.subjectType, type), eq(schema.attachments.subjectId, subjectId), isNull(schema.files.deletedAt))).orderBy(desc(schema.attachments.createdAt));
}
export async function attachmentsFor(ctx: OrgContext, type: SubjectType, subjectId: string) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => (await canViewSubject(tx, ctx, type, subjectId)) ? listAttachments(tx, type, subjectId) : []);
}

export async function removeAttachment(ctx: OrgContext, id: string) {
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [a] = await tx.select().from(schema.attachments).where(eq(schema.attachments.id, parse(uuid, id)));
    if (!a) throw new NotFoundError();
    const s = SUBJECTS[a.subjectType as SubjectType];
    if (a.uploadedBy !== ctx.user.id && !(s && s.write.length && has(ctx, s.write)) && !ctx.permissions.has("settings.manage")) throw new ForbiddenError();
    await tx.update(schema.files).set({ deletedAt: new Date() }).where(eq(schema.files.id, a.fileId));
    await tx.delete(schema.attachments).where(eq(schema.attachments.id, a.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "attachment.removed", subjectType: a.subjectType, subjectId: a.subjectId, before: { fileId: a.fileId, kind: a.kind }, ...ctx.request });
  });
}

const SUBJECT_LABEL: Record<SubjectType, string> = { document: "Library", employee: "Employee", leave_request: "Leave request" };

/** Documents page: the organisation library plus files on records this user may see. */
export async function documentsOverview(ctx: OrgContext, q = "") {
  if (!ctx.features.has("documents")) throw new NotFoundError();
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const library = await listAttachments(tx, "document", ctx.org.id);
    // Employee files appear here only for people who can see every employee record.
    const types: SubjectType[] = ctx.features.has("hr") && (ctx.permissions.has("hr.view") || !!ctx.support) ? ["employee", "leave_request"] : [];
    const term = q.trim().toLowerCase().slice(0, 100);
    const all = await tx.select({ a: schema.attachments, name: schema.files.originalName, size: schema.files.sizeBytes, by: schema.users.name }).from(schema.attachments)
      .innerJoin(schema.files, eq(schema.files.id, schema.attachments.fileId)).leftJoin(schema.users, eq(schema.users.id, schema.attachments.uploadedBy))
      .where(and(isNull(schema.files.deletedAt))).orderBy(desc(schema.attachments.createdAt)).limit(1000);
    const out = [];
    for (const r of all) {
      const t = r.a.subjectType as SubjectType;
      if (t === "document") continue;
      if (!types.includes(t)) continue;
      if (term && !`${r.name} ${r.a.label ?? ""} ${r.a.kind}`.toLowerCase().includes(term)) continue;
      out.push({ ...r, subjectLabel: SUBJECT_LABEL[t] ?? t });
      if (out.length >= 200) break;
    }
    return { library: term ? library.filter((r) => `${r.name} ${r.a.label ?? ""}`.toLowerCase().includes(term)) : library, records: out };
  });
}
