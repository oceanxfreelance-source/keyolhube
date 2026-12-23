import { beforeAll, describe, expect, it } from "vitest";
import { saveEmployee, addAllowance, setEmployeeBank } from "@/modules/hr/service";
import { setAttendance } from "@/modules/attendance/service";
import { adjustPayslip, approveRun, cancelRun, createRun, getPayslip, getRun, markRunPaid, myPayslips, payrollFile, recalculateRun } from "@/modules/payroll/service";
import { ctxFor, expectDbError, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
const month = d.toISOString().slice(0, 7);
// A working day (Sunday–Thursday) in that month.
const workday = (() => { for (let i = 1; i <= 28; i++) { const x = new Date(`${month}-${String(i).padStart(2, "0")}T00:00:00Z`); if (x.getUTCDay() >= 0 && x.getUTCDay() <= 4) return x.toISOString().slice(0, 10); } return `${month}-02`; })();

describe("payroll and attendance", () => {
  let biz: Awaited<ReturnType<typeof setup>>, staffId: string, expatId: string, runId: string;
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr), staffCtx = await ctxFor(biz.org.slug, biz.emp);
    staffId = await saveEmployee(h, null, { employeeNo: "E1", fullName: "Mariyam Local", nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", memberId: staffCtx.memberId, basicSalary: "20800", gender: "female", pensionEnrolled: "on" });
    expatId = await saveEmployee(h, null, { employeeNo: "E2", fullName: "Ravi Expat", nationality: "IN", employmentType: "contract", contractEnd: "2030-01-01", joinDate: "2021-05-01", basicSalary: "10000", gender: "male", pensionEnrolled: "" });
    await addAllowance(h, staffId, { name: "Island allowance", amount: "1000", pensionable: "on" });
    await setEmployeeBank(h, staffId, { bankName: "Bank of Maldives", accountName: "Mariyam Local", accountNumber: "7730000999999" });
    await setAttendance(await ctxFor(biz.org.slug, biz.payroll), { employeeId: staffId, workDate: workday, status: "present", checkIn: "08:00", checkOut: "20:00", overtimeHours: "4" });
  });

  it("prepares payslips from employee records and attendance", async () => {
    runId = await createRun(await ctxFor(biz.org.slug, biz.payroll), { month });
    const { run, slips } = await getRun(await ctxFor(biz.org.slug, biz.payroll), runId);
    expect(run.status).toBe("draft");
    const local = slips.find((s) => s.employeeNo === "E1")!, expat = slips.find((s) => s.employeeNo === "E2")!;
    expect(local.overtimePay).toBe("500.00"); // 20800/208 = 100/h × 4 × 1.25
    expect(local.gross).toBe("22300.00");
    expect(local.pensionEmployee).toBe("1526.00"); // 7% of 21800
    expect(local.net).toBe("20774.00");
    expect([expat.pensionEmployee, expat.net]).toEqual(["0.00", "10000.00"]);
    expect(run.net).toBe("30774.00");
    await expect(createRun(await ctxFor(biz.org.slug, biz.payroll), { month })).rejects.toThrow(/already a payroll/);
  });

  it("keeps employees out of draft payslips and other people's payslips", async () => {
    const staff = await ctxFor(biz.org.slug, biz.emp);
    expect(await myPayslips(staff)).toEqual([]);
    const { slips } = await getRun(await ctxFor(biz.org.slug, biz.payroll), runId);
    await expect(getPayslip(staff, slips.find((s) => s.employeeNo === "E1")!.id)).rejects.toThrow(/not found/i);
    await expect(getRun(staff, runId)).rejects.toThrow(/access/);
  });

  it("adjusts a draft payslip, needs a note, and keeps adjustments on recalculation", async () => {
    const p = await ctxFor(biz.org.slug, biz.payroll);
    const slip = (await getRun(p, runId)).slips.find((s) => s.employeeNo === "E2")!;
    await expect(adjustPayslip(p, slip.id, { otherEarnings: "750" })).rejects.toThrow(/what the other earnings/);
    await adjustPayslip(p, slip.id, { otherEarnings: "750", otherEarningsNote: "Service charge", taxDeduction: "100" });
    const local = (await getRun(p, runId)).slips.find((s) => s.employeeNo === "E1")!;
    await adjustPayslip(p, local.id, { otherEarnings: "", taxDeduction: "" });
    expect((await getRun(p, runId)).slips.find((s) => s.employeeNo === "E1")!.overtimePay).toBe("500.00"); // overtime kept when not sent
    await recalculateRun(p, runId);
    const again = (await getRun(p, runId)).slips.find((s) => s.employeeNo === "E2")!;
    expect([again.otherEarnings, again.taxDeduction, again.net]).toEqual(["750.00", "100.00", "10650.00"]);
    await expect(adjustPayslip(p, slip.id, { otherDeductions: "20000", otherDeductionsNote: "Advance" })).rejects.toThrow(/more than the pay/);
  });

  it("refuses self-approval in the app and in the database, then a second person approves", async () => {
    const owner = await ctxFor(biz.org.slug, biz.owner);
    const otherMonth = new Date(`${month}-01T00:00:00Z`); otherMonth.setUTCMonth(otherMonth.getUTCMonth() - 1);
    const ownRun = await createRun(owner, { month: otherMonth.toISOString().slice(0, 7) });
    await expect(approveRun(owner, ownRun)).rejects.toThrow(/someone else/);
    await expectDbError(ownerQuery(`update payroll_runs set status='approved', approved_by=prepared_by, approved_at=now() where id=$1`, [ownRun]), /prepared/i);
    await cancelRun(owner, ownRun, { reason: "Test run" });
    await expect(approveRun(await ctxFor(biz.org.slug, biz.payroll), runId)).rejects.toThrow(/permission/i);
    await approveRun(await ctxFor(biz.org.slug, biz.manager), runId);
    expect((await getRun(owner, runId)).run.approvedBy).toBeTruthy();
  });

  it("freezes payslips and attendance once approved, and shows the employee their payslip", async () => {
    const { slips } = await getRun(await ctxFor(biz.org.slug, biz.payroll), runId);
    await expectDbError(ownerQuery(`update payslips set net = net + 1 where run_id=$1`, [runId]), /cannot change/i);
    await expect(setAttendance(await ctxFor(biz.org.slug, biz.payroll), { employeeId: staffId, workDate: workday, status: "absent" })).rejects.toThrow(/locked|approved/i);
    const staff = await ctxFor(biz.org.slug, biz.emp);
    const mine = await myPayslips(staff);
    expect(mine?.map((s) => s.net)).toEqual(["20774.00"]);
    expect((await getPayslip(staff, mine![0]!.id)).slip.fullName).toBe("Mariyam Local");
    expect(slips.length).toBe(2);
  });

  it("produces bank and pension files and records payment", async () => {
    const p = await ctxFor(biz.org.slug, biz.payroll);
    const bank = await payrollFile(p, runId, "bank");
    expect(bank.body).toContain("7730000999999");
    expect(bank.missingBank).toBe(true); // Ravi has no bank details yet
    const pension = await payrollFile(p, runId, "pension");
    expect(pension.body).toContain("Mariyam Local"); expect(pension.body).not.toContain("Ravi Expat");
    await expect(payrollFile(await ctxFor(biz.org.slug, biz.manager), runId, "bank")).rejects.toThrow(/salary access/);
    await markRunPaid(await ctxFor(biz.org.slug, biz.manager), runId, { reference: "BML-0001" });
    const { run } = await getRun(p, runId);
    expect([run.status, run.paymentReference]).toEqual(["paid", "BML-0001"]);
    await expectDbError(ownerQuery(`delete from payroll_runs where id=$1`, [runId]), /cannot be deleted|delete/i);
    void expatId;
  });
});
