// Quote, tax invoice, credit note and customer statement PDFs (pdf-lib, no external services).
// A GST-registered seller's invoice is titled "TAX INVOICE" and shows both TINs and tax per rate.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import type { OrgContext } from "@/modules/access/context";
import { fmt } from "@/lib/money";
import { customerStatement, getDoc, SALES_STATUS_LABEL } from "./service";
import { taxSummary } from "./tax";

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
const ink = rgb(0.1, 0.12, 0.16), muted = rgb(0.45, 0.48, 0.55);

async function setup(ctx: OrgContext, title: string) {
  const data = await withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [org] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    const [st] = await tx.select().from(schema.organisationSettings);
    return { org: org!, st: st! };
  });
  const doc = await PDFDocument.create();
  doc.setTitle(title); doc.setProducer("OceanX"); doc.setCreator("OceanX");
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 48;
  const s = { doc, font, bold, W, H, M, page: doc.addPage([W, H]) as PDFPage, y: H - M, ...data };
  return s;
}
type S = Awaited<ReturnType<typeof setup>>;
const text = (s: S, t: string, x: number, size = 10, f?: PDFFont, color = ink) => s.page.drawText(safe(t), { x, y: s.y, size, font: f ?? s.font, color });
const right = (s: S, t: string, xr: number, size = 10, f?: PDFFont, color = ink) => { const ff = f ?? s.font; s.page.drawText(safe(t), { x: xr - ff.widthOfTextAtSize(safe(t), size), y: s.y, size, font: ff, color }); };

function letterhead(s: S, title: string, number: string, rows: [string, string][]) {
  const { org, st, W, M } = s;
  text(s, org.name, M, 16, s.bold); right(s, title, W - M, 16, s.bold); s.y -= 20;
  const left = [org.address ?? "", st.gstRegistered && org.taxTin ? `TIN: ${org.taxTin}` : org.registrationNo ? `Reg. no. ${org.registrationNo}` : "", [org.phone, org.email].filter(Boolean).join(" · ")].filter(Boolean).flatMap((l) => wrap(l, s.font, 9, W / 2 - M));
  const r: [string, string][] = [["Number", number], ...rows];
  const n = Math.max(left.length, r.length);
  for (let i = 0; i < n; i++) {
    if (left[i]) text(s, left[i]!, M, 9, s.font, muted);
    if (r[i]) { right(s, `${r[i]![0]}: `, W - M - 110, 9, s.font, muted); right(s, r[i]![1], W - M, 9, s.bold); }
    s.y -= 13;
  }
  s.y -= 12;
}

function billTo(s: S, label: string, c: { name: string; legalName: string | null; address: string | null; tin: string | null; email: string | null; phone: string | null }) {
  text(s, label, s.M, 9, s.bold, muted); s.y -= 13;
  for (const l of [c.legalName || c.name, c.address ?? "", c.tin ? `TIN: ${c.tin}` : "", [c.email, c.phone].filter(Boolean).join(" · ")].filter(Boolean).flatMap((x) => wrap(x, s.font, 9.5, 280))) { text(s, l, s.M, 9.5); s.y -= 12.5; }
  s.y -= 14;
}

