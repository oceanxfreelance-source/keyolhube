// Employment letters on the organisation's letterhead, for two purposes:
// - "job": confirms employment (position, department, dates) for applying for another job or a visa.
//   No salary.
// - "bank": confirms employment and the current monthly salary, and the account it is paid into, for
//   a loan, credit card or account application.
// Employees download their own; HR can issue them for anyone. Every letter is logged with its reference.
import { withTenant } from "@/db";
import { ValidationError } from "@/lib/errors";
import { add, fmt } from "@/lib/money";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { amountInWords, GREY, letterheadDoc, letterheadTx, safe, signatures, type Sheet } from "@/modules/documents/letterhead";
import { EMPLOYMENT_TYPE_LABEL, employmentLetterFacts, todayIn } from "./service";

export const LETTER_PURPOSE_LABEL = { job: "Applying for a job (no salary shown)", bank: "Bank application (shows salary)" } as const;
export type LetterPurpose = keyof typeof LETTER_PURPOSE_LABEL;

export const longDate = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

export function paragraph(s: Sheet, text: string, size = 10.5, gap = 10) {
  const words = safe(text).split(/\s+/); let line = "";
  const width = s.W - 2 * s.M;
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (s.font.widthOfTextAtSize(t, size) > width) { s.ensure(16); s.text(line, s.M, size); s.y -= size * 1.5; line = w; } else line = t;
  }
  if (line) { s.ensure(16); s.text(line, s.M, size); s.y -= size * 1.5; }
  s.y -= gap;
}

export async function employmentLetterPdf(ctx: OrgContext, employeeId: string, purpose: LetterPurpose, addressedTo?: string | null) {
  if (purpose !== "job" && purpose !== "bank") throw new ValidationError("Choose what the letter is for.");
  const to = (addressedTo ?? "").replace(/\r/g, "").trim().slice(0, 200);
  const f = await employmentLetterFacts(ctx, employeeId, purpose === "bank");
  const { e } = f;
  const left = e.status === "terminated";
  if (purpose === "bank" && left) throw new ValidationError("A salary letter for a bank can only be issued to someone who still works here.");
  const today = todayIn(ctx.org.timeZone);
  const l = await withTenant(ctx.org.id, ctx.user.id, (tx) => letterheadTx(tx));
  const ref = `${l.letterRefPrefix ?? ""}EL/${e.employeeNo}/${today.replace(/-/g, "")}`;
  const s = await letterheadDoc(ctx, { title: `Employment letter ${e.employeeNo}` });
  s.text(`Ref: ${ref}`, s.M, 9.5); s.right(longDate(today), s.W - s.M, 9.5); s.y -= 28;
  if (to) { for (const line of to.split("\n")) { s.text(line, s.M, 10.5); s.y -= 14; } s.y -= 10; }
  else { s.text("TO WHOM IT MAY CONCERN", s.M, 10.5, s.bold); s.y -= 26; }
  s.text(purpose === "bank" ? "Subject: Salary and employment confirmation" : "Subject: Employment confirmation", s.M, 11, s.bold); s.y -= 24;

  const id = e.nationalId ? `National ID card no. ${e.nationalId}` : e.passportNo ? `passport no. ${e.passportNo}` : null;
  const who = `${e.fullName}${id ? `, holder of ${id},` : ""}`;
  const role = `${e.jobTitle ? `as ${e.jobTitle}` : "as a member of staff"}${f.department ? ` in the ${f.department} department` : ""}`;
  const basis = e.employmentType === "contract" && e.contractEnd ? `on a fixed-term contract ending on ${longDate(e.contractEnd)}` : `on a ${EMPLOYMENT_TYPE_LABEL[e.employmentType].toLowerCase()} basis`;
  if (left) paragraph(s, `This is to certify that ${who} was employed with ${ctx.org.name} ${role} from ${longDate(e.joinDate)} to ${longDate(e.terminationDate ?? today)}.`);
  else paragraph(s, `This is to certify that ${who} has been employed with ${ctx.org.name} since ${longDate(e.joinDate)}, ${role}, ${basis}.`);
  if (!left && e.status === "on_notice" && e.terminationDate) paragraph(s, `The employment will end on ${longDate(e.terminationDate)}.`);

  if (purpose === "bank") {
    paragraph(s, "The employee's current monthly salary is as follows:", 10.5, 4);
    const rows: [string, string][] = [["Basic salary", e.basicSalary], ...f.allowances.map((a) => [a.name, a.amount] as [string, string])];
    const total = add(...rows.map((r) => r[1]));
    for (const [k, v] of rows) { s.text(k, s.M + 20, 10.5); s.right(fmt(v, ctx.org.baseCurrency), s.M + 330, 10.5); s.y -= 16; }
    s.page.drawLine({ start: { x: s.M + 20, y: s.y + 11 }, end: { x: s.M + 330, y: s.y + 11 }, thickness: 0.6, color: GREY });
    s.text("Total monthly salary", s.M + 20, 10.5, s.bold); s.right(fmt(total, ctx.org.baseCurrency), s.M + 330, 10.5, s.bold); s.y -= 16;
    s.text(`(${amountInWords(total)} only)`, s.M + 20, 9, s.font, GREY); s.y -= 22;
    if (f.bank) paragraph(s, `The salary is paid monthly into account no. ${f.bank.accountNumber} held in the name of ${f.bank.accountName} at ${f.bank.bankName}.`);
    paragraph(s, `Statutory deductions such as the employee's pension contribution are made from the amounts above. This letter is issued at the employee's request for a bank application, and does not make ${ctx.org.name} a guarantor of any facility granted.`);
  } else {
    paragraph(s, `This letter is issued at the employee's request${left ? "" : " for the purpose of applying for employment"}. It is not a reference and does not state salary.`);
  }
  paragraph(s, "For any verification, please contact us using the details on this letterhead and quote the reference number above.", 10, 4);
  signatures(s, [{ title: l.approvedTitle, name: null, date: "" }]);
  s.text("Official stamp", s.M + (s.W - 2 * s.M) * 0.6, 8.5, s.font, GREY);

  await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.letter_issued", subjectType: "employee", subjectId: e.id,
    after: { reference: ref, purpose, addressedTo: to || null, self: f.isMe }, ...ctx.request }));
  return { bytes: await s.doc.save(), filename: `employment-letter-${purpose}-${e.employeeNo}.pdf`, reference: ref };
}
