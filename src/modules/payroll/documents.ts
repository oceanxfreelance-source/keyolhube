// Official payroll documents, printed on the organisation's letterhead and ready to sign:
// salary sheet, letter to the bank, pension contribution schedule, payslips.
// Drafts carry a "DRAFT" watermark; nothing here needs Excel or copying into a letter.
import { inArray } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { add, fmt, m } from "@/lib/money";
import { unseal } from "@/lib/sealed";
import { parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { amountInWords, GREY, INK, letterheadDoc, letterheadTx, LINE, NAVY, type Sheet } from "@/modules/documents/letterhead";
import { getPayslip, getRun, monthLabel } from "./service";
import { rgb } from "pdf-lib";

const dateStr = (d: Date | null | undefined, tz: string) => d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: tz }).format(d) : "";
const mark = (status: string) => (status === "draft" ? "DRAFT - NOT APPROVED" : status === "cancelled" ? "CANCELLED" : null);

/** Signature blocks: title, signing line, name, date. */
function signatures(s: Sheet, blocks: { title: string; name: string | null; date: string }[]) {
  s.ensure(80);
  s.y -= 34;
  const colW = (s.W - 2 * s.M) / blocks.length;
  blocks.forEach((b, i) => {
    const x = s.M + i * colW;
    s.page.drawLine({ start: { x, y: s.y + 14 }, end: { x: x + colW - 30, y: s.y + 14 }, thickness: 0.6, color: INK });
    s.text(b.title, x, 8.5, s.bold, GREY);
  });
  s.y -= 13;
  blocks.forEach((b, i) => s.text(b.name ?? "", s.M + i * colW, 9.5, s.bold));
  s.y -= 12;
  blocks.forEach((b, i) => s.text(b.date ? `Date: ${b.date}` : "Date:", s.M + i * colW, 8.5, s.font, GREY));
  s.y -= 10;
}

type Col = { h: string; w: number; right?: boolean; v: (i: number) => string; total?: string };
function table(s: Sheet, cols: Col[], rows: number, size = 8) {
  const totalW = cols.reduce((t, c) => t + c.w, 0), scale = (s.W - 2 * s.M) / totalW;
  const xs: number[] = []; let x = s.M; for (const c of cols) { xs.push(x); x += c.w * scale; }
  const head = () => {
    s.page.drawRectangle({ x: s.M - 3, y: s.y - 5, width: s.W - 2 * s.M + 6, height: 17, color: NAVY });
    cols.forEach((c, i) => c.right ? s.page.drawText(c.h, { x: xs[i]! + c.w * scale - 4 - s.bold.widthOfTextAtSize(c.h, size), y: s.y, size, font: s.bold, color: rgb(1, 1, 1) })
      : s.page.drawText(c.h, { x: xs[i]! + 2, y: s.y, size, font: s.bold, color: rgb(1, 1, 1) }));
    s.y -= 17;
  };
  head();
  for (let r = 0; r < rows; r++) {
    if (s.ensure(16)) head();
    if (r % 2) s.page.drawRectangle({ x: s.M - 3, y: s.y - 4, width: s.W - 2 * s.M + 6, height: 14, color: rgb(0.965, 0.97, 0.98) });
    cols.forEach((c, i) => { const v = c.v(r); const maxChars = Math.floor((c.w * scale) / (size * 0.5)); const t = v.length > maxChars ? v.slice(0, maxChars - 1) + "." : v;
      if (c.right) s.right(t, xs[i]! + c.w * scale - 4, size); else s.text(t, xs[i]! + 2, size); });
    s.y -= 14;
  }
  if (cols.some((c) => c.total !== undefined)) {
    s.ensure(18);
    s.page.drawLine({ start: { x: s.M - 3, y: s.y + 10 }, end: { x: s.W - s.M + 3, y: s.y + 10 }, thickness: 0.8, color: INK });
    cols.forEach((c, i) => { if (c.total !== undefined) { if (c.right) s.right(c.total, xs[i]! + c.w * scale - 4, size, s.bold); else s.text(c.total, xs[i]! + 2, size, s.bold); } });
    s.y -= 18;
  }
}