export async function salesDocPdf(ctx: OrgContext, id: string) {
  const d = await getDoc(ctx, id);
  const { doc, lines, customer } = d;
  const s = await setup(ctx, `${doc.kind} ${doc.number ?? "draft"}`);
  const { W, M } = s;
  const gst = s.st.gstRegistered;
  const title = doc.kind === "quote" ? "QUOTATION" : doc.kind === "credit_note" ? (gst ? "TAX CREDIT NOTE" : "CREDIT NOTE") : gst ? "TAX INVOICE" : "INVOICE";
  const draft = doc.status === "draft" && doc.kind !== "quote", isVoid = doc.status === "void";
  const mark = () => { if (draft || isVoid) s.page.drawText(isVoid ? "VOID" : "DRAFT - NOT VALID", { x: 90, y: 330, size: 54, font: s.bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.16, rotate: { type: "degrees" as never, angle: 35 } as never }); };
  mark();
  const rows: [string, string][] = [["Date", doc.issueDate]];
  if (doc.kind === "invoice" && doc.dueDate) rows.push(["Due", doc.dueDate]);
  if (doc.kind === "quote" && doc.validUntil) rows.push(["Valid until", doc.validUntil]);
  if (doc.reference) rows.push([doc.kind === "credit_note" ? "Invoice" : "Your ref", doc.reference]);
  letterhead(s, title, doc.number ?? "DRAFT", rows);
  billTo(s, doc.kind === "quote" ? "Prepared for" : "Bill to", customer);

  const c = { no: M, desc: M + 20, qty: 330, price: 410, tax: 470, amt: W - M };
  const header = () => {
    s.page.drawRectangle({ x: M - 4, y: s.y - 4, width: W - 2 * M + 8, height: 18, color: rgb(0.94, 0.95, 0.97) });
    text(s, "#", c.no, 9, s.bold); text(s, "Description", c.desc, 9, s.bold); right(s, "Qty", c.qty, 9, s.bold); right(s, "Price", c.price, 9, s.bold); text(s, "Tax", c.tax - 18, 9, s.bold); right(s, `Amount (${doc.currency})`, c.amt, 9, s.bold);
    s.y -= 20;
  };
  header();
  for (const l of lines) {
    const desc = wrap(l.description + (Number(l.discountPct) ? ` (less ${Number(l.discountPct)}%)` : ""), s.font, 9, c.qty - c.desc - 40);
    if (s.y - desc.length * 12 < 190) { s.page = s.doc.addPage([W, s.H]); s.y = s.H - M; mark(); header(); }
    text(s, String(l.lineNo), c.no, 9); right(s, `${Number(l.quantity)} ${l.unit}`, c.qty, 9); right(s, fmt(l.unitPrice), c.price, 9);
    text(s, l.taxCode === "NONE" ? "-" : `${Number(l.taxRate)}%`, c.tax - 18, 9); right(s, fmt(l.net), c.amt, 9);
    for (const x of desc) { text(s, x, c.desc, 9); s.y -= 12; }
    s.y -= 4;
  }
  s.page.drawLine({ start: { x: 300, y: s.y + 4 }, end: { x: W - M, y: s.y + 4 }, thickness: 0.5, color: rgb(0.7, 0.7, 0.75) });
  s.y -= 10;
  const sum = taxSummary(lines.map((l) => ({ taxCode: l.taxCode, taxRate: l.taxRate, net: l.net, tax: l.tax })));
  const totals: [string, string, boolean][] = [["Subtotal", doc.subtotal, false], ...sum.filter((x) => x.taxCode !== "NONE").map((x) => [`${x.taxCode} ${Number(x.taxRate)}% on ${fmt(x.net)}`, x.tax, false] as [string, string, boolean]), [`Total (${doc.currency})`, doc.total!, true]];
  if (doc.kind === "invoice" && doc.status !== "draft") {
    if (Number(doc.paidAmount)) totals.push(["Paid", `-${doc.paidAmount}`, false]);
    if (Number(doc.creditedAmount)) totals.push(["Credited", `-${doc.creditedAmount}`, false]);
    if (Number(doc.paidAmount) || Number(doc.creditedAmount)) totals.push(["Balance due", ["issued", "partially_paid"].includes(doc.status) ? d.outstanding : "0", true]);
  }
  for (const [k, v, b] of totals) { right(s, k, 470, 9.5, b ? s.bold : s.font); right(s, fmt(v), W - M, 9.5, b ? s.bold : s.font); s.y -= 14; }
  s.y -= 14;
  const foot = [doc.notes, s.st.invoiceFooter].filter(Boolean).join("\n\n");
  if (foot) for (const l of wrap(foot, s.font, 8.5, W - 2 * M)) { if (s.y < 60) { s.page = s.doc.addPage([W, s.H]); s.y = s.H - M; } text(s, l, M, 8.5); s.y -= 11; }
  s.y = Math.min(s.y - 16, 70);
  text(s, `${title} ${doc.number ?? "(draft)"} · ${SALES_STATUS_LABEL[doc.status]} · Generated by OceanX`, M, 7.5, s.font, muted);
  return { bytes: await s.doc.save(), filename: `${doc.number ?? "draft"}.pdf` };
}

export async function statementPdf(ctx: OrgContext, customerId: string, range: { from: string; to: string }) {
  const st = await customerStatement(ctx, customerId, range);
  const s = await setup(ctx, `Statement ${st.customer.code}`);
  const { W, M } = s;
  letterhead(s, "STATEMENT", st.customer.code, [["From", st.from], ["To", st.to]]);
  billTo(s, "Customer", st.customer);
  const c = { date: M, type: M + 62, ref: M + 135, deb: 380, cred: 460, bal: W - M };
  const header = () => {
    s.page.drawRectangle({ x: M - 4, y: s.y - 4, width: W - 2 * M + 8, height: 18, color: rgb(0.94, 0.95, 0.97) });
    text(s, "Date", c.date, 9, s.bold); text(s, "Type", c.type, 9, s.bold); text(s, "Reference", c.ref, 9, s.bold); right(s, "Charges", c.deb, 9, s.bold); right(s, "Paid / credit", c.cred, 9, s.bold); right(s, "Balance", c.bal, 9, s.bold);
    s.y -= 20;
  };
  header();
  text(s, "Opening balance", c.type, 9, s.font, muted); right(s, fmt(st.opening), c.bal, 9); s.y -= 14;
  for (const l of st.lines) {
    if (s.y < 90) { s.page = s.doc.addPage([W, s.H]); s.y = s.H - M; header(); }
    text(s, l.date, c.date, 9); text(s, l.type, c.type, 9); text(s, l.ref, c.ref, 9); right(s, l.debit ? fmt(l.debit) : "", c.deb, 9); right(s, l.credit ? fmt(l.credit) : "", c.cred, 9); right(s, fmt(l.balance), c.bal, 9);
    s.y -= 14;
  }
  s.y -= 6;
  right(s, `Balance due (${ctx.org.baseCurrency})`, c.cred, 10, s.bold); right(s, fmt(st.closing), c.bal, 10, s.bold);
  s.y -= 30;
  if (s.st.invoiceFooter) for (const l of wrap(s.st.invoiceFooter, s.font, 8.5, W - 2 * M)) { text(s, l, M, 8.5); s.y -= 11; }
  return { bytes: await s.doc.save(), filename: `Statement-${st.customer.code}-${st.to}.pdf` };
}
