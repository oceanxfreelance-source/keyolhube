import { beforeAll, describe, expect, it } from "vitest";
import { addDeduction, saveEmployee, setEmployeeBank } from "@/modules/hr/service";
import { cancelRun, createRun, getRun, runAutoPrepare, saveAutoPrepare } from "@/modules/payroll/service";
import { allPayslipsPdf, bankLetterPdf, pensionSchedulePdf, salarySheetPdf } from "@/modules/payroll/documents";
import { saveLetterhead, uploadLetterheadImage } from "@/modules/documents/letterhead";
import { ctxFor, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

const month = (offset: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + offset); return d.toISOString().slice(0, 7); };
// A 1x1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe("recurring deductions, documents on letterhead, automatic payroll", () => {
  let biz: Awaited<ReturnType<typeof setup>>, empId: string;
  beforeAll(async () => {
    biz = await setup("council");
    const h = await ctxFor(biz.org.slug, biz.hr);
    empId = await saveEmployee(h, null, { employeeNo: "C1", fullName: "Aminath Council", nationality: "MV", employmentType: "permanent", joinDate: "2018-01-01", basicSalary: "12000", gender: "female", pensionEnrolled: "on", nationalId: "A123456" });
    await setEmployeeBank(h, empId, { bankName: "Bank of Maldives", accountName: "Aminath Council", accountNumber: "7730000555555" });
    // A loan repaid over two months starting last month: on last month's and this month's payslip only.
    await addDeduction(h, empId, { name: "Staff loan repayment", amount: "1000", startMonth: month(-1), months: "2" });
  });

  it("applies recurring deductions only within their months", async () => {
    const p = await ctxFor(biz.org.slug, biz.payroll);
    const last = await getRun(p, await createRun(p, { month: month(-1) }));
    const slip = last.slips[0]!;
    expect(slip.recurringDeductions).toEqual([{ name: "Staff loan repayment", amount: "1000.00" }]);
    expect(slip.net).toBe("10160.00"); // 12000 − 840 pension − 1000 loan
    const prev = await getRun(p, await createRun(p, { month: month(-2) }));
    expect(prev.slips[0]!.recurringDeductionsTotal).toBe("0.00");
  });

  it("prints the salary sheet, bank letter, pension schedule and payslips as PDFs on the letterhead", async () => {
    const owner = await ctxFor(biz.org.slug, biz.owner);
    await saveLetterhead(owner, { bankLetterTo: "The Manager\nBank of Maldives", debitAccount: "7701-000111-001", letterRefPrefix: "(IUL)438-HR/", approvedTitle: "Council Secretary" });
    await uploadLetterheadImage(owner, "header", new File([PNG], "letterhead.png", { type: "image/png" }));
    await expect(uploadLetterheadImage(owner, "header", new File([Buffer.from("not an image")], "x.png"))).rejects.toThrow(/not allowed/);
    const p = await ctxFor(biz.org.slug, biz.payroll);
    const runId = (await ownerQuery(`select id from payroll_runs where org_id=$1 and period_start=$2`, [biz.org.id, `${month(-1)}-01`])).rows[0].id as string;
    for (const f of [salarySheetPdf, pensionSchedulePdf, allPayslipsPdf, bankLetterPdf]) {
      const r = await f(p, runId);
      expect(Buffer.from(r.bytes).subarray(0, 5).toString()).toBe("%PDF-");
    }
    // The bank letter lists account numbers, so it needs salary access.
    await expect(bankLetterPdf(await ctxFor(biz.org.slug, biz.manager), runId)).rejects.toThrow(/salary access/);
    await expect(salarySheetPdf(await ctxFor(biz.org.slug, biz.emp), runId)).rejects.toThrow(/access/);
    const audit = await ownerQuery(`select count(*)::int n from audit_logs where org_id=$1 and action like 'payroll.%_printed'`, [biz.org.id]);
    expect(audit.rows[0].n).toBeGreaterThanOrEqual(4);
  });

  it("drafts this month's payroll automatically once the day comes, in the name of whoever switched it on", async () => {
    const p = await ctxFor(biz.org.slug, biz.payroll);
    await saveAutoPrepare(p, { day: "1" });
    const results = await runAutoPrepare();
    expect(results.find((r) => r.org === biz.org.id)?.result).toBe("prepared");
    const run = (await ownerQuery(`select status, prepared_by, notes from payroll_runs where org_id=$1 and period_start=$2`, [biz.org.id, `${month(0)}-01`])).rows[0];
    expect(run).toMatchObject({ status: "draft", prepared_by: biz.payroll.id, notes: "Prepared automatically" });
    // Running again does nothing; a cancelled month is not re-created either.
    expect((await runAutoPrepare()).find((r) => r.org === biz.org.id)?.result).toBe("already exists");
    const id = (await ownerQuery(`select id from payroll_runs where org_id=$1 and period_start=$2`, [biz.org.id, `${month(0)}-01`])).rows[0].id as string;
    await cancelRun(await ctxFor(biz.org.slug, biz.manager), id, { reason: "Redo by hand" });
    expect((await runAutoPrepare()).find((r) => r.org === biz.org.id)?.result).toBe("already exists");
    await saveAutoPrepare(p, { day: "" });
    expect((await runAutoPrepare()).find((r) => r.org === biz.org.id)).toBeUndefined();
  });
});
