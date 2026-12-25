// Import employees from an Excel (.xlsx) or CSV file, so a company can move in from spreadsheets or
// another HR system in one go. Two steps: check (nothing is saved, every problem is listed by row and
// column) and import (all rows in one transaction: everything is saved, or nothing is).
import "server-only";
import { eq, inArray } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { seal } from "@/lib/sealed";
import { excelDate, readSheet } from "@/lib/xlsx-read";
import { xlsx } from "@/lib/xlsx";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { bankSchema, employeeSchema } from "./service";

const E = schema.employees;
export const MAX_IMPORT_ROWS = 1000;

type Kind = "text" | "date" | "nationality" | "gender" | "type" | "yesno" | "money";
// Column key, header in the template, other headers we recognise (lower case), value kind.
const COLUMNS: { key: string; header: string; aliases: string[]; kind: Kind; required?: boolean; salary?: boolean; hint: string }[] = [
  { key: "employeeNo", header: "Employee no", aliases: ["emp no", "employee number", "employee id", "staff id", "staff no", "id no", "code"], kind: "text", required: true, hint: "Unique, e.g. EMP001" },
  { key: "fullName", header: "Full name", aliases: ["name", "employee name", "staff name"], kind: "text", required: true, hint: "" },
  { key: "gender", header: "Gender", aliases: ["sex"], kind: "gender", hint: "Male or Female" },
  { key: "dateOfBirth", header: "Date of birth", aliases: ["dob", "birth date"], kind: "date", hint: "DD/MM/YYYY" },
  { key: "nationality", header: "Nationality", aliases: ["country", "citizenship"], kind: "nationality", required: true, hint: "Maldivian, Indian, MV, IN…" },
  { key: "nationalId", header: "National ID", aliases: ["id card", "id card no", "nid", "national id no"], kind: "text", hint: "Maldivians" },
  { key: "passportNo", header: "Passport no", aliases: ["passport", "passport number"], kind: "text", hint: "Expatriates" },
  { key: "passportExpiry", header: "Passport expiry", aliases: ["passport expiry date"], kind: "date", hint: "DD/MM/YYYY" },
  { key: "workPermitNo", header: "Work permit no", aliases: ["work permit", "wp no", "permit no"], kind: "text", hint: "" },
  { key: "workPermitExpiry", header: "Work permit expiry", aliases: ["wp expiry", "permit expiry"], kind: "date", hint: "DD/MM/YYYY" },
  { key: "visaExpiry", header: "Visa expiry", aliases: ["visa expiry date"], kind: "date", hint: "DD/MM/YYYY" },
  { key: "email", header: "Email", aliases: ["e-mail", "email address"], kind: "text", hint: "" },
  { key: "phone", header: "Phone", aliases: ["mobile", "phone no", "contact no", "contact number"], kind: "text", hint: "" },
  { key: "department", header: "Department", aliases: ["dept", "division"], kind: "text", hint: "Created if new" },
  { key: "jobTitle", header: "Job title", aliases: ["designation", "position", "title"], kind: "text", hint: "" },
  { key: "supervisorNo", header: "Supervisor employee no", aliases: ["supervisor", "manager employee no", "reports to", "supervisor no"], kind: "text", hint: "Employee no of their supervisor" },
  { key: "employmentType", header: "Employment type", aliases: ["type", "contract type", "employment"], kind: "type", hint: "Permanent, Contract, Part time, Intern, Casual" },
  { key: "joinDate", header: "Join date", aliases: ["date joined", "joining date", "date of joining", "start date", "doj"], kind: "date", required: true, hint: "DD/MM/YYYY" },
  { key: "probationEnd", header: "Probation end", aliases: ["probation end date"], kind: "date", hint: "DD/MM/YYYY" },
  { key: "contractEnd", header: "Contract end", aliases: ["contract end date", "contract expiry"], kind: "date", hint: "DD/MM/YYYY" },
  { key: "basicSalary", header: "Basic salary", aliases: ["basic", "salary", "basic pay"], kind: "money", salary: true, hint: "Monthly, e.g. 12000" },
  { key: "pensionEnrolled", header: "Pension", aliases: ["pension enrolled", "pension (yes/no)"], kind: "yesno", salary: true, hint: "Yes or No" },
  { key: "bankName", header: "Bank name", aliases: ["bank"], kind: "text", salary: true, hint: "e.g. Bank of Maldives" },
  { key: "accountName", header: "Account name", aliases: ["bank account name"], kind: "text", salary: true, hint: "" },
  { key: "accountNumber", header: "Account number", aliases: ["account no", "bank account", "bank account no", "account"], kind: "text", salary: true, hint: "" },
];

