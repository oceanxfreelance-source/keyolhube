import { add, fmt } from "@/lib/money";
import Link from "next/link";
import { Download, HandCoins, Wallet } from "lucide-react";
import { CountUp } from "@/ui/CountUp";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { autoPrepareInfo, getPayrollSettings, listRuns, monthLabel, myPayslips, payrollMonths, PAYROLL_STATUS_LABEL } from "@/modules/payroll/service";
import { mySalary, todayIn } from "@/modules/hr/service";
import { payPeriod, periodText } from "@/modules/payroll/calc";
import { listSettlements, SETTLEMENT_STATUS_LABEL } from "@/modules/hr/settlement";
import { Card, EmptyState, formatDate, Money, Notice, PageHeader, SectionHead, StatusBadge } from "@/ui/core";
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
  const [mine, runs, used, auto, leavers, salary, pset] = await Promise.all([myPayslips(ctx), staff ? listRuns(ctx) : null, staff ? payrollMonths(ctx) : null, staff ? autoPrepareInfo(ctx) : null, staff ? listSettlements(ctx) : null, ctx.features.has("hr") ? mySalary(ctx) : null, staff ? getPayrollSettings(ctx) : null]);
  const startDay = pset?.payPeriodStartDay ?? 1;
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
          {salary && <section className="card p-4 rise" style={{ "--i": 1 } as React.CSSProperties}>
            <SectionHead title="My salary" />
            <div className="flex items-end justify-between gap-3"><div><div className="text-[12px] text-ink-3">Every month, before deductions</div><div className="text-[24px] font-semibold num leading-tight">{ctx.org.baseCurrency} <CountUp value={Number(salary.total)} decimals={2} /></div></div></div>
            <div className="mt-3 flex h-2.5 rounded-full overflow-hidden bg-surface-2"><div className="grow-x flex w-full">{[salary.basic, ...salary.allowances.map((a) => a.amount)].map((v, i) => <div key={i} style={{ width: `${(Number(v) / Number(salary.total)) * 100}%`, background: ["#2563eb", "#14b8a6", "#f59e0b", "#8b5cf6", "#ec4899", "#0ea5e9"][i % 6] }} />)}</div></div>
            <ul className="mt-3 space-y-1.5 text-[13px]">{[{ name: "Basic salary", amount: salary.basic }, ...salary.allowances].map((a, i) => <li key={i} className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: ["#2563eb", "#14b8a6", "#f59e0b", "#8b5cf6", "#ec4899", "#0ea5e9"][i % 6] }} /><span className="flex-1">{a.name}</span><span className="num font-medium">{fmt(a.amount)}</span></li>)}</ul>
            <p className="text-[11.5px] text-ink-3 mt-2.5">Pension and other deductions are shown on each payslip.</p>
          </section>}
          {mine === null || mine.length === 0 ? <Card title="My payslips">
            <p className="text-[13px] text-ink-3">{mine === null ? "Your user account is not linked to an employee record, so there are no payslips to show." : "No payslips yet. They appear here once a payroll is approved."}</p>
          </Card> : <div className="space-y-4">
            <section className="rounded-3xl text-white p-5 bg-gradient-to-br from-[#0a2746] via-[#14457f] to-[#0f766e] relative overflow-hidden rise sheen">
              <div aria-hidden className="orb absolute -right-12 -top-12 size-44 rounded-full bg-white/8" /><div aria-hidden className="absolute right-16 -bottom-16 size-36 rounded-full bg-white/5" />
              <div className="relative flex items-start justify-between gap-3">
                <div><div className="text-[12px] text-white/65">Latest payslip</div><div className="font-semibold text-[17px]">{monthLabel(mine[0]!.period)}</div></div>
                <a className="h-9 px-3 rounded-xl bg-white/15 hover:bg-white/25 inline-flex items-center gap-1.5 text-[13px] font-medium" href={`/api/orgs/${ctx.org.slug}/payslips/${mine[0]!.id}`} target="_blank" rel="noopener"><Download size={14} /> PDF</a>
              </div>
              <div className="relative mt-4 text-[12px] text-white/65">Net pay</div>
              <div className="relative text-[32px] font-semibold num tracking-tight leading-tight"><span className="text-[15px] text-white/65 font-medium mr-1.5">{ctx.org.baseCurrency}</span><CountUp value={Number(mine[0]!.net)} decimals={2} /></div>
              {Number(mine[0]!.gross) > 0 && <div className="relative mt-3"><div className="flex h-2 rounded-full overflow-hidden bg-white/15"><div className="grow-x flex w-full"><div className="bg-[#34d399]" style={{ width: `${(Number(mine[0]!.net) / Number(mine[0]!.gross)) * 100}%` }} /><div className="bg-[#fb7185]" style={{ width: `${(Number(mine[0]!.deductions) / Number(mine[0]!.gross)) * 100}%` }} /></div></div>
                <div className="mt-1.5 flex justify-between text-[11px] text-white/65"><span>Take-home {Math.round((Number(mine[0]!.net) / Number(mine[0]!.gross)) * 100)}%</span><span>Deductions {Math.round((Number(mine[0]!.deductions) / Number(mine[0]!.gross)) * 100)}%</span></div></div>}
              <div className="relative mt-4 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-white/10 px-3 py-2.5"><div className="text-[11.5px] text-white/65">Earnings</div><div className="font-semibold num">{fmt(mine[0]!.gross)}</div></div>
                <div className="rounded-xl bg-white/10 px-3 py-2.5"><div className="text-[11.5px] text-white/65">Deductions</div><div className="font-semibold num">{fmt(mine[0]!.deductions)}</div></div>
              </div>
            </section>
            <section>
              <SectionHead title="My payslips" count={mine.length} />
              <ul className="card divide-y divide-line overflow-hidden">{mine.map((s) => (
                <li key={s.id} className="rise grid grid-cols-[40px_1fr_auto_36px] items-center gap-3 px-4 h-[66px]" style={{ "--i": Math.min(mine.indexOf(s), 8) + 2 } as React.CSSProperties}>
                  <span className="size-10 rounded-xl bg-success-soft text-success grid place-items-center"><Wallet size={18} /></span>
                  <span className="min-w-0"><span className="block font-semibold text-[14px] truncate">{monthLabel(s.period)}</span><span className="block mt-0.5"><StatusBadge status={tone(s.status)} label={PAYROLL_STATUS_LABEL[s.status]} /></span></span>
                  <span className="text-right"><span className="block text-[11px] text-ink-3">Net pay</span><span className="block font-semibold num text-[14px]">{fmt(s.net)}</span></span>
                  <a className="size-9 rounded-xl grid place-items-center bg-surface-2 text-ink-2 hover:text-accent" aria-label={`Download ${monthLabel(s.period)} payslip`} href={`/api/orgs/${ctx.org.slug}/payslips/${s.id}`} target="_blank" rel="noopener"><Download size={16} /></a>
                </li>))}</ul>
            </section>
          </div>}
        </div>
        {staff && <div className="space-y-6">
          <Link href={`${base}/payroll/service-charge`} className="card p-4 flex items-center gap-3 hover:border-accent"><HandCoins size={20} className="text-accent" /><div><div className="font-semibold text-[14px]">Service charge</div><div className="text-[12.5px] text-ink-3">Share it by days worked or points, then pay it with salaries.</div></div></Link>
          {can(ctx, "payroll.prepare") && !ctx.support ? <Card title="Prepare payroll" description="Payslips are calculated from employee records, approved leave and attendance. You can adjust them before approval.">
            <GenericForm idPrefix="run" cols={1} action={createRunAction.bind(null, ctx.org.slug)} submit="Prepare payroll" fields={[
              { name: "month", label: "Month", type: "select", options: months.map((mm) => { const pp = payPeriod(mm, startDay); return { value: mm, label: startDay > 1 ? `${monthLabel(`${mm}-01`)} (${periodText(pp.start, pp.end, " to ")})` : monthLabel(`${mm}-01`) }; }), defaultValue: months.includes(thisMonth) ? thisMonth : months[0] },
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
