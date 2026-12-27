// Council service letter (ވަޒީފާ އަދާކުރަމުންދާކަމުގެ ލިޔުން): the Dhivehi letter a council gives a member of
// staff applying for another job. Same layout councils use: letter number, title, a box with name, ID card,
// permanent address and date of birth, a table of every post held (category, start, transfer/leaving date,
// duties), a note, the Hijri and Gregorian dates, and the signatory. Printed on the council's letterhead.
//
// The letter number is the one taken from the government letter register (GEMS); HR types it in.
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { rgb } from "pdf-lib";
import { schema, withTenant, type Tx } from "@/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { optionalText, parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { letterheadDoc, letterheadTx, INK } from "@/modules/documents/letterhead";
import { dvDate, dvHijriDate, slashDate, thaanaKit } from "@/modules/documents/thaana";
import { storeFile } from "@/modules/files/service";
import { todayIn } from "./service";

const E = schema.employees, P = schema.employeePosts, L = schema.orgLetterhead;
export const APPOINTMENT_DV = { permanent: "ދާއިމީ", temporary: "ވަގުތީ" } as const;
export const APPOINTMENT_LABEL = { permanent: "Permanent (ދާއިމީ)", temporary: "Temporary (ވަގުތީ)" } as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const dvText = (max: number, label: string) => z.string().trim().min(2, `Enter the ${label}`).max(max, `${label} is too long`);

function requireHr(ctx: OrgContext) { requireFeature(ctx, "hr"); requireWrite(ctx, "hr.manage"); }

// ---------------------------------------------------------------- service record
export async function listPosts(ctx: OrgContext, employeeId: string) {
  requireFeature(ctx, "hr");
  if (!can(ctx, "hr.manage")) throw new ForbiddenError("Only HR can see the service record.");
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(P).where(eq(P.employeeId, parse(uuid, employeeId))).orderBy(desc(P.startDate)));
}

export async function saveDhivehiDetails(ctx: OrgContext, employeeId: string, input: unknown) {
  requireHr(ctx);
  const d = parse(z.object({ fullNameDv: optionalText(120), addressDv: optionalText(200) }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [before] = await tx.select({ fullNameDv: E.fullNameDv, addressDv: E.addressDv }).from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!before) throw new NotFoundError("Employee not found.");
    await tx.update(E).set({ ...d, updatedAt: new Date() }).where(eq(E.id, employeeId));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.dhivehi_updated", subjectType: "employee", subjectId: employeeId, before, after: d, ...ctx.request });
  });
}

const postSchema = z.object({
  titleDv: dvText(120, "post in Dhivehi"),
  appointment: z.enum(["permanent", "temporary"], { error: "Choose permanent or temporary" }),
  startDate: isoDate,
  endDate: z.union([isoDate, z.literal("")]).optional().transform((v) => v || null),
  dutiesDv: z.string().max(6000, "Too long").optional().transform((v) => (v ?? "").replace(/\r/g, "").split("\n").map((l) => l.replace(/^\s*[-–•*]\s*/, "").trim()).filter(Boolean).join("\n")),
}).refine((d) => !d.endDate || d.endDate >= d.startDate, { message: "The end date is before the start date", path: ["endDate"] });

export async function savePost(ctx: OrgContext, employeeId: string, postId: string | null, input: unknown) {
  requireHr(ctx);
  const d = parse(postSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select({ id: E.id }).from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!e) throw new NotFoundError("Employee not found.");
    if (postId) {
      const [row] = await tx.update(P).set({ ...d, updatedAt: new Date() }).where(and(eq(P.id, parse(uuid, postId)), eq(P.employeeId, e.id))).returning({ id: P.id });
      if (!row) throw new NotFoundError("Post not found.");
    } else await tx.insert(P).values({ orgId: ctx.org.id, employeeId: e.id, createdBy: ctx.user.id, ...d });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: postId ? "employee.post_updated" : "employee.post_added", subjectType: "employee", subjectId: e.id, after: { title: d.titleDv, appointment: d.appointment, startDate: d.startDate, endDate: d.endDate }, ...ctx.request });
  });
}

export async function deletePost(ctx: OrgContext, postId: string) {
  requireHr(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [row] = await tx.delete(P).where(eq(P.id, parse(uuid, postId))).returning();
    if (!row) throw new NotFoundError("Post not found.");
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.post_removed", subjectType: "employee", subjectId: row.employeeId, before: { title: row.titleDv, startDate: row.startDate, endDate: row.endDate }, ...ctx.request });
  });
}

