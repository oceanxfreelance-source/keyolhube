import { describe, expect, it } from "vitest";
import { paidDaysIn, payMonthOf, payPeriod, periodText } from "@/modules/payroll/calc";

describe("pay period", () => {
  it("day 1 is the calendar month", () => {
    expect(payPeriod("2027-02", 1)).toEqual({ start: "2027-02-01", end: "2027-02-28", days: 28 });
  });
  it("January with day 16 is 16 December to 15 January", () => {
    expect(payPeriod("2027-01", 16)).toEqual({ start: "2026-12-16", end: "2027-01-15", days: 31 });
  });
  it("March with day 16 crosses a short February", () => {
    expect(payPeriod("2027-03", 16)).toEqual({ start: "2027-02-16", end: "2027-03-15", days: 28 });
    expect(payPeriod("2028-03", 26)).toEqual({ start: "2028-02-26", end: "2028-03-25", days: 29 });
  });
  it("consecutive periods leave no gap and no overlap", () => {
    for (const day of [2, 16, 21, 28]) {
      let prev = payPeriod("2026-01", day);
      for (const m of ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"]) {
        const p = payPeriod(m, day);
        const next = new Date(`${prev.end}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
        expect(p.start).toBe(next.toISOString().slice(0, 10));
        prev = p;
      }
    }
  });
  it("finds the payroll month for a date", () => {
    expect(payMonthOf("2026-12-15", 16)).toBe("2026-12");
    expect(payMonthOf("2026-12-16", 16)).toBe("2027-01");
    expect(payMonthOf("2026-12-31", 1)).toBe("2026-12");
  });
  it("counts days employed within the period", () => {
    const p = payPeriod("2027-01", 16);
    expect(paidDaysIn(p, "2020-01-01", null)).toBe(31);
    expect(paidDaysIn(p, "2027-01-01", null)).toBe(15);
    expect(paidDaysIn(p, "2020-01-01", "2026-12-20")).toBe(5);
    expect(paidDaysIn(p, "2027-02-01", null)).toBe(0);
  });
  it("formats the dates", () => {
    expect(periodText("2026-12-16", "2027-01-15")).toBe("16 Dec 2026 - 15 Jan 2027");
  });
});
