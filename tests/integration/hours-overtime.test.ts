import { beforeAll, describe, expect, it } from "vitest";
import { saveEmployee, setEmployeeOvertime } from "@/modules/hr/service";
import { attendanceSummary, decideAmendment, listAmendments, requestAmendment, saveOfficeHours, setAttendance } from "@/modules/attendance/service";
import { createRun, getRun } from "@/modules/payroll/service";
import { ctxFor, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

// The most recent Sunday at least two days ago (a normal working day in the Maldives week).
const sunday = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() - 2); while (d.getUTCDay() !== 0) d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();

describe("office hours, automatic overtime, time corrections and overtime rates", () => {
  let biz: Awaited<ReturnType<typeof setup>>, staff: string, clerk: string;
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr);
    staff = await saveEmployee(h, null, { employeeNo: "S1", fullName: "Shifa Staff", nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", memberId: (await ctxFor(biz.org.slug, biz.emp)).memberId, basicSalary: "10400", gender: "female" });
    clerk = await saveEmployee(h, null, { employeeNo: "S2", fullName: "Ali Clerk", nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", basicSalary: "20800", gender: "male" });
    await saveOfficeHours(h, { workStart: "08:00", workEnd: "14:00", lateAfterMinutes: "10", overtimeAfterHours: "6", overtimeMinMinutes: "30", overtimeRoundMinutes: "15", autoOvertime: "on" });
  });

  it("rejects office hours that end before they start", async () => {
    await expect(saveOfficeHours(await ctxFor(biz.org.slug, biz.hr), { workStart: "14:00", workEnd: "08:00", lateAfterMinutes: "10", overtimeAfterHours: "6", overtimeMinMinutes: "30", overtimeRoundMinutes: "15" })).rejects.toThrow(/after the start/);
  });

  it("works out overtime from the times when HR leaves it empty, and keeps hand-entered overtime", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    await setAttendance(h, { employeeId: clerk, workDate: sunday, status: "present", checkIn: "08:00", checkOut: "15:50" });
    let r = (await ownerQuery(`select overtime_hours, overtime_source from attendance_records where org_id=$1 and employee_id=$2`, [biz.org.id, clerk])).rows[0];
    expect(r).toMatchObject({ overtime_hours: "1.75", overtime_source: "auto" });
    await setAttendance(h, { employeeId: clerk, workDate: sunday, status: "present", checkIn: "08:00", checkOut: "15:50", overtimeHours: "3" });
    r = (await ownerQuery(`select overtime_hours, overtime_source from attendance_records where org_id=$1 and employee_id=$2`, [biz.org.id, clerk])).rows[0];
    expect(r).toMatchObject({ overtime_hours: "3.00", overtime_source: "manual" });
  });

  it("lets staff ask for a time correction that someone else approves; approval re-marks late and recalculates overtime", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr), me = await ctxFor(biz.org.slug, biz.emp);
    await setAttendance(h, { employeeId: staff, workDate: sunday, status: "late", checkIn: "08:40" });
    await expect(requestAmendment(me, { workDate: sunday, checkOut: "08:30", reason: "Forgot to swipe out" })).rejects.toThrow(/before check-in/);
    const id = await requestAmendment(me, { workDate: sunday, checkIn: "08:00", checkOut: "16:00", reason: "Swiped late, was at a meeting from 8" });
    await expect(requestAmendment(me, { workDate: sunday, checkOut: "15:00", reason: "Second try" })).rejects.toThrow(/already have a correction/);
    await expect(decideAmendment(me, id, { decision: "approve" })).rejects.toThrow(/your own/);
    await expect(decideAmendment(h, id, { decision: "reject" })).rejects.toThrow(/why/);
    expect((await listAmendments(h, "team", "pending")).map((a) => a.id)).toContain(id);
    await decideAmendment(h, id, { decision: "approve" });
    const r = (await ownerQuery(`select status, check_in, check_out, overtime_hours from attendance_records where org_id=$1 and employee_id=$2`, [biz.org.id, staff])).rows[0];
    expect(r).toMatchObject({ status: "present", check_in: "08:00:00", check_out: "16:00:00", overtime_hours: "2.00" });
    const log = await ownerQuery(`select count(*)::int n from audit_logs where org_id=$1 and action='attendance.amendment_approved'`, [biz.org.id]);
    expect(log.rows[0].n).toBe(1);
  });

  it("summarises the month per employee", async () => {
    const s = await attendanceSummary(await ctxFor(biz.org.slug, biz.hr), sunday.slice(0, 7));
    const row = s.rows.find((r) => r.employeeId === staff)!;
    expect(row).toMatchObject({ present: 1, late: 0, workedMinutes: 480, overtime: 2, amendments: 1 });
    expect(row.notRecorded).toBe(row.workingDays - 1);
    // An employee sees only their own row.
    expect((await attendanceSummary(await ctxFor(biz.org.slug, biz.emp), sunday.slice(0, 7))).rows.map((r) => r.employeeId)).toEqual([staff]);
  });

  it("pays overtime at each employee's own rate, or not at all", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    await expect(setEmployeeOvertime(h, clerk, { policy: "custom", rateNormal: "2" })).rejects.toThrow(/both multipliers/);
    await setEmployeeOvertime(h, clerk, { policy: "custom", rateNormal: "2", rateHoliday: "3" }); // 20800 / 208 = 100 an hour
    await setEmployeeOvertime(h, staff, { policy: "none" });
    await expect(setEmployeeOvertime(await ctxFor(biz.org.slug, biz.emp), staff, { policy: "default" })).rejects.toThrow();
    const p = await ctxFor(biz.org.slug, biz.payroll);
    const run = await getRun(p, await createRun(p, { month: sunday.slice(0, 7) }));
    const c = run.slips.find((x) => x.employeeId === clerk)!, st = run.slips.find((x) => x.employeeId === staff)!;
    expect(c).toMatchObject({ overtimeHours: "3.00", overtimePay: "600.00", overtimePolicy: "custom" });
    expect(st).toMatchObject({ overtimeHours: "0.00", overtimePay: "0.00", overtimePolicy: "none" });
    await setEmployeeOvertime(h, clerk, { policy: "default", hourlyAmount: "50" });
    const { recalculateRun } = await import("@/modules/payroll/service");
    await recalculateRun(p, run.run.id);
    const again = await getRun(p, run.run.id);
    expect(again.slips.find((x) => x.employeeId === clerk)!.overtimePay).toBe("187.50"); // 3 h × 50 × 1.25
  });
});