const COUNTRIES: Record<string, string> = {
  maldivian: "MV", maldives: "MV", indian: "IN", india: "IN", "sri lankan": "LK", "sri lanka": "LK", srilankan: "LK", bangladeshi: "BD", bangladesh: "BD",
  nepali: "NP", nepalese: "NP", nepal: "NP", filipino: "PH", philippine: "PH", philippines: "PH", pakistani: "PK", pakistan: "PK", indonesian: "ID", indonesia: "ID",
  thai: "TH", thailand: "TH", chinese: "CN", china: "CN", british: "GB", "united kingdom": "GB", uk: "GB", american: "US", "united states": "US", usa: "US",
  australian: "AU", australia: "AU", german: "DE", germany: "DE", italian: "IT", italy: "IT", french: "FR", france: "FR", russian: "RU", russia: "RU",
  malaysian: "MY", malaysia: "MY", egyptian: "EG", egypt: "EG", kenyan: "KE", kenya: "KE", "south african": "ZA", "south africa": "ZA", myanmar: "MM", burmese: "MM",
  vietnamese: "VN", vietnam: "VN", japanese: "JP", japan: "JP", korean: "KR", "south korea": "KR", spanish: "ES", spain: "ES", dutch: "NL", netherlands: "NL",
};
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const norm = (s: string) => s.toLowerCase().replace(/[*:]/g, "").replace(/\s+/g, " ").trim();

function toDate(v: string): string | null {
  if (/^\d{4,5}(\.\d+)?$/.test(v)) { const n = Number(v); if (n > 20000 && n < 80000) return excelDate(n); }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/.exec(v); // Maldives writes day first
  if (m) return iso(fullYear(+m[3]!), +m[2]!, +m[1]!);
  m = /^(\d{1,2})[\s\-/]([A-Za-z]{3,9})[\s\-/,]*(\d{2,4})$/.exec(v);
  if (m) { const mi = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase()); if (mi >= 0) return iso(fullYear(+m[3]!), mi + 1, +m[1]!); }
  m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(v);
  if (m) { const mi = MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase()); if (mi >= 0) return iso(+m[3]!, mi + 1, +m[2]!); }
  return null;
}
const fullYear = (y: number) => (y < 100 ? (y > 50 ? 1900 + y : 2000 + y) : y);
function iso(y: number, mo: number, d: number) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
}

export type ImportIssue = { row: number; column: string; message: string };
export type ImportPreview = {
  rows: { row: number; employeeNo: string; fullName: string; department: string; jobTitle: string; joinDate: string; nationality: string; ok: boolean }[];
  issues: ImportIssue[]; newDepartments: string[]; ignoredColumns: string[]; missingColumns: string[]; withSalary: boolean; withBank: number;
};

type Parsed = { row: number; values: Record<string, unknown>; department: string; supervisorNo: string; bank: { bankName: string; accountName: string; accountNumber: string } | null };

