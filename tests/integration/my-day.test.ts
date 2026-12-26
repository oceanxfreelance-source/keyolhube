import { beforeAll, describe, expect, it } from "vitest";
import { saveEmployee, todayIn } from "@/modules/hr/service";
import { setAttendance } from "@/modules/attendance/service";
import { myDay } from "@/modules/hr/me";
import { ctxFor } from "./helpers";
import { setup } from "./fixtures";

const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const isWorkday = (d: string) => ![5, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());

describe("my day", () => {
  let biz: Awaited<ReturnType<typeof setup>>, days: string[];
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr);
    const id = await saveEmployee(h, null, { employeeNo: "M1", fullName: "Mariyam Test", nationality: "MV", employmentType: "permanent", joinDate: "2024-01-01", basicSalary: "9000", pensionEnrolled: "on", gender: "female", memberId: (await ctxFor(biz.org.slug, biz.emp)).memberId });
    // The last four working days before today: three present (one late), one with no record.
    const today = todayIn(h.org.timeZone); days = [];
    for (let d = addDays(today, -1); days.length < 4; d = addDays(d, -1)) if (isWorkday(d)) days.push(d);
    await setAttendance(h, { employeeId: id, workDate: days[3], status: "present", checkIn: "08:00", checkOut: "16:00" });
    await setAttendance(h, { employeeId: id, workDate: days[2], status: "late", checkIn: "08:30", checkOut: "16:00" });
    await setAttendance(h, { employeeId: id, workDate: days[0], status: "present", checkIn: "08:00", checkOut: "15:00" });
  });

  it("shows the employee their own day, week, check-ins and insights", async () => {
    const d = (await myDay(await ctxFor(biz.org.slug, biz.emp)))!;
    expect(d.me.name).toBe("Mariyam Test");
    expect(d.week).toHaveLength(7);
    expect(d.logs[0]).toMatchObject({ date: days[0], time: "15:00", kind: "out" });
    const i = d.insights!;
    expect(i.present).toBe(3);
    expect(i.late).toBe(1);
    expect(i.absent).toBe(1); // the working day with no record counts as absent
    expect(i.rate).toBe(75);
    expect(i.avgHours).toBe(7.5); // 8 + 7.5 + 7 hours
  });

  it("returns nothing for someone without an employee record", async () => {
    expect(await myDay(await ctxFor(biz.org.slug, biz.manager))).toBeNull();
  });
});
