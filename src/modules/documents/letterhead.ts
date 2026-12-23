// The organisation's letterhead, used for every official document (salary sheet, bank letter,
// pension schedule, payslips). An uploaded header/footer image prints exactly as designed (including
// Dhivehi text and emblems); without one, the logo, name and address are set in type.
import { eq } from "drizzle-orm";
import { z } from "zod";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { schema, withTenant, type Tx } from "@/db";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { optionalText, parse } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireWrite } from "@/modules/access/guards";
import { storeFile } from "@/modules/files/service";

const L = schema.orgLetterhead;
export async function letterheadTx(tx: Tx) {
  const [l] = await tx.select().from(L);
  return l ?? { headerFileId: null, footerFileId: null, bankLetterTo: null, debitAccount: null, letterRefPrefix: null, preparedTitle: "Prepared by", approvedTitle: "Approved by" };
}
export async function getLetterhead(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, (tx) => letterheadTx(tx));
}
function requireManage(ctx: OrgContext) {
  if (!can(ctx, "settings.manage") && !can(ctx, "payroll.approve")) throw new ForbiddenError("You cannot change the letterhead.");
  requireWrite(ctx, can(ctx, "settings.manage") ? "settings.manage" : "payroll.approve");
}
async function upsert(tx: Tx, ctx: OrgContext, set: Partial<typeof L.$inferInsert>) {
  await tx.insert(L).values({ orgId: ctx.org.id, ...set }).onConflictDoUpdate({ target: L.orgId, set: { ...set, updatedAt: new Date() } });
}
export const letterheadSchema = z.object({
  bankLetterTo: z.string().max(300).optional().transform((v) => v?.replace(/\r/g, "").trim() || null), debitAccount: optionalText(40), letterRefPrefix: optionalText(60),
  preparedTitle: z.string().trim().min(2).max(60).optional().transform((v) => v || "Prepared by"),
  approvedTitle: z.string().trim().min(2).max(60).optional().transform((v) => v || "Approved by"),
});
export async function saveLetterhead(ctx: OrgContext, input: unknown) {
  requireManage(ctx);
  const d = parse(letterheadSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const before = await letterheadTx(tx);
    await upsert(tx, ctx, d);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "letterhead.updated", subjectType: "organisation", subjectId: ctx.org.id, before, after: d, ...ctx.request });
  });
}
export async function uploadLetterheadImage(ctx: OrgContext, kind: "header" | "footer", file: File | null) {
  requireManage(ctx);
  if (!file || file.size === 0) throw new ValidationError("Choose an image (PNG or JPG).");
  const bytes = Buffer.from(await file.arrayBuffer());
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const row = await storeFile(tx, ctx, { name: file.name, bytes }, ["image/png", "image/jpeg"], 3 * 1048576);
    const before = await letterheadTx(tx);
    const old = kind === "header" ? before.headerFileId : before.footerFileId;
    await upsert(tx, ctx, kind === "header" ? { headerFileId: row.id } : { footerFileId: row.id });
    if (old) await tx.update(schema.files).set({ deletedAt: new Date() }).where(eq(schema.files.id, old));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `letterhead.${kind}_uploaded`, subjectType: "file", subjectId: row.id, after: { name: row.originalName }, ...ctx.request });
  });
}
export async function removeLetterheadImage(ctx: OrgContext, kind: "header" | "footer") {
  requireManage(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const before = await letterheadTx(tx);
    const old = kind === "header" ? before.headerFileId : before.footerFileId;
    await upsert(tx, ctx, kind === "header" ? { headerFileId: null } : { footerFileId: null });
    if (old) await tx.update(schema.files).set({ deletedAt: new Date() }).where(eq(schema.files.id, old));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `letterhead.${kind}_removed`, subjectType: "organisation", subjectId: ctx.org.id, ...ctx.request });
  });
}

// ---------------------------------------------------------------- PDF on letterhead
// The standard PDF fonts only cover Latin-1; other characters are replaced rather than breaking the file.
export const safe = (s: string | null | undefined) => (s ?? "").replace(/\r/g, "").replace(/[–—−]/g, "-").replace(/•/g, "*").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");
export const INK = rgb(0.1, 0.12, 0.16), GREY = rgb(0.42, 0.45, 0.5), LINE = rgb(0.82, 0.84, 0.88), NAVY = rgb(0.06, 0.15, 0.27);

export type Sheet = {
  doc: PDFDocument; font: PDFFont; bold: PDFFont; W: number; H: number; M: number;
  page: PDFPage; y: number; bottom: number;
  newPage(): void;
  text(t: string, x: number, size?: number, f?: PDFFont, color?: ReturnType<typeof rgb>): void;
  right(t: string, xr: number, size?: number, f?: PDFFont, color?: ReturnType<typeof rgb>): void;
  center(t: string, size?: number, f?: PDFFont): void;
  ensure(h: number): boolean;
  watermark(label: string | null): void;
};