async function load(ctx: OrgContext, id: string) {
  const d = await getRun(ctx, parse(uuid, id));
  if (d.run.status === "cancelled") throw new NotFoundError("This payroll was cancelled.");
  const extra = await withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const l = await letterheadTx(tx);
    const ids = d.slips.map((x) => x.employeeId);
    const emps = ids.length ? await tx.select({ id: schema.employees.id, nid: schema.employees.nationalId, pp: schema.employees.passportNo, enc: schema.employees.bankDetailsEnc }).from(schema.employees).where(inArray(schema.employees.id, ids)) : [];
    return { l, emps: new Map(emps.map((e) => [e.id, e])) };
  });
  return { ...d, ...extra };
}
async function logged(ctx: OrgContext, runId: string, kind: string) {
  await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `payroll.${kind}_printed`, subjectType: "payroll_run", subjectId: runId, ...ctx.request }));
}

export async function salarySheetPdf(ctx: OrgContext, id: string) {
  const d = await load(ctx, id);
  const { run, slips } = d, tz = ctx.org.timeZone, month = monthLabel(run.periodStart);
  const s = await letterheadDoc(ctx, { title: `Salary sheet ${month}`, landscape: true, watermark: mark(run.status) });
  s.center(`SALARY SHEET - ${month.toUpperCase()}`, 13); s.y -= 15;
  s.text(`Reference: ${d.l.letterRefPrefix ?? ""}${run.runNo}`, s.M, 8.5, s.font, GREY); s.right(`Currency: ${ctx.org.baseCurrency}   ·   ${slips.length} employees`, s.W - s.M, 8.5, s.font, GREY); s.y -= 18;
  const n = (v: string) => fmt(v);
  table(s, [
    { h: "#", w: 18, v: (i) => String(i + 1) },
    { h: "Name", w: 120, v: (i) => slips[i]!.fullName, total: "TOTAL" },
    { h: "ID / Passport", w: 62, v: (i) => { const e = d.emps.get(slips[i]!.employeeId); return e?.nid ?? e?.pp ?? ""; } },
    { h: "Designation", w: 92, v: (i) => slips[i]!.jobTitle ?? "" },
    { h: "Days", w: 32, right: true, v: (i) => `${slips[i]!.paidDays}/${slips[i]!.calendarDays}` },
    { h: "Basic", w: 56, right: true, v: (i) => n(slips[i]!.basicPay), total: n(add(...slips.map((x) => x.basicPay))) },
    { h: "Allowances", w: 56, right: true, v: (i) => n(slips[i]!.allowancesTotal), total: n(add(...slips.map((x) => x.allowancesTotal))) },
    { h: "Overtime", w: 50, right: true, v: (i) => n(slips[i]!.overtimePay), total: n(add(...slips.map((x) => x.overtimePay))) },
    { h: "Other pay", w: 50, right: true, v: (i) => n(slips[i]!.otherEarnings), total: n(add(...slips.map((x) => x.otherEarnings))) },
    { h: "Unpaid", w: 48, right: true, v: (i) => n(slips[i]!.unpaidDeduction), total: n(add(...slips.map((x) => x.unpaidDeduction))) },
    { h: "Gross", w: 60, right: true, v: (i) => n(slips[i]!.gross), total: n(run.gross) },
    { h: "Pension", w: 50, right: true, v: (i) => n(slips[i]!.pensionEmployee), total: n(run.pensionEmployee) },
    { h: "Other ded.", w: 54, right: true, v: (i) => n(add(slips[i]!.taxDeduction, slips[i]!.otherDeductions, slips[i]!.recurringDeductionsTotal)), total: n(add(...slips.map((x) => add(x.taxDeduction, x.otherDeductions, x.recurringDeductionsTotal)))) },
    { h: "Net pay", w: 62, right: true, v: (i) => n(slips[i]!.net), total: n(run.net) },
  ], slips.length, 7.5);
  s.ensure(30);
  s.text(`Net pay in words: ${amountInWords(run.net)} only.`, s.M, 8.5, s.font); s.y -= 12;
  s.text(`Employer pension contribution (not deducted from pay): ${fmt(run.pensionEmployer, ctx.org.baseCurrency)}`, s.M, 8.5, s.font, GREY); s.y -= 4;
  signatures(s, [
    { title: d.l.preparedTitle, name: d.preparedBy, date: dateStr(run.createdAt, tz) },
    { title: d.l.approvedTitle, name: d.approvedBy, date: dateStr(run.approvedAt, tz) },
  ]);
  await logged(ctx, run.id, "salary_sheet");
  return { bytes: await s.doc.save(), filename: `salary-sheet-${run.periodStart.slice(0, 7)}.pdf` };
}

