import { describe, expect, it } from "vitest";
import { calculatePayslip, monthBounds, paidDaysInMonth } from "@/modules/payroll/calc";

const base = { basicSalary: "15000", allowances: [], calendarDays: 31, paidDays: 31, workingDays: 22, unpaidLeaveDays: 0, absentDays: 0, overtimeHours: "0", overtimeHolidayHours: "0", otherEarnings: "0", otherDeductions: "0", taxDeduction: "0", pensionEnrolled: true };

describe("payslip calculation", () => {
  it("pays a full month with 7% + 7% pension on basic and pensionable allowances", () => {
    const c = calculatePayslip({ ...base, allowances: [{ name: "Housing", amount: "2000", pensionable: false }, { name: "Island", amount: "1000", pensionable: true }] });
    expect(c.gross).toBe("18000.00");
    expect(c.pensionablePay).toBe("16000.00");
    expect(c.pensionEmployee).toBe("1120.00");
    expect(c.pensionEmployer).toBe("1120.00");
    expect(c.net).toBe("16880.00");
  });
  it("skips pension for people who are not enrolled", () => {
    const c = calculatePayslip({ ...base, pensionEnrolled: false });
    expect([c.pensionEmployee, c.pensionEmployer, c.net]).toEqual(["0.00", "0.00", "15000.00"]);
  });
  it("pays overtime at 1.25x and 1.5x of basic / 208", () => {
    const c = calculatePayslip({ ...base, basicSalary: "20800", overtimeHours: "4", overtimeHolidayHours: "2" });
    expect(c.overtimePay).toBe("800.00"); // 100/h × (4×1.25 + 2×1.5)
  });
  it("pro-rates a mid-month joiner and deducts unpaid days at basic / working days", () => {
    const c = calculatePayslip({ ...base, basicSalary: "22000", paidDays: 16, unpaidLeaveDays: 1, allowances: [{ name: "Food", amount: "3100", pensionable: false }] });
    expect(c.basicPay).toBe("11354.84");
    expect(c.allowancesTotal).toBe("1600.00");
    expect(c.unpaidDeduction).toBe("1000.00");
    expect(c.gross).toBe("11954.84");
  });
  it("never deducts more for unpaid days than the basic pay", () => {
    const c = calculatePayslip({ ...base, paidDays: 5, unpaidLeaveDays: 10 });
    expect(c.unpaidDeduction).toBe(c.basicPay);
  });
  it("works out month bounds and paid days", () => {
    expect(monthBounds("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29", days: 29 });
    expect(paidDaysInMonth("2026-12", "2026-12-16", null)).toBe(16);
    expect(paidDaysInMonth("2026-12", "2020-01-01", "2026-12-10")).toBe(10);
    expect(paidDaysInMonth("2026-12", "2027-01-05", null)).toBe(0);
  });
});
