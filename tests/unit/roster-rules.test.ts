import { describe, expect, it } from "vitest";
import { dayFigures, DEFAULT_HOURS, isOvernight } from "@/modules/attendance/rules";

// 2026-12-25 is a Friday, 2026-12-27 a Sunday.
const morning = { start: "06:00", end: "14:00", breakMinutes: 30 };
const night = { start: "22:00", end: "06:00", breakMinutes: 30 };

describe("rostered shifts", () => {
  it("measures lateness and overtime against the shift, and a rostered Friday is a normal day", () => {
    const f = dayFigures("2026-12-25", "06:20", "15:10", DEFAULT_HOURS, false, morning);
    expect([f.offDay, f.holiday, f.late, f.lateMinutes]).toEqual([false, false, true, 20]);
    expect(f.overtimeHours).toBe("0.75"); // 8h50 worked vs 8h shift = 50 min -> 45 min
    expect(f.workedMinutes).toBe(530 - 30); // unpaid break taken off
  });
  it("handles night shifts past midnight", () => {
    expect(isOvernight(night)).toBe(true);
    const f = dayFigures("2026-12-27", "21:55", "07:05", DEFAULT_HOURS, false, night);
    expect([f.overnight, f.late, f.earlyLeaveMinutes]).toEqual([true, false, 0]);
    expect(f.overtimeHours).toBe("1.00"); // 9h10 vs 8h -> 70 min -> 1h
    const early = dayFigures("2026-12-27", "22:00", "05:00", DEFAULT_HOURS, false, night);
    expect([early.earlyLeaveMinutes, early.overtimeHours]).toEqual([60, "0.00"]);
  });
  it("treats a rostered off day as the rest day, paid at the holiday rate", () => {
    const f = dayFigures("2026-12-27", "09:00", "13:00", DEFAULT_HOURS, false, "off");
    expect([f.offDay, f.holiday, f.overtimeHours, f.late]).toEqual([true, true, "4.00", false]);
  });
  it("without a roster entry, office hours and the Friday weekend still apply", () => {
    expect(dayFigures("2026-12-25", "09:00", "11:00", DEFAULT_HOURS).holiday).toBe(true);
    expect(dayFigures("2026-12-27", "08:30", "14:00", DEFAULT_HOURS).late).toBe(true);
  });
});
