import { beforeAll, describe, expect, it } from "vitest";
import { xlsx } from "@/lib/xlsx";
import { readCsv, readXlsx } from "@/lib/xlsx-read";
import { commitImport, importTemplate, previewImport } from "@/modules/hr/import";
import { ctxFor, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

describe("import employees from Excel or CSV", () => {
  let biz: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { biz = await setup("business"); });
  const csv = (s: string) => Buffer.from(s.trim().split("\n").map((l) => l.trim()).join("\r\n"));

  it("reads back what the writer produces, and the template is recognised", async () => {
    const t = importTemplate();
    const rows = readXlsx(t.bytes);
    expect(rows[0]![0]).toBe("Employee no *");
    expect(rows.length).toBe(4);
    // The template has only a hint row and examples, which are skipped.
    await expect(previewImport(await ctxFor(biz.org.slug, biz.hr), t.bytes)).rejects.toThrow(/no employees under it/);
    expect(readCsv('a,"b, c","say ""hi"""\n1,2,3')).toEqual([["a", "b, c", 'say "hi"'], ["1", "2", "3"]]);
  });

  it("imports an export with other systems' column names, creating departments and supervisors", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    // An .xlsx with real Excel dates (serial numbers), a title row above the header, and an unknown column.
    const file = xlsx("Staff", ["Staff list December"], [
      ["Emp No", "Name", "Designation", "Dept", "Nationality", "DOJ", "Supervisor", "Basic", "ID Card No", "Bank", "Account No", "Shoe size"],
      ["R-001", "Mariyam Shifa", "Front Office Manager", "Front Office", "Maldivian", 44927, "", "18,000.00", "A111222", "Bank of Maldives", "7730000111222", "38"],
      ["R-002", "Arjun Nair", "Receptionist", "Front Office", "Indian", "15/03/2024", "R-001", "MVR 9500", "", "", "", "42"],
      ["R-003", "Ahmed Rasheed", "Chef", "Kitchen", "MV", "1 Feb 2022", "", "15000", "A333444", "", "", ""],
    ]);
    const p = await previewImport(h, file);
    expect(p.issues).toEqual([]);
    expect(p.rows.map((r) => [r.employeeNo, r.joinDate])).toEqual([["R-001", "2023-01-01"], ["R-002", "2024-03-15"], ["R-003", "2022-02-01"]]);
    expect(p.newDepartments).toEqual(["Front Office", "Kitchen"]);
    expect(p.ignoredColumns).toEqual(["Shoe size"]);
    expect(p.withBank).toBe(1);
    // Checking saved nothing.
    expect((await ownerQuery("select count(*)::int n from employees where org_id=$1", [biz.org.id])).rows[0].n).toBe(0);
    expect(await commitImport(h, file)).toEqual({ imported: 3, departments: 2 });
    const saved = (await ownerQuery(`select e.employee_no, e.nationality, e.basic_salary, e.pension_enrolled, e.job_title, d.name dept, m.employee_no sup, e.bank_account_hint, e.bank_details_enc is not null sealed
      from employees e left join departments d on d.id=e.department_id left join employees m on m.id=e.manager_id where e.org_id=$1 order by e.employee_no`, [biz.org.id])).rows;
    expect(saved.map((r) => [r.employee_no, r.nationality, r.basic_salary, r.pension_enrolled, r.dept, r.sup])).toEqual([
      ["R-001", "MV", "18000.00", true, "Front Office", null], ["R-002", "IN", "9500.00", false, "Front Office", "R-001"], ["R-003", "MV", "15000.00", true, "Kitchen", null]]);
    expect([saved[0].bank_account_hint, saved[0].sealed]).toEqual(["••••1222", true]);
    const log = (await ownerQuery(`select action from audit_logs where org_id=$1 and action='employees.imported'`, [biz.org.id])).rows;
    expect(log.length).toBe(1);
  });

  it("lists every problem by row and column, and imports nothing", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    const bad = csv(`
      Employee no,Full name,Nationality,Join date,Supervisor employee no,Gender,Email
      R-010,Good Person,Sri Lankan,01/06/2025,R-001,Female,
      R-001,Already There,Maldivian,01/06/2025,,,
      R-011,Bad Date,Maldivian,31/02/2025,,,
      R-012,,Martian,01/06/2025,R-999,Other,not-an-email
      R-010,Twice,Maldivian,01/06/2025,,,`);
    const p = await previewImport(h, bad);
    const by = (row: number) => p.issues.filter((i) => i.row === row).map((i) => i.column).sort();
    expect(by(2)).toEqual(["Employee no"]); // R-010 twice
    expect(by(3)).toEqual(["Employee no"]); // R-001 exists
    expect(by(4)).toEqual(["Join date"]);
    expect(by(5)).toEqual(["Email", "Full name", "Gender", "Nationality", "Supervisor employee no"]);
    expect(p.rows.filter((r) => r.ok)).toEqual([]);
    await expect(commitImport(h, bad)).rejects.toThrow(/problem/);
    expect((await ownerQuery("select count(*)::int n from employees where org_id=$1", [biz.org.id])).rows[0].n).toBe(3);
  });

  it("refuses people without HR rights, missing columns, and files that are not spreadsheets", async () => {
    const good = csv(`Employee no,Full name,Nationality,Join date\nR-020,Someone,MV,01/01/2025`);
    await expect(previewImport(await ctxFor(biz.org.slug, biz.emp), good)).rejects.toThrow();
    // Payroll officers can see salaries but cannot add employees.
    await expect(previewImport(await ctxFor(biz.org.slug, biz.payroll), good)).rejects.toThrow();
    const h = await ctxFor(biz.org.slug, biz.hr);
    const p = await previewImport(h, csv(`Employee no,Full name\nR-021,No Dates`));
    expect(p.missingColumns).toEqual(["Nationality", "Join date"]);
    await expect(commitImport(h, csv(`Employee no,Full name\nR-021,No Dates`))).rejects.toThrow(/Missing columns/);
    await expect(previewImport(h, Buffer.from("PK\u0003\u0004garbage"))).rejects.toThrow(/Could not read/);
    await expect(previewImport(h, csv("hello,world\n1,2"))).rejects.toThrow(/No header row/);
  });
});
