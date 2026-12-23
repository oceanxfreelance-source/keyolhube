// Payslip PDF (pdf-lib, no external services). Draft payslips carry a watermark.
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import type { OrgContext } from "@/modules/access/context";
import { fmt, m } from "@/lib/money";
import { getPayslip, monthLabel } from "./service";

// The standard PDF fonts only cover Latin-1; other characters are replaced rather than breaking the file.
const safe = (s: string | null | undefined) => (s ?? "").replace(/[–—−]/g, "-").replace(/[•·]/g, (c) => (c === "•" ? "*" : "\u00B7")).replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");

export async function payslipPdf(ctx: OrgContext, id: string) {
  const { slip: s, run } = await getPayslip(ctx, id);
  const [org] = await withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id)));
  const doc = await PDFDocument.create();
  doc.setTitle(`Payslip ${s.employeeNo} ${run.periodStart.slice(0, 7)}`); doc.setProducer("OceanX HR"); doc.setCreator("OceanX HR");
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 48;
  const page = doc.addPage([W, H]);
  let y = H - M;
  const ink = rgb(0.1, 0.12, 0.16), grey = rgb(0.42, 0.45, 0.5);
  const text = (t: string, x: number, size = 10, f: PDFFont = font, color = ink) => page.drawText(safe(t), { x, y, size, font: f, color });
  const right = (t: string, xr: number, size = 10, f: PDFFont = font, color = ink) => page.drawText(safe(t), { x: xr - f.widthOfTextAtSize(safe(t), size), y, size, font: f, color });
  const cur = ctx.org.baseCurrency;
  if (run.status === "draft" || run.status === "cancelled") page.drawText(run.status === "cancelled" ? "CANCELLED" : "DRAFT - NOT FINAL", { x: 110, y: 330, size: 54, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.16, rotate: { type: "degrees" as never, angle: 35 } as never });

  text(ctx.org.name, M, 16, bold); right("PAYSLIP", W - M, 16, bold); y -= 18;
  text(org?.address ?? " ", M, 9, font, grey); right(monthLabel(run.periodStart), W - M, 11, bold); y -= 13;
  text(org?.registrationNo ? `Reg. no. ${org.registrationNo}` : " ", M, 9, font, grey); right(run.runNo, W - M, 9, font, grey); y -= 28;

  page.drawRectangle({ x: M - 6, y: y - 58, width: W - 2 * M + 12, height: 72, color: rgb(0.95, 0.96, 0.98) });
  const info: [string, string][] = [["Employee", `${s.fullName} (${s.employeeNo})`], ["Job title", s.jobTitle ?? "-"], ["Department", s.department ?? "-"], ["Nationality", s.nationality === "MV" ? "Maldivian" : s.nationality],
    ["Days paid", `${s.paidDays} of ${s.calendarDays}`], ["Bank account", s.bankAccountHint ?? "Not recorded"]];
  for (let i = 0; i < info.length; i += 2) {
    text(info[i]![0], M, 8.5, font, grey); text(info[i]![1], M + 70, 9.5, bold);
    if (info[i + 1]) { text(info[i + 1]![0], W / 2 + 10, 8.5, font, grey); text(info[i + 1]![1], W / 2 + 80, 9.5, bold); }
    y -= 20;
  }
  y -= 18;

  const colW = (W - 2 * M - 20) / 2, xL = M, xR = M + colW + 20;
  const earn: [string, string][] = [["Basic pay", s.basicPay], ...s.allowances.filter((a) => m(a.amount).gt(0)).map((a) => [a.name, a.amount] as [string, string])];
  if (m(s.overtimePay).gt(0)) earn.push([`Overtime (${Number(s.overtimeHours)}h + ${Number(s.overtimeHolidayHours)}h holiday)`, s.overtimePay]);
  if (m(s.otherEarnings).gt(0)) earn.push([s.otherEarningsNote ?? "Other earnings", s.otherEarnings]);
  if (m(s.unpaidDeduction).gt(0)) earn.push([`Unpaid days (${Number(s.unpaidLeaveDays) + Number(s.absentDays)})`, `-${s.unpaidDeduction}`]);
  const ded: [string, string][] = [];
  if (m(s.pensionEmployee).gt(0)) ded.push(["Pension (MRPS, employee)", s.pensionEmployee]);
  if (m(s.taxDeduction).gt(0)) ded.push(["Income tax", s.taxDeduction]);
  if (m(s.otherDeductions).gt(0)) ded.push([s.otherDeductionsNote ?? "Other deductions", s.otherDeductions]);

  const head = (label: string, x: number) => { page.drawRectangle({ x: x - 4, y: y - 5, width: colW + 8, height: 19, color: rgb(0.06, 0.15, 0.27) }); page.drawText(label, { x, y, size: 9.5, font: bold, color: rgb(1, 1, 1) }); };
  head("EARNINGS", xL); head("DEDUCTIONS", xR); y -= 22;
  const top = y;
  for (const [l, v] of earn) { text(l.slice(0, 48), xL, 9.5); right(fmt(v), xL + colW, 9.5); y -= 15; }
  const yL = y; y = top;
  if (ded.length === 0) { text("None", xR, 9.5, font, grey); y -= 15; }
  for (const [l, v] of ded) { text(l.slice(0, 48), xR, 9.5); right(fmt(v), xR + colW, 9.5); y -= 15; }
  y = Math.min(y, yL) - 6;
  page.drawLine({ start: { x: M - 4, y: y + 8 }, end: { x: W - M + 4, y: y + 8 }, thickness: 0.6, color: rgb(0.8, 0.82, 0.86) });
  text("Gross pay", xL, 10, bold); right(fmt(s.gross), xL + colW, 10, bold); text("Total deductions", xR, 10, bold); right(fmt(s.totalDeductions), xR + colW, 10, bold); y -= 34;

  page.drawRectangle({ x: M - 6, y: y - 12, width: W - 2 * M + 12, height: 36, color: rgb(0.9, 0.97, 0.96) });
  text("NET PAY", M + 4, 12, bold); right(fmt(s.net, cur), W - M - 4, 15, bold); y -= 46;

  text("Employer contributions (not deducted from pay)", M, 9, bold, grey); y -= 14;
  text(`Pension (MRPS, employer): ${fmt(s.pensionEmployer, cur)}   ·   Pensionable pay: ${fmt(s.pensionablePay, cur)}`, M, 9, font, grey); y -= 28;
  const status = run.status === "paid" ? `Paid${run.paidAt ? ` on ${run.paidAt.toISOString().slice(0, 10)}` : ""}` : run.status === "approved" ? `Approved${run.approvedAt ? ` on ${run.approvedAt.toISOString().slice(0, 10)}` : ""}` : run.status === "draft" ? "Draft: not final" : "Cancelled";
  text(`Status: ${status}`, M, 8.5, font, grey);
  y = M; text("Generated by OceanX HR. This payslip was calculated from approved records; keep it for your files.", M, 7.5, font, grey);
  return { bytes: await doc.save(), filename: `payslip-${s.employeeNo}-${run.periodStart.slice(0, 7)}.pdf` };
}