export async function bankLetterPdf(ctx: OrgContext, id: string) {
  if (!can(ctx, "hr.salary")) throw new ForbiddenError("The bank letter shows account numbers, so it needs salary access.");
  const d = await load(ctx, id);
  const { run, slips } = d, tz = ctx.org.timeZone, month = monthLabel(run.periodStart);
  const paid = slips.filter((x) => m(x.net).gt(0));
  const bank = (eid: string) => { const e = d.emps.get(eid); return e?.enc ? JSON.parse(unseal(e.enc)) as { bankName: string; accountName: string; accountNumber: string } : null; };
  const s = await letterheadDoc(ctx, { title: `Salary transfer ${month}`, watermark: mark(run.status) });
  s.text(`Ref: ${d.l.letterRefPrefix ?? ""}${run.runNo}`, s.M, 9.5); s.right(dateStr(run.approvedAt ?? new Date(), tz), s.W - s.M, 9.5); s.y -= 26;
  for (const line of (d.l.bankLetterTo || "The Manager\nBank of Maldives\nMalé, Republic of Maldives").split(/\r?\n/)) { s.text(line, s.M, 10); s.y -= 13; }
  s.y -= 12;
  s.text(`Subject: Salary transfer for ${month}`, s.M, 10.5, s.bold); s.y -= 20;
  const body = `Please debit our account${d.l.debitAccount ? ` no. ${d.l.debitAccount}` : ""} with ${fmt(add(...paid.map((x) => x.net)), ctx.org.baseCurrency)} (${amountInWords(add(...paid.map((x) => x.net)))} only) and credit the salaries of the ${paid.length} employees listed below to their accounts for the month of ${month}.`;
  const words = body.split(" "); let line = "";
  for (const w of words) { const t = line ? `${line} ${w}` : w; if (s.font.widthOfTextAtSize(t, 10) > s.W - 2 * s.M) { s.text(line, s.M, 10); s.y -= 14; line = w; } else line = t; }
  s.text(line, s.M, 10); s.y -= 22;
  table(s, [
    { h: "#", w: 22, v: (i) => String(i + 1) },
    { h: "Employee", w: 150, v: (i) => paid[i]!.fullName, total: "TOTAL" },
    { h: "Bank", w: 110, v: (i) => bank(paid[i]!.employeeId)?.bankName ?? "MISSING" },
    { h: "Account number", w: 110, v: (i) => bank(paid[i]!.employeeId)?.accountNumber ?? "MISSING" },
    { h: `Amount (${ctx.org.baseCurrency})`, w: 85, right: true, v: (i) => fmt(paid[i]!.net), total: fmt(add(...paid.map((x) => x.net))) },
  ], paid.length, 8.5);
  s.y -= 6; s.text("Thank you for your assistance.", s.M, 10); s.y -= 4;
  signatures(s, [{ title: d.l.approvedTitle, name: d.approvedBy, date: dateStr(run.approvedAt, tz) }, { title: "Authorised signatory", name: null, date: "" }]);
  await logged(ctx, run.id, "bank_letter");
  return { bytes: await s.doc.save(), filename: `bank-letter-${run.periodStart.slice(0, 7)}.pdf` };
}

