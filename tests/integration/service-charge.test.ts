import { beforeAll, describe, expect, it } from "vitest";
import { saveEmployee } from "@/modules/hr/service";
import { setAttendance } from "@/modules/attendance/service";
import { approveServiceCharge, cancelServiceCharge, getServiceCharge, prepareServiceCharge, serviceChargePdf } from "@/modules/payroll/service-charge";
import { approveRun, createRun, getRun } from "@/modules/payroll/service";
import { ctxFor, expectDbError, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

describe("service charge", () => {
  let biz: Awaited<ReturnType<typeof setup>>, staff: string, sup: string, none: string, trainee: string;
  const month = "2026-11";
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr);
    const base = { nationality: "MV", employmentType: "permanent", joinDate: "2024-01-01", basicSalary: "10000", pensionEnrolled: "on", gender: "male" };
    staff = await saveEmployee(h, null, { ...base, employeeNo: "W1", fullName: "Waiter One", memberId: (await ctxFor(biz.org.slug, biz.emp)).memberId });
    sup = await saveEmployee(h, null, { ...base, employeeNo: "W2", fullName: "Head Waiter", serviceChargePoints: "1.5" });
    none = await saveEmployee(h, null, { ...base, employeeNo: "W3", fullName: "General Manager", serviceChargePoints: "0" });
    trainee = await saveEmployee(h, null, { ...base, employeeNo: "W4", fullName: "New Trainee", joinDate: "2026-10-01", probationEnd: "2027-01-01" });
    // Attendance: the waiter 10 days, the head waiter 10, the trainee 4.
    const days = ["01", "02", "03", "04", "05", "08", "09", "10", "11", "12"];
    for (const d of days) {
      await setAttendance(h, { employeeId: staff, workDate: `${month}-${d}`, status: "present" });
      await setAttendance(h, { employeeId: sup, workDate: `${month}-${d}`, status: "present" });
      await setAttendance(h, { employeeId: none, workDate: `${month}-${d}`, status: "present" });
    }
    for (const d of days.slice(0, 4)) await setAttendance(h, { employeeId: trainee, workDate: `${month}-${d}`, status: "present" });
  });

  it("shares by days worked and points, leaving out 0 points and probation", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    await prepareServiceCharge(h, { month, amount: "10000", basis: "attendance", weighting: "points", excludeProbation: "on", minDays: "0" });
    const { month: x, shares } = await getServiceCharge(h, month);
    const by = Object.fromEntries(shares.map((s) => [s.employeeId, s]));
    expect([by[staff]!.amount, by[sup]!.amount]).toEqual(["4000.00", "6000.00"]); // 10 x 1 vs 10 x 1.5
    expect(by[none]!.excludedReason).toMatch(/Not eligible/);
    expect(by[trainee]!.excludedReason).toMatch(/probation/);
    expect([x!.distributed, x!.people]).toEqual(["10000.00", 2]);
    // Redo while a draft: equal weighting, trainee included.
    await prepareServiceCharge(h, { month, amount: "12000", basis: "attendance", weighting: "equal", minDays: "0" });
    const again = await getServiceCharge(h, month);
    const t = Object.fromEntries(again.shares.map((s) => [s.employeeId, s.amount]));
    expect([t[staff], t[sup], t[trainee]]).toEqual(["5000.00", "5000.00", "2000.00"]); // 10 : 10 : 4
    expect(again.month!.id).toBe(x!.id);
  });

  it("needs a second person, then locks, notifies, and pays on the payslip (not pensionable)", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr), mgr = await ctxFor(biz.org.slug, biz.manager), p = await ctxFor(biz.org.slug, biz.payroll);
    const { month: x } = await getServiceCharge(h, month);
    await expect(approveServiceCharge(h, x!.id)).rejects.toThrow();
    await approveServiceCharge(mgr, x!.id);
    await expectDbError(ownerQuery("update service_charge_shares set amount = amount + 1 where month_id = $1", [x!.id]), /cannot change/);
    await expectDbError(ownerQuery("update service_charge_months set amount = amount + 1 where id = $1", [x!.id]), /locked/);
    await expect(prepareServiceCharge(h, { month, amount: "1", basis: "employed", weighting: "equal" })).rejects.toThrow(/approved/);
    expect((await ownerQuery("select body from notifications where user_id=$1 and type='service_charge.approved'", [biz.emp.id])).rows[0].body).toContain("5,000.00");
    const runId = await createRun(p, { month });
    const { slips } = await getRun(p, runId);
    const w = slips.find((s) => s.employeeNo === "W1")!;
    expect(w.serviceCharge).toBe("5000.00");
    expect(w.gross).toBe("15000.00");
    expect(w.pensionablePay).toBe("10000.00");
    expect(w.pensionEmployee).toBe("700.00");
    expect(slips.find((s) => s.employeeNo === "W3")!.serviceCharge).toBe("0.00");
    const pdf = await serviceChargePdf(h, month);
    expect(Buffer.from(pdf.bytes).subarray(0, 4).toString()).toBe("%PDF");
    // Once payroll is approved, the service charge is final.
    await approveRun(mgr, runId);
    await expect(cancelServiceCharge(mgr, x!.id, { reason: "Too late" })).rejects.toThrow(/final/);
  });

  it("refuses people without payroll rights", async () => {
    await expect(prepareServiceCharge(await ctxFor(biz.org.slug, biz.emp), { month: "2026-10", amount: "100", basis: "employed", weighting: "equal" })).rejects.toThrow();
    await expect(getServiceCharge(await ctxFor(biz.org.slug, biz.emp), month)).rejects.toThrow();
  });
});
