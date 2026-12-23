// Payslip calculation. Pure and exact: every amount is a decimal string computed with big.js.
//
// Rules (all rates come from the organisation's payroll settings):
// - Someone who joins or leaves during the month is paid basic pay and allowances for the
//   calendar days they were employed: monthly amount x paid days / days in the month.
// - Unpaid leave and unexplained absences are deducted at a daily rate of
//   monthly basic salary / working days in the month (Sunday to Thursday, minus public holidays).
// - Overtime: hourly rate = monthly basic salary / standard hours per month (default 208, which is
//   48 hours a week). Normal overtime is paid at x1.25 and Friday or public holiday overtime at x1.5.
// - Pension (Maldives Retirement Pension Scheme): employee and employer each pay the configured
//   rate (default 7%) of pensionable pay = basic pay after unpaid deductions + pensionable allowances.
// - Income tax withholding is entered by hand on each payslip; it is not calculated.
import { m } from "@/lib/money";

export type PayrollRates = { pensionEmployeeRate: string; pensionEmployerRate: string; overtimeRateNormal: string; overtimeRateHoliday: string; standardHoursMonth: string };
export const DEFAULT_RATES: PayrollRates = { pensionEmployeeRate: "7.00", pensionEmployerRate: "7.00", overtimeRateNormal: "1.25", overtimeRateHoliday: "1.50", standardHoursMonth: "208.00" };

export type PayslipInput = {
  basicSalary: string;
  allowances: { name: string; amount: string; pensionable: boolean }[];
  calendarDays: number;
  paidDays: number;
  workingDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  overtimeHours: string;
  overtimeHolidayHours: string;
  otherEarnings: string;
  otherDeductions: string;
  taxDeduction: string;
  pensionEnrolled: boolean;
  /** Fixed monthly deductions (loan repayments and similar); not pro-rated. */
  recurringDeductions?: { name: string; amount: string }[];
};
export type PayslipAmounts = {
  basicPay: string; allowances: { name: string; amount: string; pensionable: boolean }[]; allowancesTotal: string; overtimePay: string; unpaidDeduction: string;
  pensionablePay: string; pensionEmployee: string; pensionEmployer: string; recurringDeductionsTotal: string; gross: string; totalDeductions: string; net: string;
};

const r2 = (v: ReturnType<typeof m>) => v.round(2, 1); // half-up to cents

export function calculatePayslip(i: PayslipInput, rates: PayrollRates = DEFAULT_RATES): PayslipAmounts {
  const share = i.calendarDays > 0 ? m(i.paidDays).div(i.calendarDays) : m(0);
  const prorate = (v: string) => r2(m(v).times(share));
  const basicPay = prorate(i.basicSalary);
  const allowances = i.allowances.map((a) => ({ ...a, amount: prorate(a.amount).toFixed(2) }));
  const allowancesTotal = allowances.reduce((s, a) => s.plus(a.amount), m(0));
  const daily = i.workingDays > 0 ? m(i.basicSalary).div(i.workingDays) : m(0);
  // Never deduct more than the basic pay actually earned in the month.
  let unpaid = r2(daily.times(i.unpaidLeaveDays + i.absentDays));
  if (unpaid.gt(basicPay)) unpaid = basicPay;
  const hourly = m(rates.standardHoursMonth).gt(0) ? m(i.basicSalary).div(rates.standardHoursMonth) : m(0);
  const overtimePay = r2(hourly.times(m(i.overtimeHours).times(rates.overtimeRateNormal).plus(m(i.overtimeHolidayHours).times(rates.overtimeRateHoliday))));
  const pensionableAllowances = allowances.filter((a) => a.pensionable).reduce((s, a) => s.plus(a.amount), m(0));
  const pensionablePay = basicPay.minus(unpaid).plus(pensionableAllowances);
  const pensionEmployee = i.pensionEnrolled ? r2(pensionablePay.times(rates.pensionEmployeeRate).div(100)) : m(0);
  const pensionEmployer = i.pensionEnrolled ? r2(pensionablePay.times(rates.pensionEmployerRate).div(100)) : m(0);
  const gross = basicPay.plus(allowancesTotal).plus(overtimePay).plus(i.otherEarnings || 0).minus(unpaid);
  const recurring = (i.recurringDeductions ?? []).reduce((t, d) => t.plus(d.amount), m(0));
  const totalDeductions = pensionEmployee.plus(i.taxDeduction || 0).plus(i.otherDeductions || 0).plus(recurring);
  return {
    basicPay: basicPay.toFixed(2), allowances, allowancesTotal: allowancesTotal.toFixed(2), overtimePay: overtimePay.toFixed(2), unpaidDeduction: unpaid.toFixed(2),
    pensionablePay: pensionablePay.toFixed(2), pensionEmployee: pensionEmployee.toFixed(2), pensionEmployer: pensionEmployer.toFixed(2),
    recurringDeductionsTotal: recurring.toFixed(2),
    gross: gross.toFixed(2), totalDeductions: totalDeductions.toFixed(2), net: gross.minus(totalDeductions).toFixed(2),
  };
}

/** Calendar facts for a month. Dates are YYYY-MM-DD; the month is YYYY-MM. */
export function monthBounds(month: string) {
  const start = `${month}-01`;
  const d = new Date(`${start}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0);
  return { start, end: d.toISOString().slice(0, 10), days: d.getUTCDate() };
}
/** Calendar days an employee was employed within the month. */
export function paidDaysInMonth(month: string, joinDate: string, leftOn: string | null) {
  const b = monthBounds(month);
  const from = joinDate > b.start ? joinDate : b.start;
  const to = leftOn && leftOn < b.end ? leftOn : b.end;
  if (to < from) return 0;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1;
}
