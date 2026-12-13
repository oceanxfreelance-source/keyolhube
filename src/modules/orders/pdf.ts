// Purchase order PDF (pdf-lib, no external services). Drafts and unapproved POs carry a watermark.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import type { OrgContext } from "@/modules/access/context";
import { fmt } from "@/lib/money";
import { getPo, PO_STATUS_LABEL } from "./service";

// The standard PDF fonts only cover Latin-1; other characters are replaced rather than breaking the file.
const safe = (s: string | null | undefined) => (s ?? "").replace(/[–—−]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const out: string[] = [];
  for (const para of safe(text).split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/)) {
      const t = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

export async function poPdf(ctx: OrgContext, id: string) {
  const { po, lines, supplier, request, approvedBy, issuedBy } = await getPo(ctx, id);
  const [org] = await withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id)));
  const doc = await PDFDocument.create();
  doc.setTitle(`Purchase order ${po.number}`); doc.setProducer("OceanX Procure"); doc.setCreator("OceanX Procure");
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 48;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const text = (t: string, x: number, size = 10, f = font, color = rgb(0.1, 0.12, 0.16)) => page.drawText(safe(t), { x, y, size, font: f, color });
  const right = (t: string, xr: number, size = 10, f = font) => page.drawText(safe(t), { x: xr - f.widthOfTextAtSize(safe(t), size), y, size, font: f, color: rgb(0.1, 0.12, 0.16) });
  const valid = ["approved", "issued", "partially_received", "received", "closed"].includes(po.status);
  const watermark = () => { if (!valid) page.drawText(po.status === "cancelled" ? "CANCELLED" : "DRAFT - NOT VALID", { x: 90, y: 330, size: 54, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.18, rotate: { type: "degrees" as never, angle: 35 } as never }); };
  watermark();

  text(ctx.org.name, M, 16, bold); right("PURCHASE ORDER", W - M, 16, bold); y -= 20;
  text(org?.address ?? " ", M, 9); right(po.number, W - M, 12, bold); y -= 14;
  text(org?.registrationNo ? `Reg. no. ${org.registrationNo}` : [org?.phone, org?.email].filter(Boolean).join(" · ") || " ", M, 9); right(`Status: ${PO_STATUS_LABEL[po.status]}`, W - M, 9); y -= 14;
  right(`Date: ${(po.issuedAt ?? po.approvedAt ?? po.createdAt).toISOString().slice(0, 10)}`, W - M, 9); y -= 26;

  text("Supplier", M, 9, bold); text("Deliver to", W / 2, 9, bold); y -= 14;
  const supLines = [supplier.legalName || supplier.name, supplier.address ?? "", supplier.taxNo ? `Tax no. ${supplier.taxNo}` : "", supplier.email ?? "", supplier.phone ?? ""].filter(Boolean);
  const delLines = [...wrap(po.deliveryAddress || org?.address || ctx.org.name, font, 9, W / 2 - M - 10), po.deliveryDate ? `Required by: ${po.deliveryDate}` : ""].filter(Boolean);
  const startY = y;
  for (const l of supLines.flatMap((s) => wrap(s, font, 9, W / 2 - M - 10))) { text(l, M, 9); y -= 12; }
  const endSup = y; y = startY;
  for (const l of delLines) { text(l, W / 2, 9); y -= 12; }
  y = Math.min(y, endSup) - 8;
  text(`Request: ${request.number} - ${request.title}`, M, 9); y -= 22;

  const cols = { no: M, desc: M + 22, qty: 360, unit: 400, price: 480, total: W - M };
  const header = () => {
    page.drawRectangle({ x: M - 4, y: y - 4, width: W - 2 * M + 8, height: 18, color: rgb(0.94, 0.95, 0.97) });
    text("#", cols.no, 9, bold); text("Description", cols.desc, 9, bold); right("Qty", cols.qty + 30, 9, bold); text("Unit", cols.unit, 9, bold); right("Unit price", cols.price + 20, 9, bold); right("Total", cols.total, 9, bold);
    y -= 20;
  };
  header();
  for (const l of lines) {
    const d = wrap(l.description, font, 9, cols.qty - cols.desc - 16);
    if (y - d.length * 12 < 160) { page = doc.addPage([W, H]); y = H - M; watermark(); header(); }
    text(String(l.lineNo), cols.no, 9); right(String(Number(l.quantity)), cols.qty + 30, 9); text(l.unit, cols.unit, 9); right(fmt(l.unitPrice), cols.price + 20, 9); right(fmt(l.total), cols.total, 9);
    for (const dl of d) { text(dl, cols.desc, 9); y -= 12; }
    y -= 4;
  }
  page.drawLine({ start: { x: 340, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.5, color: rgb(0.7, 0.7, 0.75) });
  y -= 10;
  for (const [k, v, b] of [["Subtotal", po.subtotal, false], ["Tax", po.taxAmount, false], [`Total (${po.currency})`, po.total!, true]] as const) { text(k, 360, 10, b ? bold : font); right(fmt(v), W - M, 10, b ? bold : font); y -= 15; }
  y -= 10;
  if (po.paymentTerms) { text(`Payment terms: ${po.paymentTerms}`, M, 9); y -= 14; }
  if (po.terms) { text("Terms and conditions", M, 9, bold); y -= 13; for (const l of wrap(po.terms, font, 8.5, W - 2 * M)) { if (y < 70) { page = doc.addPage([W, H]); y = H - M; } text(l, M, 8.5); y -= 11; } }
  y = Math.min(y - 20, 110);
  text(valid ? `Approved by: ${approvedBy ?? ""}${po.approvedAt ? ` on ${po.approvedAt.toISOString().slice(0, 10)}` : ""}` : "Not approved", M, 9);
  if (issuedBy) right(`Issued by: ${issuedBy}`, W - M, 9);
  y -= 30;
  text(`Generated by OceanX Procure. Please quote ${po.number} on your invoice and delivery note.`, M, 7.5, font, rgb(0.45, 0.48, 0.55));
  return { bytes: await doc.save(), filename: `${po.number}.pdf` };
}
