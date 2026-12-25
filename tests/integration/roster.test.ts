import { beforeAll, describe, expect, it } from "vitest";
import { saveEmployee } from "@/modules/hr/service";
import { addShiftTemplate, copyPreviousWeek, listShifts, myRoster, rosterPdf, rosterWeek, saveRosterWeek, saveShift } from "@/modules/attendance/roster";
import { attendanceSummary, setAttendance } from "@/modules/attendance/service";
import { ctxFor, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

describe("shift rosters", () => {
  let biz: Awaited<ReturnType<typeof setup>>, guard: string, cook: string;
  const wk = "2026-11-29", next = "2026-12-06"; // Sundays
  const day = (i: number, w = wk) => { const d = new Date(`${w}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); };
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr);
    const base = { nationality: "MV", employmentType: "permanent", joinDate: "2024-01-01", gender: "male" };
    guard = await saveEmployee(h, null, { ...base, employeeNo: "G1", fullName: "Night Guard", memberId: (await ctxFor(biz.org.slug, biz.emp)).memberId });
    cook = await saveEmployee(h, null, { ...base, employeeNo: "C1", fullName: "Breakfast Cook" });
  });

  it("adds ready-made resort shifts and refuses duplicates and non-managers", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    expect(await addShiftTemplate(h, "resort")).toBe(4);
    expect(await addShiftTemplate(h, "resort")).toBe(0);
    await expect(saveShift(h, null, { code: "m", name: "Dup", startTime: "06:00", endTime: "14:00", breakMinutes: "0" })).rejects.toThrow(/code/);
    await expect(saveShift(await ctxFor(biz.org.slug, biz.emp), null, { code: "X", name: "Mine", startTime: "06:00", endTime: "14:00", breakMinutes: "0" })).rejects.toThrow();
    expect((await listShifts(h)).map((s) => s.code).sort()).toEqual(["E", "M", "N", "S"]);
  });

  it("saves a week, notifies staff, and copies it to the next week", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    const s = Object.fromEntries((await listShifts(h)).map((x) => [x.code, x.id]));
    const cells: Record<string, string> = {};
    for (let i = 0; i < 7; i++) { cells[`${guard}:${day(i)}`] = i < 5 ? s.N! : "off"; cells[`${cook}:${day(i)}`] = i === 3 ? "off" : s.M!; }
    expect(await saveRosterWeek(h, wk, cells)).toBe(14);
    expect(await saveRosterWeek(h, wk, cells)).toBe(0);
    await expect(saveRosterWeek(await ctxFor(biz.org.slug, biz.emp), wk, cells)).rejects.toThrow();
    const w = await rosterWeek(h, day(3));
    expect(w.start).toBe(wk);
    expect(w.hours[guard]).toBe(5 * 7.5);
    expect((await ownerQuery("select count(*)::int n from notifications where user_id=$1 and type='roster.changed'", [biz.emp.id])).rows[0].n).toBe(1);
    // The guard sees only themselves.
    expect((await rosterWeek(await ctxFor(biz.org.slug, biz.emp), wk)).employees.map((e) => e.name)).toEqual(["Night Guard"]);
    expect(await copyPreviousWeek(h, next)).toBe(14);
    expect((await rosterWeek(h, next)).cells[`${cook}:${day(3, next)}`]).toBe("off");
    await expect(copyPreviousWeek(h, next)).rejects.toThrow(/already/);
    const pdf = await rosterPdf(h, wk);
    expect(Buffer.from(pdf.bytes).subarray(0, 4).toString()).toBe("%PDF");
    expect(Array.isArray(await myRoster(await ctxFor(biz.org.slug, biz.emp)))).toBe(true);
  });

  it("records a night shift past midnight with overtime, and counts working days from the roster", async () => {
    const h = await ctxFor(biz.org.slug, biz.hr);
    // Thursday 3 Dec is a rostered night for the guard.
    await setAttendance(h, { employeeId: guard, workDate: "2026-12-03", status: "present", checkIn: "21:58", checkOut: "07:10" });
    const r = (await ownerQuery("select overnight, overtime_hours::text ot, overtime_holiday from attendance_records where employee_id=$1 and work_date='2026-12-03'", [guard])).rows[0];
    expect([r.overnight, r.ot, r.overtime_holiday]).toEqual([true, "1.00", false]);
    // The cook is on a day shift, so check-out before check-in is refused.
    await expect(setAttendance(h, { employeeId: cook, workDate: "2026-12-03", status: "present", checkIn: "06:00", checkOut: "05:00" })).rejects.toThrow(/night shift/);
    // Working on a rostered off day is all overtime at the holiday rate.
    await setAttendance(h, { employeeId: guard, workDate: "2026-12-04", status: "present", checkIn: "09:00", checkOut: "12:00" });
    const off = (await ownerQuery("select overtime_hours::text ot, overtime_holiday from attendance_records where employee_id=$1 and work_date='2026-12-04'", [guard])).rows[0];
    expect([off.ot, off.overtime_holiday]).toEqual(["3.00", true]);
    // 1-12 Dec are rostered. The guard works Sunday to Thursday nights (same as office days); the cook
    // works every day but one each week, including Fridays and Saturdays: two more working days.
    const sm = await attendanceSummary(h, "2026-12");
    const wdays = (id: string) => sm.rows.find((x) => x.employeeId === id)!.workingDays;
    expect(wdays(cook) - wdays(guard)).toBe(2);
  });
});