async function analyse(ctx: OrgContext, buf: Buffer) {
  requireFeature(ctx, "hr"); requireWrite(ctx, "hr.manage");
  if (buf.length > 5 * 1048576) throw new ValidationError("The file is too large (maximum 5 MB).");
  let sheet: string[][];
  try { sheet = readSheet(buf); } catch { throw new ValidationError("Could not read this file. Save it as Excel (.xlsx) or CSV and try again."); }
  sheet = sheet.filter((r) => r.some((c) => c !== ""));
  // The header row is the first row that names an employee number and a name.
  const hi = sheet.findIndex((r) => r.some((c) => matchCol(c)?.key === "employeeNo") && r.some((c) => matchCol(c)?.key === "fullName"));
  if (hi < 0) throw new ValidationError("No header row found. The first row should have column names such as “Employee no” and “Full name”. Download the template to see the layout.");
  const header = sheet[hi]!.map((c) => matchCol(c));
  const ignoredColumns = sheet[hi]!.filter((c, i) => c && !header[i]);
  const present = new Set(header.filter(Boolean).map((c) => c!.key));
  const missingColumns = COLUMNS.filter((c) => c.required && !present.has(c.key)).map((c) => c.header);
  const body = sheet.slice(hi + 1).filter((r) => !/^(e\.g\.|example)/i.test(r[0] ?? ""));
  if (body.length === 0) throw new ValidationError("The file has a header row but no employees under it.");
  if (body.length > MAX_IMPORT_ROWS) throw new ValidationError(`Up to ${MAX_IMPORT_ROWS} employees per file. Split the file and import it in parts.`);
  const salaryAllowed = can(ctx, "hr.salary");
  const issues: ImportIssue[] = [];
  const parsed: Parsed[] = [];
  for (const [i, r] of body.entries()) {
    const rowNo = hi + 2 + i; // the row number the person sees in Excel
    const raw: Record<string, string> = {};
    header.forEach((c, ci) => { if (c && r[ci]) raw[c.key] = r[ci]!; });
    const add = (column: string, message: string) => issues.push({ row: rowNo, column, message });
    const v: Record<string, unknown> = {};
    for (const c of COLUMNS) {
      const s = raw[c.key] ?? "";
      if (!s) continue;
      if (c.salary && !salaryAllowed) { add(c.header, "You do not have salary access, so leave salary and bank columns empty."); continue; }
      switch (c.kind) {
        case "date": { const d = toDate(s); if (d) v[c.key] = d; else add(c.header, `“${s}” is not a date. Use DD/MM/YYYY.`); break; }
        case "nationality": { const k = norm(s); const code = /^[a-z]{2}$/.test(k) ? k.toUpperCase() : COUNTRIES[k]; if (code) v[c.key] = code; else add(c.header, `“${s}” is not a nationality we know. Use the 2-letter code, e.g. MV, IN, LK.`); break; }
        case "gender": { const k = norm(s); if (["m", "male"].includes(k)) v[c.key] = "male"; else if (["f", "female"].includes(k)) v[c.key] = "female"; else add(c.header, "Use Male or Female."); break; }
        case "type": { const k = norm(s).replace(/[-_]/g, " "); const t = k.startsWith("perm") ? "permanent" : k.startsWith("contract") || k.startsWith("fixed") ? "contract" : k.startsWith("part") ? "part_time" : k.startsWith("intern") || k.startsWith("trainee") ? "intern" : k.startsWith("casual") || k.startsWith("temp") ? "casual" : null; if (t) v[c.key] = t; else add(c.header, "Use Permanent, Contract, Part time, Intern or Casual."); break; }
        case "yesno": v[c.key] = ["yes", "y", "true", "1"].includes(norm(s)) ? "on" : ""; break;
        case "money": { const n = s.replace(/mvr|rf|usd|\$|,|\s/gi, ""); if (/^\d+(\.\d{1,2})?$/.test(n)) v[c.key] = n; else add(c.header, `“${s}” is not an amount.`); break; }
        default: v[c.key] = s;
      }
    }
    v.employmentType ??= "permanent";
    if (v.nationality && v.nationality !== "MV" && !raw.pensionEnrolled) v.pensionEnrolled = "";
    else if (v.nationality === "MV" && !raw.pensionEnrolled && salaryAllowed) v.pensionEnrolled = "on"; // Maldivians are enrolled by law
    const { department: dept, supervisorNo, bankName, accountName, accountNumber, ...emp } = v as Record<string, string>;
    const res = employeeSchema.safeParse(emp);
    if (!res.success) for (const iss of res.error.issues) {
      const col = COLUMNS.find((c) => c.key === iss.path[0]);
      if (!issues.some((x) => x.row === rowNo && x.column === (col?.header ?? "Row"))) add(col?.header ?? "Row", iss.message);
    }
    let bank: Parsed["bank"] = null;
    if (bankName || accountName || accountNumber) {
      const b = bankSchema.safeParse({ bankName: bankName ?? "", accountName: accountName ?? (v.fullName as string) ?? "", accountNumber: accountNumber ?? "" });
      if (b.success) bank = b.data; else add("Bank", b.error.issues[0]?.message ?? "Fill in bank name and account number together.");
    }
    if (v.joinDate && v.probationEnd && (v.probationEnd as string) < (v.joinDate as string)) add("Probation end", "Before the join date.");
    parsed.push({ row: rowNo, values: res.success ? res.data : emp, department: dept ?? "", supervisorNo: (supervisorNo ?? "").toUpperCase(), bank });
  }
  // Across rows and against what is already saved.
  const nos = parsed.map((p) => String(p.values.employeeNo ?? "").toUpperCase()).filter(Boolean);
  const dup = nos.filter((n, i) => nos.indexOf(n) !== i);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const existing = new Map((await tx.select({ id: E.id, no: E.employeeNo }).from(E)).map((e) => [e.no.toUpperCase(), e.id]));
    const depts = new Map((await tx.select({ id: schema.departments.id, name: schema.departments.name }).from(schema.departments)).map((d) => [norm(d.name), d.id]));
    for (const p of parsed) {
      const no = String(p.values.employeeNo ?? "").toUpperCase();
      if (no && dup.includes(no)) issues.push({ row: p.row, column: "Employee no", message: `${no} appears more than once in the file.` });
      if (no && existing.has(no)) issues.push({ row: p.row, column: "Employee no", message: `${no} already exists in OceanX HR.` });
      if (p.supervisorNo && p.supervisorNo === no) issues.push({ row: p.row, column: "Supervisor employee no", message: "Someone cannot supervise themselves." });
      else if (p.supervisorNo && !nos.includes(p.supervisorNo) && !existing.has(p.supervisorNo)) issues.push({ row: p.row, column: "Supervisor employee no", message: `No employee ${p.supervisorNo} in the file or in OceanX HR.` });
    }
    // Supervisor loops inside the file.
    const sup = new Map(parsed.map((p) => [String(p.values.employeeNo ?? "").toUpperCase(), p.supervisorNo]));
    for (const p of parsed) { let cur = p.supervisorNo; const seen = new Set<string>(); while (cur && sup.has(cur) && !seen.has(cur)) { seen.add(cur); cur = sup.get(cur)!; } if (cur && seen.has(cur) && seen.has(String(p.values.employeeNo).toUpperCase())) issues.push({ row: p.row, column: "Supervisor employee no", message: "Supervisors form a loop." }); }
    const newDepartments = [...new Set(parsed.map((p) => p.department.trim()).filter((d) => d && !depts.has(norm(d))))];
    if (newDepartments.length && !can(ctx, "departments.manage")) for (const p of parsed) if (p.department && !depts.has(norm(p.department))) issues.push({ row: p.row, column: "Department", message: `“${p.department}” does not exist and you cannot create departments.` });
    const bad = new Set(issues.map((x) => x.row));
    const preview: ImportPreview = {
      rows: parsed.map((p) => ({ row: p.row, employeeNo: String(p.values.employeeNo ?? ""), fullName: String(p.values.fullName ?? ""), department: p.department, jobTitle: String(p.values.jobTitle ?? ""), joinDate: String(p.values.joinDate ?? ""), nationality: String(p.values.nationality ?? ""), ok: !bad.has(p.row) })),
      issues: issues.sort((a, b) => a.row - b.row), newDepartments, ignoredColumns, missingColumns,
      withSalary: parsed.some((p) => p.values.basicSalary), withBank: parsed.filter((p) => p.bank).length,
    };
    return { preview, parsed, existing, depts };
  });
}