// ---------------------------------------------------------------- settings (letterhead page)
function requireSettings(ctx: OrgContext) {
  if (!can(ctx, "settings.manage") && !can(ctx, "hr.manage")) throw new ForbiddenError("You cannot change the Dhivehi letter settings.");
  requireWrite(ctx, can(ctx, "settings.manage") ? "settings.manage" : "hr.manage");
}
async function upsert(tx: Tx, ctx: OrgContext, set: Partial<typeof L.$inferInsert>) {
  await tx.insert(L).values({ orgId: ctx.org.id, ...set }).onConflictDoUpdate({ target: L.orgId, set: { ...set, updatedAt: new Date() } });
}
export async function saveDhivehiLetterSettings(ctx: OrgContext, input: unknown) {
  requireSettings(ctx);
  const d = parse(z.object({
    dvSignatoryName: optionalText(120), dvSignatoryTitle: optionalText(120),
    dvHijriOffset: z.coerce.number().int().min(-2).max(2).optional().transform((v) => v ?? -1),
  }), input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const before = await letterheadTx(tx);
    await upsert(tx, ctx, d);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "letterhead.dhivehi_updated", subjectType: "organisation", subjectId: ctx.org.id,
      before: { dvSignatoryName: before.dvSignatoryName, dvSignatoryTitle: before.dvSignatoryTitle, dvHijriOffset: before.dvHijriOffset }, after: d, ...ctx.request });
  });
}
const FONT_MIME = ["font/ttf", "font/otf"];
export async function uploadDhivehiFont(ctx: OrgContext, file: File | null) {
  requireSettings(ctx);
  if (!file || file.size === 0) throw new ValidationError("Choose a font file (.ttf or .otf).");
  if (!/\.(ttf|otf)$/i.test(file.name)) throw new ValidationError("The font must be a .ttf or .otf file.");
  const bytes = Buffer.from(await file.arrayBuffer());
  // Check the font has Thaana letters before saving it.
  try {
    const fontkit = (await import("@pdf-lib/fontkit")).default as unknown as { create(b: Uint8Array): { hasGlyphForCodePoint(c: number): boolean } };
    if (!fontkit.create(bytes).hasGlyphForCodePoint(0x0784)) throw new ValidationError("This font has no Thaana letters. Upload a Dhivehi font such as Faruma.");
  } catch (e) { if (e instanceof ValidationError) throw e; throw new ValidationError("This font file could not be read."); }
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const row = await storeFile(tx, ctx, { name: file.name, bytes }, FONT_MIME, 4 * 1048576);
    const before = await letterheadTx(tx);
    await upsert(tx, ctx, { dvFontFileId: row.id });
    if (before.dvFontFileId) await tx.update(schema.files).set({ deletedAt: new Date() }).where(eq(schema.files.id, before.dvFontFileId));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "letterhead.dhivehi_font_uploaded", subjectType: "file", subjectId: row.id, after: { name: row.originalName }, ...ctx.request });
  });
}
export async function removeDhivehiFont(ctx: OrgContext) {
  requireSettings(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const before = await letterheadTx(tx);
    await upsert(tx, ctx, { dvFontFileId: null });
    if (before.dvFontFileId) await tx.update(schema.files).set({ deletedAt: new Date() }).where(eq(schema.files.id, before.dvFontFileId));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "letterhead.dhivehi_font_removed", subjectType: "organisation", subjectId: ctx.org.id, ...ctx.request });
  });
}
async function fileBytes(tx: Tx, id: string | null) {
  if (!id) return null;
  const [f] = await tx.select().from(schema.files).where(eq(schema.files.id, id));
  if (!f || f.deletedAt) return null;
  const [b] = await tx.select().from(schema.fileBlobs).where(eq(schema.fileBlobs.storageKey, f.storageKey));
  return b ? { name: f.originalName, bytes: new Uint8Array(b.content) } : null;
}
export async function dhivehiFontName(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => (await fileBytes(tx, (await letterheadTx(tx)).dvFontFileId))?.name ?? null);
}

