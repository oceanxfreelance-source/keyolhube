import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { getPayrollSettings } from "@/modules/payroll/service";
import { payPeriod } from "@/modules/payroll/calc";
import { Card, Notice } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { payrollSettingsAction } from "../../payroll/actions";

export default async function PayrollSettings({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!ctx.features.has("payroll") || !(can(ctx, "settings.manage") || can(ctx, "payroll.approve"))) notFound();
  const s = await getPayrollSettings(ctx);
  const dm = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const example = (day: number) => { const p = payPeriod("2027-01", day); return `${dm(p.start)} to ${dm(p.end)}`; };
  const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <Card title="Pay rules" className="lg:col-span-2">
        <GenericForm idPrefix="ps" cols={2} action={payrollSettingsAction.bind(null, ctx.org.slug)} submit="Save payroll settings" fields={[
          { name: "payPeriodStartDay", label: "Pay period", type: "select", full: true, defaultValue: String(s.payPeriodStartDay ?? 1),
            options: Array.from({ length: 28 }, (_, i) => i + 1).map((d) => ({ value: String(d), label: d === 1 ? "Calendar month (1st to last day)" : `${ordinal(d)} to ${ordinal(d - 1)}: January pay covers ${example(d)}` })),
            hint: "The days each month's salary is worked out for: attendance, unpaid leave, absences and overtime. Past payrolls keep their own dates." },
          { name: "pensionEmployeeRate", label: "Pension: employee contribution (%)", defaultValue: String(Number(s.pensionEmployeeRate)), hint: "MRPS minimum is 7%." },
          { name: "pensionEmployerRate", label: "Pension: employer contribution (%)", defaultValue: String(Number(s.pensionEmployerRate)), hint: "MRPS minimum is 7%." },
          { name: "overtimeRateNormal", label: "Overtime rate on working days (×)", defaultValue: String(Number(s.overtimeRateNormal)) },
          { name: "overtimeRateHoliday", label: "Overtime rate on Fridays and public holidays (×)", defaultValue: String(Number(s.overtimeRateHoliday)) },
          { name: "standardHoursMonth", label: "Standard hours per month", defaultValue: String(Number(s.standardHoursMonth)), hint: "Used for the hourly rate: basic salary ÷ these hours. 208 = 48 hours a week." },
        ]} />
      </Card>
      <Notice title="Check these against the law and your contracts">The defaults follow the Maldives Employment Act (overtime at 1.25× on working days and 1.5× on Fridays and public holidays) and the Maldives Retirement Pension Scheme (7% employee + 7% employer, on basic pay plus pensionable allowances). Income tax is entered by hand on each payslip. Rates you change here apply to payroll prepared or recalculated after the change; approved payslips never change.</Notice>
    </div>
  );
}