export async function pensionSchedulePdf(ctx: OrgContext, id: string) {
  const d = await load(ctx, id);
  const { run } = d, tz = ctx.org.timeZone, month = monthLabel(run.periodStart);
  const rows = d.slips.filter((x) => x.pensionEnrolled);
  const s = await letterheadDoc(ctx, { title: `Pension contributions ${month}`, watermark: mark(run.status) });
  s.center(`PENSION CONTRIBUTION SCHEDULE - ${month.toUpperCase()}`, 12); s.y -= 14;
  s.center("Maldives Retirement Pension Scheme", 9, s.font); s.y -= 22;
  table(s, [
    { h: "#", w: 20, v: (i) => String(i + 1) },
    { h: "Name", w: 130, v: (i) => rows[i]!.fullName, total: "TOTAL" },
    { h: "ID / Passport", w: 75, v: (i) => { const e = d.emps.get(rows[i]!.employeeId); return e?.nid ?? e?.pp ?? ""; } },
    { h: "Pensionable pay", w: 70, right: true, v: (i) => fmt(rows[i]!.pensionablePay), total: fmt(add(...rows.map((x) => x.pensionablePay))) },
    { h: "Employee", w: 60, right: true, v: (i) => fmt(rows[i]!.pensionEmployee), total: fmt(add(...rows.map((x) => x.pensionEmployee))) },
    { h: "Employer", w: 60, right: true, v: (i) => fmt(rows[i]!.pensionEmployer), total: fmt(add(...rows.map((x) => x.pensionEmployer))) },
    { h: "Total", w: 65, right: true, v: (i) => fmt(add(rows[i]!.pensionEmployee, rows[i]!.pensionEmployer)), total: fmt(add(...rows.map((x) => add(x.pensionEmployee, x.pensionEmployer)))) },
  ], rows.length, 8.5);
  signatures(s, [{ title: d.l.preparedTitle, name: d.preparedBy, date: dateStr(run.createdAt, tz) }, { title: d.l.approvedTitle, name: d.approvedBy, date: dateStr(run.approvedAt, tz) }]);
  await logged(ctx, run.id, "pension_schedule");
  return { bytes: await s.doc.save(), filename: `pension-${run.periodStart.slice(0, 7)}.pdf` };
}