// ---------------------------------------------------------------- the letter
export async function councilLetterPdf(ctx: OrgContext, employeeId: string, refInput: unknown) {
  requireHr(ctx);
  const ref = parse(z.string().trim().min(3, "Enter the letter number from GEMS").max(80, "The letter number is too long"), refInput);
  const today = todayIn(ctx.org.timeZone);
  const data = await withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [e] = await tx.select().from(E).where(eq(E.id, parse(uuid, employeeId)));
    if (!e) throw new NotFoundError("Employee not found.");
    const posts = await tx.select().from(P).where(eq(P.employeeId, e.id)).orderBy(desc(P.startDate));
    const l = await letterheadTx(tx);
    const font = await fileBytes(tx, l.dvFontFileId);
    return { e, posts, l, font };
  });
  const { e, posts, l } = data;
  if (!posts.length) throw new ValidationError("Add the posts this person has held (Service record) before issuing the letter.");
  if (!e.fullNameDv) throw new ValidationError("Add their name in Dhivehi (Service record) before issuing the letter.");

  const s = await letterheadDoc(ctx, { title: `Service letter ${e.employeeNo}`, quiet: true });
  const k = await thaanaKit(s.doc, data.font?.bytes ?? null);
  const LM = 52, RM = s.W - 52, TW = RM - LM, ink = INK, black = rgb(0, 0, 0);
  const current = e.status !== "terminated" && posts.some((p) => !p.endDate);
  const idLabel = e.nationalId ? "އައިޑީ ކާޑު ނަންބަރު" : "ޕާސްޕޯޓް ނަންބަރު";
  const idNo = e.nationalId ?? e.passportNo ?? "-";

  // Letter number, written from the left as councils print it.
  s.y -= 4;
  const refLine = `ނަންބަރު: ${ref}`;
  k.line(s.page, refLine, LM + k.width(refLine, 11), s.y, 11, { color: black });
  s.y -= 40;
  const title = current ? "ވަޒީފާ އަދާކުރަމުންދާކަމުގެ ލިޔުން" : "ވަޒީފާ އަދާކުރިކަމުގެ ލިޔުން";
  k.line(s.page, title, (s.W + k.width(title, 17, true)) / 2, s.y, 17, { bold: true, underline: true, color: black });
  s.y -= 40;

  // Details box: two rows, two cells each (right cell first, as read).
  const cell = (label: string, value: string, xL: number, xR: number, y: number) => {
    const lines = k.wrap(`${label}: ${value}`, xR - xL - 12, 11);
    lines.forEach((t, i) => k.line(s.page, t, xR - 6, y - i * 15, 11, { color: black }));
    return lines.length;
  };
  const mid = LM + TW * 0.5;
  for (const row of [[["ފުރިހަމަ ނަން", e.fullNameDv], [idLabel, idNo]], [["ދާއިމީ އެޑްރެސް", e.addressDv ?? "-"], ["އުފަން ތާރީޚު", e.dateOfBirth ? dvDate(e.dateOfBirth) : "-"]]] as const) {
    const top = s.y + 15;
    const linesR = k.wrap(`${row[0][0]}: ${row[0][1]}`, RM - mid - 12, 11).length, linesL = k.wrap(`${row[1][0]}: ${row[1][1]}`, mid - LM - 12, 11).length;
    const h = Math.max(linesR, linesL) * 15 + 12;
    cell(row[0][0], row[0][1], mid, RM, s.y - 2); cell(row[1][0], row[1][1], LM, mid, s.y - 2);
    s.page.drawRectangle({ x: LM, y: top - h, width: TW, height: h, borderColor: black, borderWidth: 0.7 });
    s.page.drawLine({ start: { x: mid, y: top }, end: { x: mid, y: top - h }, thickness: 0.7, color: black });
    s.y = top - h - 15;
  }
  s.y -= 22;

  // Posts table. Columns from the right: post, category, start, transfer/leaving date, duties.
  const fr = [0.19, 0.13, 0.13, 0.13, 0.42];
  const xs: number[] = []; { let x = RM; for (const f of fr) { xs.push(x); x -= TW * f; } xs.push(LM); }
  const heads = ["މަޤާމު / މަސްއޫލިއްޔަތުގެ ނަން", "ގިންތި (ވަގުތީ/ދާއިމީ)", "ފެށި ތާރީޚު", "ބަދަލުވި/ވަކިވި ތާރީޚު", "މަޤާމުގެ މައިގަނޑު މަސްއޫލިއްޔަތުތަކާއި / ވާޖިބުތައް"];
  const size = 10.5, lh = 16;
  const vlines = (top: number, bottom: number) => xs.forEach((x) => s.page.drawLine({ start: { x, y: top }, end: { x, y: bottom }, thickness: 0.7, color: black }));
  const hline = (y: number) => s.page.drawLine({ start: { x: LM, y }, end: { x: RM, y }, thickness: 0.7, color: black });
  const centre = (t: string, ci: number, y: number, bold = false) => { const w = k.width(t, size, bold); k.line(s.page, t, (xs[ci]! + xs[ci + 1]!) / 2 + w / 2, y, size, { bold, color: black }); };
  {
    const hl = heads.map((h, i) => k.wrap(h, xs[i]! - xs[i + 1]! - 10, size));
    const h = Math.max(...hl.map((x) => x.length)) * lh + 12;
    s.ensure(h + 60);
    const top = s.y + 4; hline(top);
    hl.forEach((ls, i) => ls.forEach((t, j) => centre(t, i, top - 6 - size - j * lh - ((Math.max(...hl.map((x) => x.length)) - ls.length) * lh) / 2)));
    s.y = top - h; hline(s.y); vlines(top, s.y);
  }
  for (const p of posts) {
    let top = s.y;
    const titleLines = k.wrap(p.titleDv, xs[0]! - xs[1]! - 10, size);
    const duties = p.dutiesDv ? p.dutiesDv.split("\n") : [];
    const dutyLines = duties.flatMap((d, i) => [...k.wrap(`- ${d}`, xs[4]! - xs[5]! - 12, size).map((t, j) => ({ t, gap: j === 0 && i > 0 })), ]);
    let y = top - 6 - size;
    const firstY = y;
    titleLines.forEach((t, j) => k.line(s.page, t, xs[0]! - 6, firstY - j * lh, size, { color: black }));
    centre(APPOINTMENT_DV[p.appointment], 1, firstY);
    centre(slashDate(p.startDate), 2, firstY);
    centre(p.endDate ? slashDate(p.endDate) : "-", 3, firstY);
    let minBottom = firstY - Math.max(titleLines.length, 1) * lh;
    for (const d of dutyLines) {
      if (d.gap) y -= 8;
      if (y < s.bottom + 4) { vlines(top, y + size + 2); hline(y + size + 2); s.newPage(); s.y -= 6; top = s.y; hline(top); y = top - 6 - size; minBottom = y; }
      k.line(s.page, d.t, xs[4]! - 6, y, size, { color: black });
      y -= lh;
    }
    const bottom = Math.min(y + lh - size - 8, minBottom - 4);
    vlines(top, bottom); hline(bottom); s.y = bottom;
  }

  // Note.
  s.y -= 22; s.ensure(70);
  k.line(s.page, "ނޯޓު:", RM, s.y, 12, { bold: true, underline: true, color: black });
  s.y -= 24;
  const latest = posts.find((p) => !p.endDate) ?? posts[0]!;
  const who = `އިސްވެދެންނެވިފައިވާ ${e.fullNameDv} (${idLabel} ${idNo}) އަކީ`;
  const note = current
    ? `${who} މިއިދާރާގެ ${latest.titleDv}ގެ ވަޒީފާ އަދާކުރަމުންދާ މުވައްޒަފެކެވެ.`
    : `${who} މިއިދާރާގެ ${latest.titleDv}ގެ ވަޒީފާ ${slashDate(posts.at(-1)!.startDate)} އިން ${slashDate(latest.endDate ?? e.terminationDate ?? today)} އަށް އަދާކުރި މުވައްޒަފެކެވެ.`;
  for (const t of k.wrap(note, TW, 11.5)) { s.ensure(18); k.line(s.page, t, RM, s.y, 11.5, { color: black }); s.y -= 20; }

  // Dates in the middle; the signatory below on the left, leaving room for the signature and the stamp.
  const signer = [l.dvSignatoryName, l.dvSignatoryTitle].filter(Boolean) as string[];
  s.ensure(52 + 46 + signer.length * 22); s.y -= 14;
  for (const t of [dvHijriDate(today, l.dvHijriOffset), dvDate(today)]) { k.line(s.page, t, (s.W + k.width(t, 11.5)) / 2, s.y, 11.5, { color: black }); s.y -= 26; }
  s.y -= 40;
  const sigR = LM + 170;
  signer.forEach((t, i) => k.line(s.page, t, sigR, s.y - i * 22, 11.5, { color: ink }));

  await withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    await upsert(tx, ctx, { dvLastRef: ref });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.letter_issued", subjectType: "employee", subjectId: e.id, after: { reference: ref, purpose: "council_service", posts: posts.length }, ...ctx.request });
  });
  return { bytes: await s.doc.save(), filename: `service-letter-${e.employeeNo}.pdf`, reference: ref };
}
