import { beforeAll, describe, expect, it } from "vitest";
import { addAllowance, addDeduction, decideLeave, listLeaveTypes, requestLeave, saveEmployee } from "@/modules/hr/service";
import { addSettlementLine, approveSettlement, cancelSettlement, getSettlement, markSettlementPaid, recalculateSettlement, removeSettlementLine, settlementPdf, startSettlement } from "@/modules/hr/settlement";
import { createRun, getRun } from "@/modules/payroll/service";
import { countLeaveDays } from "@/modules/hr/days";
import { ctxFor, expectDbError, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

describe("final settlement when someone leaves", () => {
  let biz: Awaited<ReturnType<typeof setup>>, leaver: string, other: string, annual: string, wd: number;
  const base = { nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", basicSalary: "15000", pensionEnrolled: "on", gender: "male" };
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr);
    leaver = await saveEmployee(h, null, { ...base, employeeNo: "L1", fullName: "Leaving Person", memberId: (await ctxFor(biz.org.slug, biz.emp)).memberId });
    other = await saveEmployee(h, null, { ...base, employeeNo: "L2", fullName: "Other Leaver" });
    await addAllowance(h, leaver, { name: "Island allowance", amount: "1500", pensionable: "on" });
    await addDeduction(h, leaver, { name: "Staff loan", amount: "1000", startMonth: "2026-11", months: "6" });
    annual = (await listLeaveTypes(h, true)).find((t) => t.code === "ANNUAL")!.id;
    const hol = (await ownerQuery("select holiday_date::text d from public_holidays where org_id=$1 and holiday_date between '2027-01-01' and '2027-01-31'", [biz.org.id])).rows.map((r) => r.d);
    wd = countLeaveDays("2027-01-01", "2027-01-31", hol);
  });

  it("works out last salary, leave, notice, pension and loan balance from the records", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    const id = await startSettlement(h, leaver, { lastWorkingDay: "2027-01-10", reason: "Resigned to study abroad", noticeDaysInLieu: "5" });
    const { settlement: s, emp } = await getSettlement(h, leaver);
    expect([emp.status, emp.terminationDate]).toEqual(["terminated", "2027-01-10"]);
    const by = (code: string) => s!.lines.filter((l) => l.code === code).map((l) => l.amount);
    const daily = 15000 / wd;
    expect(by("salary")).toEqual(["4838.71"]); // 15000 x 10/31
    expect(by("allowance")).toEqual(["483.87"]);
    expect(by("pension")).toEqual(["372.58"]); // 7% of 5322.58
    expect(by("recurring")).toEqual(["1000.00"]); // January instalment
    expect(by("balance")).toEqual(["3000.00"]); // February to April
    expect(s!.lines.find((l) => l.code === "leave")!.label).toContain("(0.5 days)"); // 30 x 10/365 = 0.82 -> 0.5
    expect(by("leave")).toEqual([(Math.round(daily * 0.5 * 100) / 100).toFixed(2)]);
    expect(by("notice")).toEqual([(Math.round(daily * 5 * 100) / 100).toFixed(2)]);
    expect(s!.includesFinalSalary).toBe(true);
    // Extra items.
    await addSettlementLine(h, id, { kind: "earning", label: "End of service gratuity", amount: "2000" });
    await addSettlementLine(h, id, { kind: "deduction", label: "Uniform not returned", amount: "300" });
    await expect(removeSettlementLine(h, id, 0)).rejects.toThrow(/Only lines you added/);
    const after = (await getSettlement(h, leaver)).settlement!;
    const sum = (k: string) => after.lines.filter((l) => l.kind === k).reduce((t, l) => t + Number(l.amount), 0);
    expect(Number(after.totalEarnings)).toBeCloseTo(sum("earning"), 2);
    expect(Number(after.net)).toBeCloseTo(sum("earning") - sum("deduction"), 2);
    // Manual lines survive a recalculation.
    await recalculateSettlement(h, id, { lastWorkingDay: "2027-01-10", noticeDaysInLieu: "5" });
    expect((await getSettlement(h, leaver)).settlement!.lines.filter((l) => !l.auto).length).toBe(2);
    // The employee cannot see it before approval.
    expect((await getSettlement(await ctxFor(biz.org.slug, biz.emp), leaver)).settlement).toBeNull();
  });

  it("is not paid twice: the January payroll leaves them out", async () => {
    const p = await ctxFor(biz.org.slug, biz.payroll);
    const { slips } = await getRun(p, await createRun(p, { month: "2027-01" }));
    expect(slips.map((x) => x.employeeNo)).toEqual(["L2"]);
    // And the other way round: L2 is already in January payroll, so their settlement pays no salary.
    await startSettlement(await ctxFor(biz.org.slug, biz.hr), other, { lastWorkingDay: "2027-01-20", reason: "End of contract" });
    const s2 = (await getSettlement(p, other)).settlement!;
    expect(s2.includesFinalSalary).toBe(false);
    expect(s2.lines.find((l) => l.code === "salary")).toMatchObject({ amount: "0.00", note: expect.stringMatching(/Paid in payroll/) });
    expect(s2.lines.some((l) => l.code === "pension")).toBe(false);
  });

  it("needs a second person to approve, then locks, pays and stops deductions", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr), mgr = await ctxFor(biz.org.slug, biz.manager);
    const { settlement: s } = await getSettlement(h, leaver);
    await expect(approveSettlement(h, s!.id)).rejects.toThrow(); // HR cannot approve
    await expect(markSettlementPaid(mgr, s!.id, { reference: "TT123" })).rejects.toThrow(/approved/);
    await approveSettlement(mgr, s!.id);
    await expect(addSettlementLine(h, s!.id, { kind: "earning", label: "Late bonus", amount: "100" })).rejects.toThrow(/draft/);
    await expectDbError(ownerQuery("update final_settlements set net = net + 1, total_earnings = total_earnings + 1 where id = $1", [s!.id]), /locked/);
    // Now the employee can see and print it.
    const mine = await getSettlement(await ctxFor(biz.org.slug, biz.emp), leaver);
    expect(mine.settlement!.status).toBe("approved");
    const pdf = await settlementPdf(await ctxFor(biz.org.slug, biz.emp), leaver);
    expect(Buffer.from(pdf.bytes).subarray(0, 4).toString()).toBe("%PDF");
    await markSettlementPaid(mgr, s!.id, { reference: "BML-TT-889" });
    const active = (await ownerQuery("select count(*)::int n from employee_deductions where employee_id=$1 and active", [leaver])).rows[0].n;
    expect(active).toBe(0);
    expect((await ownerQuery("select title from notifications where user_id=$1 and type='settlement.paid'", [biz.emp.id])).rows.length).toBe(1);
    await expect(cancelSettlement(mgr, s!.id, { reason: "Oops" })).rejects.toThrow(/draft or approved/);
    await expectDbError(ownerQuery("delete from final_settlements where id = $1", [s!.id]), /cannot be deleted/);
    const log = (await ownerQuery("select action from audit_logs where subject_id=$1 order by seq", [s!.id])).rows.map((r) => r.action);
    expect(log).toEqual(expect.arrayContaining(["settlement.created", "settlement.line_added", "settlement.approved", "settlement.paid"]));
  });

  it("deducts annual leave taken beyond what was accrued; only one live settlement each", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    const id3 = await saveEmployee(h, null, { ...base, employeeNo: "L3", fullName: "Took Leave Early", joinDate: "2019-05-01" });
    const lv = await requestLeave(h, { employeeId: id3, leaveTypeId: annual, startDate: "2027-01-03", endDate: "2027-01-14" }); // 10 working days
    await decideLeave(h, lv, { decision: "approve" });
    await startSettlement(h, id3, { lastWorkingDay: "2027-01-31", reason: "Resigned" });
    const s = (await getSettlement(h, id3)).settlement!;
    // 30 x 31/365 = 2.55 -> 2.5 accrued, 10 taken: 7.5 days in advance.
    expect(s.lines.find((l) => l.code === "leave_advance")!.label).toContain("(7.5 days)");
    await expect(startSettlement(h, id3, { lastWorkingDay: "2027-01-31", reason: "Again" })).rejects.toThrow(/already has a settlement/);
    await cancelSettlement(h, s.id, { reason: "Wrong date" });
    await startSettlement(h, id3, { lastWorkingDay: "2027-02-28", reason: "Resigned" });
  });
});
