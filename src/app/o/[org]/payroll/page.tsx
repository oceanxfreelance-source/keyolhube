import { add } from "@/lib/money";
import Link from "next/link";
import { Download, HandCoins, Wallet } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { autoPrepareInfo, listRuns, monthLabel, myPayslips, payrollMonths, PAYROLL_STATUS_LABEL } from "@/modules/payroll/service";
import { todayIn } from "@/modules/hr/service";
import { listSettlements, SETTLEMENT_STATUS_LABEL } from "@/modules/hr/settlement";
import { Card, EmptyState, formatDate, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { autoPrepareAction, createRunAction } from "./actions";

export const metadata = { title: "Payroll" };
const tone = (s: string) => (s === "paid" ? "completed" : s === "approved" ? "approved" : s === "draft" ? "draft" : "cancelled");

export default async function Payroll({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Payroll" description="Monthly pay, pension and payslips." crumbs={[{ label: "Overview", href: base }, { label: "Payroll" }]} />;
  if (!ctx.features.has("payroll")) return <>{header}<Card><EmptyState title="Payroll is not part of your plan" /></Card></>;
  const staff = can(ctx, "payroll.prepare") || can(ctx, "payroll.approve") || !!ctx.support;
  const [mine, runs, used, auto, leavers] = await Promise.all([myPayslips(ctx), staff ? listRuns(ctx) : null, staff ? payrollMonths(ctx) : null, staff ? autoPrepareInfo(ctx) : null, staff ? listSettlements(ctx) : null]);
  const thisMonth = todayIn(ctx.org.timeZone).slice(0, 7);
  const months = Array.from({ length: 14 }, (_, i) => { const d = new Date(`${thisMonth}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1 - i); return d.toISOString().slice(0, 7); }).filter((mm) => !used?.includes(mm));
  return (
    <>
      {header}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {runs && <Card title="Payroll runs" pad={false}>
            {runs.length === 0 ? <EmptyState icon={<Wallet size={20} />} title="No payroll yet">Prepare your first month on the right.</EmptyState> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Month</th><th className="max-xl:hidden">Run</th><th className="text-right">People</th><th className="text-right">Gross</th><th className="text-right">Net pay</th><th className="text-right max-lg:hidden">Pension</th><th>Status</th></tr></thead>
                <tbody>{runs.map((r) => <tr key={r.id}><td className="whitespace-nowrap"><Link className="link font-medium" href={`${base}/payroll/${r.id}`}>{monthLabel(r.periodStart)}</Link></td><td className="num text-[12.5px] whitespace-nowrap max-xl:hidden">{r.runNo}</td><td className="text-right num">{r.employees}</td>
                  <td className="text-right"><Money v={r.gross} /></td><td className="text-right font-semibold"><Money v={r.net} /></td><td className="text-right max-lg:hidden"><Money v={add(r.pensionEmployee, r.pensionEmployer)} /></td>
                  <td><StatusBadge status={tone(r.status)} label={PAYROLL_STATUS_LABEL[r.status]} /></td></tr>)}</tbody></table></div>
            )}
          </Card>}
          {leavers && leavers.length > 0 && <Card title="Final settlements" description="Leavers' final pay. Start one from the employee's profile." pad={false}>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Employee</th><th>Last working day</th><th className="text-right">Net payable</th><th>Status</th></tr></thead>
              <tbody>{leavers.map((x) => <tr key={x.id}><td><Link className="link font-medium" href={`${base}/employees/${x.employeeId}/settlement`}>{x.name}</Link><div className="text-[11.5px] text-ink-3 num">{x.employeeNo}</div></td>
                <td className="whitespace-nowrap">{formatDate(x.lastWorkingDay, "UTC")}</td><td className="text-right font-semibold"><Money v={x.net} /></td><td><StatusBadge status={x.status === "paid" ? "approved" : x.status === "approved" ? "active" : "pending"} label={SETTLEMENT_STATUS_LABEL[x.status]} /></td></tr>)}</tbody></table></div>
          </Card>}
          <Card title="My payslips" pad={false}>
            {mine === null ? <p className="p-5 text-[13px] text-ink-3">Your user account is not linked to an employee record, so there are no payslips to show.</p> : mine.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No payslips yet. They appear here once a payroll is approved.</p> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Month</th><th className="text-right max-sm:hidden">Gross</th><th className="text-right max-sm:hidden">Deductions</th><th className="text-right">Net pay</th><th className="max-sm:hidden">Status</th><th></th></tr></thead>
                <tbody>{mine.map((s) => <tr key={s.id}><td className="font-medium">{monthLabel(s.period)}</td><td className="text-right max-sm:hidden"><Money v={s.gross} /></td><td className="text-right max-sm:hidden"><Money v={s.deductions} /></td><td className="text-right font-semibold"><Money v={s.net} c={ctx.org.baseCurrency} /></td>
                  <td className="max-sm:hidden"><StatusBadge status={tone(s.status)} label={PAYROLL_STATUS_LABEL[s.status]} /></td><td><a className="btn btn-sm" href={`/api/orgs/${ctx.org.slug}/payslips/${s.id}`} target="_blank" rel="noopener"><Download size={14} /> PDF</a></td></tr>)}</tbody></table></div>
            )}
          </Card>
        </div>
        {staff && <div className="space-y-6">
          <Link href={`${base}/payroll/service-charge`} className="card p-4 flex items-center gap-3 hover:border-accent"><HandCoins size={20} className="text-accent" /><div><div className="font-semibold text-[14px]">Service charge</div><div className="text-[12.5px] text-ink-3">Share it by days worked or points, then pay it with salaries.</div></div></Link>
          {can(ctx, "payroll.prepare") && !ctx.support ? <Card title="Prepare payroll" description="Payslips are calculated from employee records, approved leave and attendance. You can adjust them before approval.">
            <GenericForm idPrefix="run" cols={1} action={createRunAction.bind(null, ctx.org.slug)} submit="Prepare payroll" fields={[
              { name: "month", label: "Month", type: "select", options: months.map((mm) => ({ value: mm, label: monthLabel(`${mm}-01`) })), defaultValue: months.includes(thisMonth) ? thisMonth : months[0] },
              { name: "notes", label: "Notes (optional)", type: "textarea" },
            ]} />
          </Card> : <Notice>Payroll is prepared by HR or the payroll officer. You can approve it when it is ready.</Notice>}
          {auto && <Card title="Automatic monthly payroll" description="Each month's payroll is drafted for you on the day you choose, with recurring allowances and deductions already applied. You only review and approve.">
            {auto.day ? <p className="text-[13px] mb-3">On: drafted on day <b>{auto.day}</b> of each month, in the name of {auto.by ?? "—"}, so someone else approves it.</p> : <p className="text-[13px] text-ink-3 mb-3">Off: payroll is prepared by hand.</p>}
            {can(ctx, "payroll.prepare") && !ctx.support && <GenericForm idPrefix="auto" cols={1} action={autoPrepareAction.bind(null, ctx.org.slug)} submit="Save" fields={[
              { name: "day", label: "Draft automatically on", type: "select", defaultValue: auto.day ? String(auto.day) : "", options: [{ value: "", label: "Off" }, ...Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1} of the month` }))] },
            ]} />}
          </Card>}
          <Card title="How payroll works here">
            <ol className="list-decimal pl-5 space-y-1.5 text-[13px] text-ink-2">
              <li>Prepare: payslips are calculated for everyone employed in the month.</li>
              <li>Adjust: add bonuses, deductions or income tax; recalculate after late leave or attendance changes.</li>
              <li>Approve: someone other than the preparer checks and approves. Payslips are then frozen and employees can see theirs.</li>
              <li>Pay: download the bank file, pay in your bank, and mark the payroll paid. Download the pension file for MRPS.</li>
            </ol>
          </Card>
        </div>}
      </div>
    </>
  );
}
