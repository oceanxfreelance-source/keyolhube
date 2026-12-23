import { describe, expect, it } from "vitest";
import { dayFigures, DEFAULT_HOURS } from "@/modules/attendance/rules";

// 2026-12-20 is a Sunday, 2026-12-25 a Friday, 2026-12-26 a Saturday.
describe("office hours and overtime", () => {
  it("counts overtime after the set number of hours, with a minimum and rounding down", () => {
    expect(dayFigures("2026-12-20", "08:00", "14:00", DEFAULT_HOURS).overtimeHours).toBe("0.00");
    expect(dayFigures("2026-12-20", "08:00", "14:20", DEFAULT_HOURS).overtimeHours).toBe("0.00"); // under 30 min
    expect(dayFigures("2026-12-20", "08:00", "15:50", DEFAULT_HOURS).overtimeHours).toBe("1.75"); // 1h50 → 1h45
    expect(dayFigures("2026-12-20", "08:00", "18:00", { ...DEFAULT_HOURS, overtimeAfterHours: 8 }).overtimeHours).toBe("2.00");
    expect(dayFigures("2026-12-20", "08:00", "18:10", { ...DEFAULT_HOURS, overtimeAfterHours: 8, overtimeRoundMinutes: 60 }).overtimeHours).toBe("2.00");
  });
  it("marks late arrival after the grace period and early leave", () => {
    const d = dayFigures("2026-12-20", "08:20", "13:30", DEFAULT_HOURS);
    expect(d).toMatchObject({ late: true, lateMinutes: 20, earlyLeaveMinutes: 30, workedMinutes: 310 });
    expect(dayFigures("2026-12-20", "08:10", "14:00", DEFAULT_HOURS)).toMatchObject({ late: false, lateMinutes: 0 });
  });
  it("treats every hour on a weekend or public holiday as overtime; Friday and holidays at the holiday rate", () => {
    expect(dayFigures("2026-12-25", "09:00", "12:00", DEFAULT_HOURS)).toMatchObject({ overtimeHours: "3.00", holiday: true, late: false });
    expect(dayFigures("2026-12-26", "09:00", "12:00", DEFAULT_HOURS)).toMatchObject({ overtimeHours: "3.00", holiday: false, offDay: true });
    expect(dayFigures("2026-12-20", "09:00", "11:00", DEFAULT_HOURS, true)).toMatchObject({ overtimeHours: "2.00", holiday: true });
  });
  it("ignores incomplete days", () => {
    expect(dayFigures("2026-12-20", "08:00", null, DEFAULT_HOURS)).toMatchObject({ workedMinutes: 0, overtimeHours: "0.00" });
  });
});
