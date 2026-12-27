import { add, fmt } from "@/lib/money";
import Link from "next/link";
import { periodText } from "@/modules/payroll/calc";
import { fmt as fmtMoney } from "@/lib/money";
import { notFound } from "next/navigation";
import { FileSpreadsheet, FileText, Landmark, PiggyBank, Printer } from "lucide-react";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { getRun, monthLabel, PAYROLL_STATUS_LABEL } from "@/modules/payroll/service";
import { transferBanks } from "@/modules/payroll/documents";
import { ActionButton } from "@/ui/ConfirmButton";
import { Card, formatDateTime, Money, Notice, PageHeader, StatCard, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { adjustAction, approveAction, cancelAction, paidAction, recalcAction } from "../actions";

const tone = (s: string) => (s === "paid" ? "completed" : s === "approved" ? "approved" : s === "draft" ? "draft" : "cancelled");
const n = (v: string) => Number(v);

export default async function PayrollRun({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (!ctx.features.has("payroll")) notFound();
  const base = `/o/${ctx.org.slug}`;
  const d = await getRun(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const banks = d.canBank && d.run.status !== "cancelled" ? await transferBanks(ctx, d.run.id) : [];
  const { run, slips } = d;
  const tz = ctx.org.timeZone, cur = ctx.org.baseCurrency;
  const doc = (k: string) => `/api/orgs/${ctx.org.slug}/payroll/${run.id}?doc=${k}`;
  const file = (k: string) => `/api/orgs/${ctx.org.slug}/payroll/${run.id}?file=${k}`;
  return (
    <>
      <PageHeader title={`Payroll · ${monthLabel(run.periodStart)}`} description={`Pay period ${periodText(run.periodFrom, run.periodTo, " to ")} · ${run.runNo} · prepared by ${d.preparedBy ?? "—"} on ${formatDateTime(run.createdAt, tz)}`} crumbs={[{ label: "Payroll", href: `${base}/payroll` }, { label: run.runNo }]}
        actions={<StatusBadge status={tone(run.status)} label={PAYROLL_STATUS_LABEL[run.status]} />} />
      {run.status === "cancelled" && <div className="mb-4"><Notice tone="red" title="Cancelled">{run.cancelledReason}</Notice></div>}
      {run.status === "draft" && <div className="mb-4"><Notice title="Draft">Check every payslip, then ask someone with approval rights to approve. Employees cannot see draft payslips.</Notice></div>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Employees" value={run.employees} icon={Landmark} />
        <StatCard label="Gross pay" value={<Money v={run.gross} c={cur} />} icon={FileSpreadsheet} tone="violet" />
        <StatCard label="Net pay to bank" value={<Money v={run.net} c={cur} />} icon={Landmark} tone="teal" />
        <StatCard label="Pension (employee + employer)" value={<Money v={add(run.pensionEmployee, run.pensionEmployer)} c={cur} />} hint={`Employer cost ${fmt(add(run.gross, run.pensionEmployer), cur)}`} icon={PiggyBank} tone="amber" />
      </div>
      <div className="space-y-6">
        <Card title="Payslips" pad={false}
          actions={d.canEdit ? <ActionButton label="Recalculate" confirm="Recalculate from the latest employee, leave and attendance records? Manual adjustments are kept." action={recalcAction.bind(null, ctx.org.slug, run.id)} /> : undefined}>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Employee</th><th className="text-right">Days</th><th className="text-right">Basic</th><th className="text-right">Allowances</th><th className="text-right">Overtime</th><th className="text-right">Unpaid</th><th className="text-right">Gross</th><th className="text-right">Pension</th><th className="text-right">Tax / other</th><th className="text-right">Net</th><th></th></tr></thead>
            <tbody>{slips.map((s) => (
              <tr key={s.id} className="align-top">
                <td><Link className="link font-medium" href={`${base}/employees/${s.employeeId}`}>{s.fullName}</Link><div className="text-[11.5px] text-ink-3">{s.employeeNo}{s.department ? ` · ${s.department}` : ""}{s.nationality !== "MV" ? " · expat" : ""}</div></td>
                <td className="text-right num text-[12.5px]">{s.paidDays}/{s.calendarDays}</td>
                <td className="text-right"><Money v={s.basicPay} /></td><td className="text-right"><Money v={s.allowancesTotal} /></td>
                <td className="text-right"><Money v={s.overtimePay} />{n(s.overtimeHours) + n(s.overtimeHolidayHours) > 0 && <div className="text-[11px] text-ink-3">{n(s.overtimeHours) + n(s.overtimeHolidayHours)} h</div>}</td>
                <td className="text-right">{n(s.unpaidDeduction) > 0 ? <><Money v={`-${s.unpaidDeduction}`} /><div className="text-[11px] text-ink-3">{n(s.unpaidLeaveDays) + n(s.absentDays)} d</div></> : "—"}</td>
                <td className="text-right"><Money v={s.gross} />{n(s.serviceCharge) > 0 && <div className="text-[11px] text-ink-3">incl. service charge {fmtMoney(s.serviceCharge)}</div>}{n(s.otherEarnings) > 0 && <div className="text-[11px] text-ink-3">incl. {s.otherEarningsNote}</div>}</td>
                <td className="text-right">{s.pensionEnrolled ? <Money v={s.pensionEmployee} /> : <span className="text-[11.5px] text-ink-3">Not enrolled</span>}</td>
                <td className="text-right"><Money v={add(s.taxDeduction, s.otherDeductions, s.recurringDeductionsTotal)} />{[...(s.recurringDeductions ?? []).map((r) => r.name), s.otherDeductionsNote].filter(Boolean).map((t) => <div key={t} className="text-[11px] text-ink-3">{t}</div>)}</td>
                <td className="text-right font-semibold"><Money v={s.net} /></td>
                <td className="whitespace-nowrap">
                  <a className="link text-[12.5px]" href={`/api/orgs/${ctx.org.slug}/payslips/${s.id}`} target="_blank" rel="noopener">PDF</a>
                  {d.canEdit && <details className="mt-1"><summary className="cursor-pointer text-[12.5px] link">Adjust</summary><div className="mt-2 w-[320px]">
                    <GenericForm idPrefix={`adj-${s.id.slice(0, 6)}`} cols={2} action={adjustAction.bind(null, ctx.org.slug, s.id)} submit="Save" fields={[
                      { name: "overtimeHours", label: "Overtime hours", defaultValue: String(n(s.overtimeHours)) }, { name: "overtimeHolidayHours", label: "Holiday overtime hours", defaultValue: String(n(s.overtimeHolidayHours)) },
                      { name: "otherEarnings", label: "Bonus / other pay", type: "money", defaultValue: n(s.otherEarnings) ? s.otherEarnings : "" }, { name: "otherEarningsNote", label: "For", defaultValue: s.otherEarningsNote, placeholder: "e.g. Service charge" },
                      { name: "otherDeductions", label: "Other deduction", type: "money", defaultValue: n(s.otherDeductions) ? s.otherDeductions : "" }, { name: "otherDeductionsNote", label: "For", defaultValue: s.otherDeductionsNote, placeholder: "e.g. Salary advance" },
                      { name: "taxDeduction", label: "Income tax withheld", type: "money", defaultValue: n(s.taxDeduction) ? s.taxDeduction : "", full: true, hint: "Enter the amount you calculated; it is not calculated automatically." },
                    ]} /></div></details>}
                </td>
              </tr>))}</tbody>
            <tfoot><tr className="font-semibold"><td>Total</td><td></td><td></td><td></td><td></td><td></td><td className="text-right"><Money v={run.gross} /></td><td className="text-right"><Money v={run.pensionEmployee} /></td><td></td><td className="text-right"><Money v={run.net} /></td><td></td></tr></tfoot>
          </table></div>
        </Card>
        <div className="grid md:grid-cols-3 gap-6 items-start">
          <Card title="Approval">
            <dl className="space-y-2 text-[13px]">
              <div><dt className="text-ink-3 text-[12px]">Prepared by</dt><dd>{d.preparedBy}</dd></div>
              {run.approvedBy && <div><dt className="text-ink-3 text-[12px]">Approved by</dt><dd>{d.approvedBy} · {formatDateTime(run.approvedAt!, tz)}</dd></div>}
              {run.paidBy && <div><dt className="text-ink-3 text-[12px]">Marked paid by</dt><dd>{d.paidBy} · {formatDateTime(run.paidAt!, tz)}<br /><span className="text-ink-3">Ref. {run.paymentReference}</span></dd></div>}
            </dl>
            {d.approveBlockedReason && <p className="mt-3 text-[12.5px] text-amber-700">{d.approveBlockedReason}</p>}
            {d.canApprove && <div className="mt-4"><ActionButton className="btn btn-primary w-full" label="Approve payroll" confirm={`Approve ${run.runNo}? Net pay ${cur} ${run.net}. Payslips will be frozen and visible to employees.`} action={approveAction.bind(null, ctx.org.slug, run.id)} /></div>}
            {d.canPay && <div className="mt-4"><GenericForm idPrefix="paid" cols={1} action={paidAction.bind(null, ctx.org.slug, run.id)} submit="Mark as paid" fields={[{ name: "reference", label: "Bank transfer reference", placeholder: "e.g. BML batch 2026-12" }]} /></div>}
          </Card>
          {run.status !== "cancelled" && <Card title="Official documents" description={run.status === "draft" ? "Drafts are watermarked until approved." : "On your letterhead, ready to sign."}>
            <div className="space-y-2">
              <a className="btn w-full justify-start" href={doc("salary-sheet")} target="_blank" rel="noopener"><FileText size={15} /> Salary sheet</a>
              {d.canBank && <a className="btn w-full justify-start" href={doc("bank-letter")} target="_blank" rel="noopener"><Landmark size={15} /> Letter to the bank</a>}
              {d.canBank && <a className="btn w-full justify-start" href={doc("transfer")}><FileSpreadsheet size={15} /> Transfer sheet, all banks (Excel)</a>}
              <a className="btn w-full justify-start" href={doc("pension")} target="_blank" rel="noopener"><PiggyBank size={15} /> Pension schedule</a>
              <a className="btn w-full justify-start" href={doc("payslips")} target="_blank" rel="noopener"><Printer size={15} /> All payslips (one per page)</a>
            </div>
            <details className="mt-4"><summary className="cursor-pointer text-[12.5px] link">Data files (CSV)</summary><div className="mt-2 space-y-1.5 text-[12.5px]">
              {d.canBank && <a className="link block" href={file("bank")}>Bank transfer file</a>}
              <a className="link block" href={file("pension")}>Pension contributions</a>
              <a className="link block" href={file("register")}>Payroll register</a>
            </div></details>
            <p className="text-[12px] text-ink-3 mt-3">Set your letterhead in Settings → Letterhead. Every print and download is recorded in the audit log.</p>
          </Card>}
          {d.canCancel && <Card title="Cancel payroll"><GenericForm idPrefix="cancel" cols={1} danger action={cancelAction.bind(null, ctx.org.slug, run.id)} submit="Cancel this payroll" fields={[{ name: "reason", label: "Reason", placeholder: "e.g. Wrong month, prepared again" }]} /></Card>}
        </div>
        {banks.length > 0 && <div className="mt-6"><Card pad={false} title="Transfer sheets by bank" description="One sheet and one letter for each bank, with account numbers. Each bank gets only its own customers. Downloads are recorded in the audit log.">
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Bank</th><th className="text-right">Employees</th><th className="text-right">Amount</th><th></th></tr></thead>
            <tbody>{banks.map((b) => (
              <tr key={b.bank}><td className="font-medium">{b.bank}{b.bank === "No bank details" && <div className="text-[12px] text-danger font-normal">Add their bank details on the employee record before paying.</div>}</td>
                <td className="text-right num">{b.count}</td><td className="text-right"><Money v={b.total} c={cur} /></td>
                <td className="text-right whitespace-nowrap">{b.bank !== "No bank details" && <span className="inline-flex gap-1.5">
                  <a className="btn btn-sm" href={`${doc("transfer")}&bank=${encodeURIComponent(b.bank)}`}><FileSpreadsheet size={14} /> Excel</a>
                  <a className="btn btn-sm" href={`${doc("bank-letter")}&bank=${encodeURIComponent(b.bank)}`} target="_blank" rel="noopener"><Landmark size={14} /> Letter</a></span>}</td></tr>))}</tbody></table></div>
        </Card></div>}
      </div>
    </>
  );
}