function matchCol(cell: string) {
  const k = norm(cell);
  if (!k) return null;
  return COLUMNS.find((c) => norm(c.header) === k || c.aliases.includes(k)) ?? null;
}

/** Check a file without saving anything. */
export async function previewImport(ctx: OrgContext, buf: Buffer): Promise<ImportPreview> {
  return (await analyse(ctx, buf)).preview;
}

/** Import every row in one transaction. Refused if any row has a problem. */
export async function commitImport(ctx: OrgContext, buf: Buffer) {
  const { preview, parsed } = await analyse(ctx, buf);
  if (preview.missingColumns.length) throw new ValidationError(`Missing columns: ${preview.missingColumns.join(", ")}.`);
  if (preview.issues.length) throw new ValidationError(`${preview.issues.length} problem(s) in the file. Fix them and check again; nothing was imported.`);
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const depts = new Map((await tx.select({ id: schema.departments.id, name: schema.departments.name, code: schema.departments.code }).from(schema.departments)).map((d) => [norm(d.name), d]));
    const codes = new Set([...depts.values()].map((d) => d.code));
    for (const name of preview.newDepartments) {
      const base = name.replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 6) || "DEPT";
      let code = base, n = 2; while (codes.has(code)) code = `${base}${n++}`;
      codes.add(code);
      const [d] = await tx.insert(schema.departments).values({ orgId: ctx.org.id, code, name: name.slice(0, 120), active: true }).returning();
      depts.set(norm(name), d!);
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "department.created", subjectType: "department", subjectId: d!.id, after: { code, name, via: "import" }, ...ctx.request });
    }
    const ids = new Map<string, string>();
    for (const p of parsed) {
      const { basicSalary, ...rest } = p.values as Record<string, unknown> & { basicSalary?: string };
      const [row] = await tx.insert(E).values({
        ...(rest as Omit<typeof E.$inferInsert, "orgId">), orgId: ctx.org.id, managerId: null, memberId: null,
        departmentId: p.department ? depts.get(norm(p.department))!.id : null,
        basicSalary: (can(ctx, "hr.salary") && basicSalary) || "0", createdBy: ctx.user.id,
        ...(p.bank ? { bankDetailsEnc: seal(JSON.stringify(p.bank)), bankAccountHint: `••••${p.bank.accountNumber.replace(/\W/g, "").slice(-4)}` } : {}),
      }).returning({ id: E.id });
      ids.set(String(p.values.employeeNo).toUpperCase(), row!.id);
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employee.created", subjectType: "employee", subjectId: row!.id, after: { employeeNo: p.values.employeeNo, name: p.values.fullName, via: "import" }, ...ctx.request });
    }
    // Supervisors, once everyone exists.
    const others = parsed.filter((p) => p.supervisorNo && !ids.has(p.supervisorNo)).map((p) => p.supervisorNo);
    const existing = others.length ? new Map((await tx.select({ id: E.id, no: E.employeeNo }).from(E).where(inArray(E.employeeNo, others))).map((e) => [e.no.toUpperCase(), e.id])) : new Map<string, string>();
    for (const p of parsed) if (p.supervisorNo) await tx.update(E).set({ managerId: ids.get(p.supervisorNo) ?? existing.get(p.supervisorNo)! }).where(eq(E.id, ids.get(String(p.values.employeeNo).toUpperCase())!));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "employees.imported", subjectType: "organisation", subjectId: ctx.org.id, after: { employees: parsed.length, newDepartments: preview.newDepartments, withBank: preview.withBank }, ...ctx.request });
    return { imported: parsed.length, departments: preview.newDepartments.length };
  });
}

