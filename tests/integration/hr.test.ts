import { beforeAll, describe, expect, it } from "vitest";
import { adjustLeave, cancelLeave, decideLeave, getEmployee, hrOverview, leaveBalances, listEmployees, listLeave, listLeaveTypes, requestLeave, revealEmployeeBank, saveEmployee, setEmployeeBank } from "@/modules/hr/service";
import { ctxFor, expectDbError, makeUser, ownerQuery } from "./helpers";
import { join, setup } from "./fixtures";

describe("HR: employees and leave", () => {
  let biz: Awaited<ReturnType<typeof setup>>, hr: Awaited<ReturnType<typeof makeUser>>;
  let staffId: string, bossId: string, annual: string, sick: string, maternity: string;
  beforeAll(async () => {
    biz = await setup("business");
    hr = await makeUser("hr person");
    await join(biz.org, biz.owner, hr, "hr_manager");
    const h = await ctxFor(biz.org.slug, hr);
    const staffCtx = await ctxFor(biz.org.slug, biz.emp), bossCtx = await ctxFor(biz.org.slug, biz.proc);
    bossId = await saveEmployee(h, null, { employeeNo: "emp001", fullName: "Aminath Boss", nationality: "MV", employmentType: "permanent", joinDate: "2019-02-01", memberId: bossCtx.memberId, basicSalary: "30000", gender: "female" });
    staffId = await saveEmployee(h, null, { employeeNo: "EMP002", fullName: "Ahmed Staff", nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", memberId: staffCtx.memberId, managerId: bossId, basicSalary: "15000", gender: "male",
      workPermitExpiry: "", passportExpiry: new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10) });
    const types = await listLeaveTypes(h);
    annual = types.find((t) => t.code === "ANNUAL")!.id; sick = types.find((t) => t.code === "SICK")!.id; maternity = types.find((t) => t.code === "MATERNITY")!.id;
  });

  it("seeds Maldives leave types for a new organisation", async () => {
    const types = await listLeaveTypes(await ctxFor(biz.org.slug, hr));
    expect(types.map((t) => [t.code, Number(t.daysPerYear)])).toEqual([["ANNUAL", 30], ["SICK", 30], ["FAMILY", 10], ["MATERNITY", 60], ["PATERNITY", 3], ["UNPAID", 0]]);
  });

  it("limits who sees what: staff see themselves, managers their reports, salaries need hr.salary", async () => {
    const staff = await ctxFor(biz.org.slug, biz.emp), boss = await ctxFor(biz.org.slug, biz.proc), fin = await ctxFor(biz.org.slug, biz.fin);
    expect((await listEmployees(staff)).map((e) => e.employeeNo)).toEqual(["EMP002"]);
    expect((await listEmployees(boss)).map((e) => e.employeeNo).sort()).toEqual(["EMP001", "EMP002"]);
    await expect(getEmployee(staff, bossId)).rejects.toThrow(/not found/i);
    // The manager sees the report but not their salary; the employee sees their own.
    expect((await getEmployee(boss, staffId)).employee.basicSalary).toBeNull();
    expect((await getEmployee(staff, staffId)).employee.basicSalary).toBe("15000.00");
    await expect(listEmployees(fin)).rejects.toThrow(/access/);
    expect((await getEmployee(await ctxFor(biz.org.slug, hr), staffId)).employee.basicSalary).toBe("15000.00");
  });

  it("encrypts bank details, reveals them only to hr.salary and audits the view", async () => {
    const h = await ctxFor(biz.org.slug, hr);
    await setEmployeeBank(h, staffId, { bankName: "Bank of Maldives", accountName: "Ahmed Staff", accountNumber: "7730000123456" });
    const raw = (await ownerQuery("select bank_details_enc, bank_account_hint from employees where id = $1", [staffId])).rows[0];
    expect(raw.bank_details_enc).not.toContain("7730000123456");
    expect(raw.bank_account_hint).toBe("••••3456");
    expect((await revealEmployeeBank(h, staffId))!.accountNumber).toBe("7730000123456");
    await expect(revealEmployeeBank(await ctxFor(biz.org.slug, biz.proc), staffId)).rejects.toThrow();
    expect((await ownerQuery("select count(*)::int n from audit_logs where action = 'employee.bank_details_viewed' and subject_id = $1", [staffId])).rows[0].n).toBe(1);
  });

  it("counts working days, checks balances and lets the direct manager approve", async () => {
    const staff = await ctxFor(biz.org.slug, biz.emp), boss = await ctxFor(biz.org.slug, biz.proc);
    // 2027-01-03 (Sun) to 2027-01-10 (Sun) = 6 working days.
    const id = await requestLeave(staff, { leaveTypeId: annual, startDate: "2027-01-03", endDate: "2027-01-10" });
    const b = (await leaveBalances(staff, staffId, 2027)).find((x) => x.code === "ANNUAL")!;
    expect([b.entitled, b.pending, b.remaining]).toEqual([30, 6, 24]);
    await expect(decideLeave(staff, id, { decision: "approve" })).rejects.toThrow(/own leave/);
    await expect(decideLeave(await ctxFor(biz.org.slug, biz.fin), id, { decision: "approve" })).rejects.toThrow(/manager/);
    await decideLeave(boss, id, { decision: "approve" });
    const after = (await leaveBalances(staff, staffId, 2027)).find((x) => x.code === "ANNUAL")!;
    expect([after.taken, after.pending, after.remaining]).toEqual([6, 0, 24]);
    // Overlapping dates are refused, by the service and by the database.
    await expect(requestLeave(staff, { leaveTypeId: sick, startDate: "2027-01-05", endDate: "2027-01-05" })).rejects.toThrow(/overlap/);
  });

  it("refuses leave beyond the balance, leave not applicable, and self-approval in the database", async () => {
    const staff = await ctxFor(biz.org.slug, biz.emp), h = await ctxFor(biz.org.slug, hr);
    await expect(requestLeave(staff, { leaveTypeId: annual, startDate: "2027-02-01", endDate: "2027-03-31" })).rejects.toThrow(/left this year/);
    await expect(requestLeave(staff, { leaveTypeId: maternity, startDate: "2027-02-01", endDate: "2027-02-02" })).rejects.toThrow(/does not apply/);
    await adjustLeave(h, staffId, { leaveTypeId: annual, year: 2027, days: "6", reason: "Carried over from 2026" });
    expect((await leaveBalances(staff, staffId, 2027)).find((x) => x.code === "ANNUAL")!.remaining).toBe(30);
    const id = await requestLeave(staff, { leaveTypeId: sick, startDate: "2027-02-01", endDate: "2027-02-01", halfDay: "on", reason: "Dentist" });
    // Even with direct SQL the employee cannot approve their own request.
    const uid = biz.emp.id;
    await expectDbError(ownerQuery("update leave_requests set status = 'approved', decided_by = $1, decided_at = now() where id = $2", [uid, id]), /own leave/);
    await cancelLeave(staff, id, "Not needed");
    expect((await listLeave(staff, { scope: "mine", year: 2027 })).find((l) => l.id === id)!.status).toBe("cancelled");
    await expectDbError(ownerQuery("update leave_requests set status = 'pending' where id = $1", [id]), /cannot change/);
    await expectDbError(ownerQuery("delete from leave_requests where id = $1", [id]), /cannot be deleted/);
  });

  it("flags expiring documents on the HR overview", async () => {
    const ov = await hrOverview(await ctxFor(biz.org.slug, hr));
    expect(ov.total).toBe(2);
    expect(ov.alerts.find((a) => a.employeeId === staffId && a.kind === "passport")!.days).toBe(20);
  });
});