type Slip = Awaited<ReturnType<typeof getPayslip>>["slip"];
function drawPayslip(s: Sheet, ctx: OrgContext, x: Slip, run: { periodStart: string; runNo: string; status: string; paidAt: Date | null; approvedAt: Date | null }) {
  const cur = ctx.org.baseCurrency;
  s.center(`PAYSLIP - ${monthLabel(run.periodStart).toUpperCase()}`, 13); s.y -= 22;
  s.page.drawRectangle({ x: s.M - 6, y: s.y - 50, width: s.W - 2 * s.M + 12, height: 64, color: rgb(0.95, 0.96, 0.98) });
  const info: [string, string][] = [["Employee", `${x.fullName} (${x.employeeNo})`], ["Designation", x.jobTitle ?? "-"], ["Department", x.department ?? "-"], ["Nationality", x.nationality === "MV" ? "Maldivian" : x.nationality], ["Days paid", `${x.paidDays} of ${x.calendarDays}`], ["Bank account", x.bankAccountHint ?? "Not recorded"]];
  for (let i = 0; i < info.length; i += 2) {
    s.text(info[i]![0], s.M, 8.5, s.font, GREY); s.text(info[i]![1], s.M + 72, 9.5, s.bold);
    if (info[i + 1]) { s.text(info[i + 1]![0], s.W / 2 + 10, 8.5, s.font, GREY); s.text(info[i + 1]![1], s.W / 2 + 82, 9.5, s.bold); }
    s.y -= 19;
  }
  s.y -= 16;
  const colW = (s.W - 2 * s.M - 20) / 2, xL = s.M, xR = s.M + colW + 20;
  const earn: [string, string][] = [["Basic pay", x.basicPay], ...x.allowances.filter((a) => m(a.amount).gt(0)).map((a) => [a.name, a.amount] as [string, string])];
  if (m(x.overtimePay).gt(0)) earn.push([`Overtime (${Number(x.overtimeHours)}h + ${Number(x.overtimeHolidayHours)}h holiday)`, x.overtimePay]);
  if (m(x.otherEarnings).gt(0)) earn.push([x.otherEarningsNote ?? "Other earnings", x.otherEarnings]);
  if (m(x.unpaidDeduction).gt(0)) earn.push([`Unpaid days (${Number(x.unpaidLeaveDays) + Number(x.absentDays)})`, `-${x.unpaidDeduction}`]);
  const ded: [string, string][] = [];
  if (m(x.pensionEmployee).gt(0)) ded.push(["Pension (MRPS, employee)", x.pensionEmployee]);
  for (const r of x.recurringDeductions ?? []) ded.push([r.name, r.amount]);
  if (m(x.taxDeduction).gt(0)) ded.push(["Income tax", x.taxDeduction]);
  if (m(x.otherDeductions).gt(0)) ded.push([x.otherDeductionsNote ?? "Other deductions", x.otherDeductions]);
  const head = (label: string, xx: number) => { s.page.drawRectangle({ x: xx - 4, y: s.y - 5, width: colW + 8, height: 18, color: NAVY }); s.page.drawText(label, { x: xx, y: s.y, size: 9, font: s.bold, color: rgb(1, 1, 1) }); };
  head("EARNINGS", xL); head("DEDUCTIONS", xR); s.y -= 20;
  const top = s.y;
  for (const [l, v] of earn) { s.text(l.slice(0, 46), xL, 9); s.right(fmt(v), xL + colW, 9); s.y -= 14; }
  const yL = s.y; s.y = top;
  if (!ded.length) { s.text("None", xR, 9, s.font, GREY); s.y -= 14; }
  for (const [l, v] of ded) { s.text(l.slice(0, 46), xR, 9); s.right(fmt(v), xR + colW, 9); s.y -= 14; }
  s.y = Math.min(s.y, yL) - 4;
  s.page.drawLine({ start: { x: s.M - 4, y: s.y + 8 }, end: { x: s.W - s.M + 4, y: s.y + 8 }, thickness: 0.6, color: LINE });
  s.text("Gross pay", xL, 9.5, s.bold); s.right(fmt(x.gross), xL + colW, 9.5, s.bold); s.text("Total deductions", xR, 9.5, s.bold); s.right(fmt(x.totalDeductions), xR + colW, 9.5, s.bold); s.y -= 30;
  s.page.drawRectangle({ x: s.M - 6, y: s.y - 12, width: s.W - 2 * s.M + 12, height: 34, color: rgb(0.9, 0.97, 0.96) });
  s.text("NET PAY", s.M + 4, 12, s.bold); s.right(fmt(x.net, cur), s.W - s.M - 4, 14, s.bold); s.y -= 26;
  s.text(`${amountInWords(x.net)} only`, s.M + 4, 8.5, s.font, GREY); s.y -= 22;
  s.text(`Employer pension contribution (not deducted): ${fmt(x.pensionEmployer, cur)}   ·   Pensionable pay: ${fmt(x.pensionablePay, cur)}`, s.M, 8.5, s.font, GREY); s.y -= 14;
  const st = run.status === "paid" ? `Paid${run.paidAt ? ` on ${run.paidAt.toISOString().slice(0, 10)}` : ""}` : run.status === "approved" ? "Approved" : run.status === "draft" ? "Draft: not final" : "Cancelled";
  s.text(`${run.runNo}  ·  ${st}`, s.M, 8.5, s.font, GREY);
}

export async function payslipPdf(ctx: OrgContext, id: string) {
  const { slip, run } = await getPayslip(ctx, id);
  const s = await letterheadDoc(ctx, { title: `Payslip ${slip.employeeNo} ${run.periodStart.slice(0, 7)}`, watermark: mark(run.status) });
  drawPayslip(s, ctx, slip, run);
  return { bytes: await s.doc.save(), filename: `payslip-${slip.employeeNo}-${run.periodStart.slice(0, 7)}.pdf` };
}

/** Every payslip of a payroll, one per page, for printing. */
export async function allPayslipsPdf(ctx: OrgContext, id: string) {
  const d = await load(ctx, id);
  const s = await letterheadDoc(ctx, { title: `Payslips ${monthLabel(d.run.periodStart)}`, watermark: mark(d.run.status) });
  d.slips.forEach((x, i) => { if (i) s.newPage(); drawPayslip(s, ctx, x, d.run); });
  await logged(ctx, d.run.id, "payslips");
  return { bytes: await s.doc.save(), filename: `payslips-${d.run.periodStart.slice(0, 7)}.pdf` };
}