/** The Excel template: the columns, a hint row, and two example rows that are skipped on import. */
export function importTemplate() {
  const bytes = xlsx("Employees", COLUMNS.map((c) => (c.required ? `${c.header} *` : c.header)), [
    COLUMNS.map((c) => `e.g. ${c.hint}`.replace(/^e\.g\. $/, "e.g.")),
    ["EMP001", "Aishath Ali", "Female", "14/03/1992", "Maldivian", "A123456", "", "", "", "", "", "aishath@example.com", "+960 7771234", "Front Office", "Receptionist", "EMP002", "Permanent", "01/02/2023", "01/05/2023", "", "9500", "Yes", "Bank of Maldives", "Aishath Ali", "7730000123456"],
    ["EMP002", "Ravi Kumar", "Male", "02/11/1988", "Indian", "", "N1234567", "30/06/2029", "WP12345", "15/08/2027", "15/08/2027", "", "+960 9991234", "Front Office", "Front Office Manager", "", "Contract", "15/08/2022", "", "14/08/2027", "14000", "No", "State Bank of India", "Ravi Kumar", "1234567890"],
  ].map((r, i) => (i === 0 ? r : r.map((c, ci) => (ci === 0 ? `example ${c}` : c)))));
  return { bytes, filename: "oceanx-hr-employee-import-template.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
}
