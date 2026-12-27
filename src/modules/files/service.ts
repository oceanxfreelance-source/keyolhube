// Files: validated uploads into private storage, served only through permission-checked routes.
// Storage driver: database table (file_blobs) for now; a private object-storage driver (R2/S3) will
// replace it before the pilot (see docs/DEVELOPMENT_ROADMAP.md). Callers never see storage keys.
import { and, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { schema, withTenant, type Tx } from "@/db";
import { sha256 } from "@/lib/crypto";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireWrite } from "@/modules/access/guards";
import { canViewSubject } from "@/modules/attachments/service";

const SIGNATURES: { mime: string; test: (b: Buffer) => boolean }[] = [
  { mime: "image/png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/webp", test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  { mime: "application/pdf", test: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  // Fonts are only accepted where a caller allows them (the Dhivehi letter font).
  { mime: "font/ttf", test: (b) => ["00010000", "74727565"].includes(b.subarray(0, 4).toString("hex")) },
  { mime: "font/otf", test: (b) => b.subarray(0, 4).toString("latin1") === "OTTO" },
];

/** Detect the real type from the file's first bytes; the browser-supplied type and extension are ignored. */
export function sniff(buf: Buffer): string | null {
  return SIGNATURES.find((s) => s.test(buf))?.mime ?? null;
}

export async function storeFile(tx: Tx, ctx: OrgContext, file: { name: string; bytes: Buffer }, allowed: string[], maxBytes: number) {
  if (!file.bytes.length) throw new ValidationError("The file is empty.");
  if (file.bytes.length > maxBytes) throw new ValidationError(`The file is too large (maximum ${Math.round(maxBytes / 1048576)} MB).`);
  const mime = sniff(file.bytes);
  if (!mime || !allowed.includes(mime)) throw new ValidationError("This file type is not allowed.");
  const key = `org/${ctx.org.id}/${randomUUID()}`;
  const safeName = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
  await tx.insert(schema.fileBlobs).values({ storageKey: key, orgId: ctx.org.id, content: file.bytes });
  const [row] = await tx.insert(schema.files).values({ orgId: ctx.org.id, storageKey: key, originalName: safeName, mimeType: mime, sizeBytes: file.bytes.length, sha256: sha256(file.bytes), uploadedBy: ctx.user.id }).returning();
  return row!;
}

export async function uploadLogo(ctx: OrgContext, file: File) {
  requireWrite(ctx, "settings.manage");
  const bytes = Buffer.from(await file.arrayBuffer());
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const row = await storeFile(tx, ctx, { name: file.name, bytes }, ["image/png", "image/jpeg", "image/webp"], 2 * 1048576);
    const [org] = await tx.select({ logo: schema.organisations.logoFileId }).from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    await tx.update(schema.organisations).set({ logoFileId: row.id }).where(eq(schema.organisations.id, ctx.org.id));
    if (org?.logo) await tx.update(schema.files).set({ deletedAt: new Date() }).where(eq(schema.files.id, org.logo));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "organisation.logo_changed", subjectType: "file", subjectId: row.id, before: { fileId: org?.logo ?? null }, after: { fileId: row.id, name: row.originalName }, ...ctx.request });
  });
}

/** Set an employee's profile photo. HR can set anyone's; staff can set their own. */
export async function uploadEmployeePhoto(ctx: OrgContext, employeeId: string, file: File | null) {
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  const bytes = file ? Buffer.from(await file.arrayBuffer()) : null;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select({ id: schema.employees.id, memberId: schema.employees.memberId, photo: schema.employees.photoFileId }).from(schema.employees).where(eq(schema.employees.id, employeeId));
    if (!e) throw new NotFoundError("Employee not found.");
    const self = !!ctx.memberId && e.memberId === ctx.memberId;
    if (!self && !ctx.permissions.has("hr.manage")) throw new ForbiddenError("Only HR can change someone else's photo.");
    const row = bytes ? await storeFile(tx, ctx, { name: file!.name, bytes }, ["image/png", "image/jpeg", "image/webp"], 3 * 1048576) : null;
    await tx.update(schema.employees).set({ photoFileId: row?.id ?? null, updatedAt: new Date() }).where(eq(schema.employees.id, e.id));
    if (e.photo) await tx.update(schema.files).set({ deletedAt: new Date() }).where(eq(schema.files.id, e.photo));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: row ? "employee.photo_changed" : "employee.photo_removed", subjectType: "employee", subjectId: e.id, before: { fileId: e.photo ?? null }, after: { fileId: row?.id ?? null }, ...ctx.request });
  });
}

/** Read a file the caller is allowed to see. Row-level security limits this to the caller's organisation. */
export async function readFile(ctx: OrgContext, fileId: string) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [f] = await tx.select().from(schema.files).where(and(eq(schema.files.id, fileId), isNull(schema.files.deletedAt)));
    if (!f) throw new NotFoundError();
    // Organisation logos are visible to every member; any other file only to people who can see a record it is attached to.
    const [org] = await tx.select({ logo: schema.organisations.logoFileId }).from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    const [lh] = await tx.select({ h: schema.orgLetterhead.headerFileId, f: schema.orgLetterhead.footerFileId }).from(schema.orgLetterhead);
    // Employee photos are visible to every member, like a staff directory.
    const [photo] = await tx.select({ id: schema.employees.id }).from(schema.employees).where(eq(schema.employees.photoFileId, f.id));
    // Logos and letterhead images are visible to every member.
    if (org?.logo !== f.id && lh?.h !== f.id && lh?.f !== f.id && !photo) {
      const links = await tx.select().from(schema.attachments).where(eq(schema.attachments.fileId, f.id));
      let ok = false;
      for (const l of links) if (await canViewSubject(tx, ctx, l.subjectType, l.subjectId)) { ok = true; break; }
      if (!ok) throw new NotFoundError();
    }
    const [blob] = await tx.select().from(schema.fileBlobs).where(eq(schema.fileBlobs.storageKey, f.storageKey));
    if (!blob) throw new NotFoundError();
    return { file: f, content: blob.content };
  });
}
