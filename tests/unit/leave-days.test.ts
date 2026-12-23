import { describe, expect, it } from "vitest";
import { countLeaveDays, daysUntil, serviceMonths } from "@/modules/hr/days";

describe("leave day counting (Maldives week)", () => {
  it("skips Friday and Saturday", () => {
    // 2027-01-03 is a Sunday; Sunday to the next Sunday is 6 working days.
    expect(countLeaveDays("2027-01-03", "2027-01-10")).toBe(6);
    expect(countLeaveDays("2027-01-08", "2027-01-09")).toBe(0); // Fri + Sat
  });
  it("skips public holidays and handles half days", () => {
    expect(countLeaveDays("2027-01-03", "2027-01-07", ["2027-01-05"])).toBe(4);
    expect(countLeaveDays("2027-01-04", "2027-01-04", [], true)).toBe(0.5);
    expect(countLeaveDays("2027-01-04", "2027-01-05", [], true)).toBe(2); // half day only applies to one-day leave
    expect(countLeaveDays("2027-01-05", "2027-01-04")).toBe(0);
  });
  it("counts whole months of service and days to a date", () => {
    expect(serviceMonths("2026-01-15", "2027-01-14")).toBe(11);
    expect(serviceMonths("2026-01-15", "2027-01-15")).toBe(12);
    expect(daysUntil("2027-01-10", "2027-01-03")).toBe(7);
    expect(daysUntil("2027-01-01", "2027-01-03")).toBe(-2);
  });
});
