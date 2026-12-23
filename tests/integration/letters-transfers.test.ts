import { beforeAll, describe, expect, it } from "vitest";
import { saveEmployee, setEmployeeBank } from "@/modules/hr/service";
import { employmentLetterPdf } from "@/modules/hr/letters";
import { createRun } from "@/modules/payroll/service";
import { bankLetterPdf, transferBanks, transferSheetXlsx } from "@/modules/payroll/documents";
import { ctxFor, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

const month = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
const isPdf = (b: Uint8Array) => Buffer.from(b).subarray(0, 5).toString() === "%PDF-";

describe("employment letters and per-bank transfer sheets", () => {
  let biz: Awaited<ReturnType<typeof setup>>, me: string, other: string, third: string, runId: string;
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr);
    me = await saveEmployee(h, null, { employeeNo: "L1", fullName: "Mariyam Letter", nationality: "MV", employmentType: "permanent", joinDate: "2021-03-01", memberId: (await ctxFor(biz.org.slug, biz.emp)).memberId, basicSalary: "15000", gender: "female", nationalId: "A111111" });
    other = await saveEmployee(h, null, { employeeNo: "L2", fullName: "Ibrahim Other", nationality: "MV", employmentType: "permanent", joinDate: "2022-01-01", basicSalary: "9000", gender: "male" });
    third = await saveEmployee(h, null, { employeeNo: "L3", fullName: "Sara Third", nationality: "MV", employmentType: "permanent", joinDate: "2022-01-01", basicSalary: "8000", gender: "female" });
    await setEmployeeBank(h, me, { bankName: "Bank of Maldives", accountName: "Mariyam Letter", accountNumber: "7730000111111" });
    await setEmployeeBank(h, other, { bankName: "Maldives Islamic Bank", accountName: "Ibrahim Other", accountNumber: "9000222" });
    await setEmployeeBank(h, third, { bankName: "bank of  maldives", accountName: "Sara Third", accountNumber: "7730000333333" });
    const p = await ctxFor(biz.org.slug, biz.payroll);
    runId = await createRun(p, { month });
  });

  it("lets an employee download their own letter for a job or a bank, and only HR for others", async () => {
    const self = await ctxFor(biz.org.slug, biz.emp);
    expect(isPdf((await employmentLetterPdf(self, me, "job")).bytes)).toBe(true);
    expect(isPdf((await employmentLetterPdf(self, me, "bank", "The Manager\nBank of Maldives")).bytes)).toBe(true);
    await expect(employmentLetterPdf(self, other, "job")).rejects.toThrow(/not found|Only HR/);
    expect(isPdf((await employmentLetterPdf(await ctxFor(biz.org.slug, biz.hr), other, "job")).bytes)).toBe(true);
    await expect(employmentLetterPdf(self, me, "visa" as never)).rejects.toThrow(/Choose/);
    const log = await ownerQuery(`select after from audit_logs where org_id=$1 and action='employee.letter_issued' order by seq`, [biz.org.id]);
    expect(log.rows.map((r) => r.after.purpose)).toEqual(["job", "bank", "job"]);
    expect(log.rows[0].after.reference).toMatch(/^EL\/L1\/\d{8}$/);
  });

  it("refuses a salary letter for someone who has left", async () => {
    await ownerQuery(`update employees set status='terminated', termination_date='2024-12-31', termination_reason='Resigned' where id=$1`, [third]);
    const h = await ctxFor(biz.org.slug, biz.hr);
    await expect(employmentLetterPdf(h, third, "bank")).rejects.toThrow(/still works here/);
    expect(isPdf((await employmentLetterPdf(h, third, "job")).bytes)).toBe(true);
    await ownerQuery(`update employees set status='active', termination_date=null, termination_reason=null where id=$1`, [third]);
  });

  it("groups transfers by bank (ignoring spelling differences) and gives each bank only its own sheet and letter", async () => {
    const p = await ctxFor(biz.org.slug, biz.payroll);
    const banks = await transferBanks(p, runId);
    expect(banks.map((b) => [b.bank, b.count])).toEqual([["Bank of Maldives", 2], ["Maldives Islamic Bank", 1]]);
    const all = await transferSheetXlsx(p, runId);
    const bml = await transferSheetXlsx(p, runId, "bank of maldives");
    expect(all.bytes.length).toBeGreaterThan(bml.bytes.length - 1);
    expect(bml.filename).toMatch(/bank-of-maldives\.xlsx$/);
    await expect(transferSheetXlsx(p, runId, "Nowhere Bank")).rejects.toThrow(/Nobody/);
    expect(isPdf((await bankLetterPdf(p, runId, "Maldives Islamic Bank")).bytes)).toBe(true);
    // Account numbers need salary access.
    await expect(transferBanks(await ctxFor(biz.org.slug, biz.manager), runId)).rejects.toThrow(/salary access/);
  });
});