/** A PDF whose every page carries the organisation's letterhead. */
export async function letterheadDoc(ctx: OrgContext, opts: { title: string; landscape?: boolean; watermark?: string | null }): Promise<Sheet> {
  const data = await withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const l = await letterheadTx(tx);
    const [org] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    const ids = [l.headerFileId, l.footerFileId, org?.logoFileId].filter(Boolean) as string[];
    const blobs = new Map<string, { mime: string; bytes: Uint8Array }>();
    for (const id of ids) {
      const [f] = await tx.select().from(schema.files).where(eq(schema.files.id, id));
      if (!f) continue;
      const [b] = await tx.select().from(schema.fileBlobs).where(eq(schema.fileBlobs.storageKey, f.storageKey));
      if (b) blobs.set(id, { mime: f.mimeType, bytes: new Uint8Array(b.content) });
    }
    return { l, org, blobs };
  });
  const doc = await PDFDocument.create();
  doc.setTitle(opts.title); doc.setProducer("OceanX HR"); doc.setCreator("OceanX HR"); doc.setAuthor(ctx.org.name);
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const embed = async (id: string | null | undefined): Promise<PDFImage | null> => {
    const b = id ? data.blobs.get(id) : undefined;
    if (!b) return null;
    try { return b.mime === "image/png" ? await doc.embedPng(b.bytes) : b.mime === "image/jpeg" ? await doc.embedJpg(b.bytes) : null; } catch { return null; }
  };
  const header = await embed(data.l.headerFileId), footer = await embed(data.l.footerFileId), logo = header ? null : await embed(data.org?.logoFileId);
  const [W, H] = opts.landscape ? [841.89, 595.28] : [595.28, 841.89];
  const M = 40;
  const s = { doc, font, bold, W, H, M, page: null as unknown as PDFPage, y: 0, bottom: M } as Sheet;
  const drawText = (t: string, x: number, size = 9.5, f = font, color = INK) => s.page.drawText(safe(t), { x, y: s.y, size, font: f, color });
  s.text = drawText;
  s.right = (t, xr, size = 9.5, f = font, color = INK) => s.page.drawText(safe(t), { x: xr - f.widthOfTextAtSize(safe(t), size), y: s.y, size, font: f, color });
  s.center = (t, size = 12, f = bold) => s.page.drawText(safe(t), { x: (W - f.widthOfTextAtSize(safe(t), size)) / 2, y: s.y, size, font: f, color: INK });
  s.watermark = (label) => { if (label) s.page.drawText(label, { x: W * 0.18, y: H * 0.38, size: 58, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.13, rotate: { type: "degrees" as never, angle: 30 } as never }); };
  s.newPage = () => {
    s.page = doc.addPage([W, H]);
    s.watermark(opts.watermark ?? null);
    let top = H - 24;
    if (header) {
      const maxW = W - 48, maxH = opts.landscape ? 90 : 120;
      const sc = Math.min(maxW / header.width, maxH / header.height);
      const w = header.width * sc, h = header.height * sc;
      s.page.drawImage(header, { x: (W - w) / 2, y: top - h, width: w, height: h });
      top -= h + 14;
    } else {
      let x = M;
      if (logo) { const sc = 46 / logo.height; s.page.drawImage(logo, { x: M, y: top - 46, width: logo.width * sc, height: 46 }); x = M + logo.width * sc + 12; }
      s.page.drawText(safe(ctx.org.name), { x, y: top - 18, size: 15, font: bold, color: NAVY });
      const sub = [data.org?.address, [data.org?.phone, data.org?.email].filter(Boolean).join("  ·  ")].filter(Boolean).join("   |   ");
      if (sub) s.page.drawText(safe(sub).slice(0, 140), { x, y: top - 34, size: 8.5, font, color: GREY });
      top -= 56;
      s.page.drawLine({ start: { x: M, y: top }, end: { x: W - M, y: top }, thickness: 0.8, color: NAVY });
    }
    s.y = top - 22;
    let bottom = M;
    if (footer) {
      const maxW = W - 48, maxH = 60, sc = Math.min(maxW / footer.width, maxH / footer.height);
      const w = footer.width * sc, h = footer.height * sc;
      s.page.drawImage(footer, { x: (W - w) / 2, y: 18, width: w, height: h });
      bottom = 18 + h + 12;
    }
    s.page.drawText(safe(`${opts.title}  ·  page ${doc.getPageCount()}`), { x: M, y: bottom, size: 7, font, color: GREY });
    s.bottom = bottom + 18;
  };
  s.ensure = (h) => { if (s.y - h < s.bottom) { s.newPage(); return true; } return false; };
  s.newPage();
  return s;
}

/** Amount in words for letters to the bank, e.g. "One thousand two hundred and five rufiyaa and fifty laari". */
export function amountInWords(amount: string, major = "rufiyaa", minor = "laari") {
  const [i, f = "00"] = amount.split(".");
  const ones = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  const under1000 = (n: number): string => {
    const h = Math.floor(n / 100), r = n % 100;
    const rest = r < 20 ? (r ? ones[r]! : "") : `${tens[Math.floor(r / 10)]}${r % 10 ? `-${ones[r % 10]}` : ""}`;
    return [h ? `${ones[h]} hundred` : "", h && rest ? "and" : "", rest].filter(Boolean).join(" ");
  };
  const words = (n: number): string => {
    if (n === 0) return "zero";
    const parts: string[] = [];
    for (const [v, name] of [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"]] as const) if (n >= v) { parts.push(`${under1000(Math.floor(n / v))} ${name}`); n %= v; }
    if (n) parts.push((parts.length && n < 100 ? "and " : "") + under1000(n));
    return parts.join(" ");
  };
  const w = `${words(Number(i))} ${major}${Number(f.padEnd(2, "0").slice(0, 2)) ? ` and ${words(Number(f.padEnd(2, "0").slice(0, 2)))} ${minor}` : ""}`;
  return w.charAt(0).toUpperCase() + w.slice(1);
}
