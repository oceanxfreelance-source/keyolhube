import Link from "next/link";
import { ChevronLeft, ChevronRight, FileText, HandCoins } from "lucide-react";
import { orgPage } from "@/lib/page";
import { fmt, m } from "@/lib/money";
import { can } from "@/modules/access/context";
import { todayIn } from "@/modules/hr/service";
import { getServiceCharge, listServiceCharge, SC_STATUS_LABEL } from "@/modules/payroll/service-charge";
import { ActionButton } from "@/ui/ConfirmButton";
import { Card, EmptyState, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { approveScAction, cancelScAction, prepareScAction } from "./actions";

export const metadata = { title: "Service charge" };
const label = (mm: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${mm}-01T00:00:00Z`));
const shift = (mm: string, n: number) => { const d = new Date(`${mm}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

export default async function ServiceCharge({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ month?: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`, slug = ctx.org.slug, cur = ctx.org.baseCurrency;
  const sp = await searchParams;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? sp.month! : todayIn(ctx.org.timeZone).slice(0, 7);
  const header = <PageHeader title="Service charge" description="Share the month's service charge fairly, show staff how it was worked out, and pay it with salaries."
    crumbs={[{ label: "Overview", href: base }, { label: "Payroll", href: `${base}/payroll` }, { label: "Service charge" }]} />;
  if (!ctx.features.has("payroll") || !(can(ctx, "payroll.prepare") || can(ctx, "payroll.approve"))) return <>{header}<Card><EmptyState title="Payroll prepares the service charge" /></Card></>;
  const [{ month: x, shares, locked, names }, history] = await Promise.all([getServiceCharge(ctx, month), listServiceCharge(ctx)]);
  const prep = can(ctx, "payroll.prepare") && can(ctx, "hr.salary") && !ctx.support;
  const draft = x?.status === "draft";
  const mayApprove = draft && can(ctx, "payroll.approve") && !ctx.support && !locked && !(x!.preparedBy === ctx.user.id && ctx.approvalsRequired);
  const eligible = shares.filter((s) => !s.excludedReason), excluded = shares.filter((s) => s.excludedReason);
  const avg = eligible.length ? m(x!.distributed).div(eligible.length) : m(0);
  return (
    <>{header}
      <div className="flex items-center gap-2 mb-5">
        <Link className="btn btn-sm" aria-label="Previous month" href={`${base}/payroll/service-charge?month=${shift(month, -1)}`}><ChevronLeft size={15} /></Link>
        <span className="font-semibold text-[15px] px-2 min-w-[150px] text-center">{label(month)}</span>
        <Link className="btn btn-sm" aria-label="Next month" href={`${base}/payroll/service-charge?month=${shift(month, 1)}`}><ChevronRight size={15} /></Link>
        {x && <StatusBadge status={x.status === "approved" ? "approved" : "pending"} label={SC_STATUS_LABEL[x.status]} />}
        {x && <a className="btn btn-sm ml-auto" href={`/api/orgs/${slug}/service-charge?month=${month}`} target="_blank" rel="noreferrer"><FileText size={14} /> Notice-board sheet</a>}
      </div>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {x && <div className="grid sm:grid-cols-3 gap-4">
            <div className="card p-4"><div className="text-[12.5px] text-ink-2">Collected</div><div className="text-[22px] font-semibold num">{fmt(x.amount, cur)}</div></div>
            <div className="card p-4"><div className="text-[12.5px] text-ink-2">Shared among</div><div className="text-[22px] font-semibold num">{x.people} <span className="text-[13px] font-normal text-ink-3">people</span></div></div>
            <div className="card p-4"><div className="text-[12.5px] text-ink-2">Average share</div><div className="text-[22px] font-semibold num">{fmt(avg.toFixed(2), cur)}</div></div>
          </div>}
          <Card pad={false} title={x ? "Shares" : `No service charge for ${label(month)} yet`}
            description={x ? `${x.basis === "attendance" ? `By days worked${x.includePaidLeave ? " (paid leave counts)" : ""}` : "By days employed"}${x.weighting === "points" ? " × points" : ", equal per day"}${x.minDays ? ` · minimum ${x.minDays} days` : ""}${x.excludeProbation ? " · probation excluded" : ""}. Shares add up exactly to the amount.` : undefined}>
            {!x ? <EmptyState icon={<HandCoins size={20} />} title="Enter the amount collected">Fill in the form to work out everyone&apos;s share.</EmptyState> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Employee</th><th>Department</th><th className="text-right">Days</th>{x.weighting === "points" && <th className="text-right">Points</th>}<th className="text-right">Share ({cur})</th></tr></thead>
                <tbody>{eligible.map((s) => <tr key={s.employeeId}><td><Link className="link font-medium" href={`${base}/employees/${s.employeeId}`}>{s.name}</Link><div className="text-[11.5px] text-ink-3">{s.jobTitle ?? s.no}</div></td><td>{s.department ?? "—"}</td>
                  <td className="text-right num">{Number(s.days)}</td>{x.weighting === "points" && <td className="text-right num">{Number(s.points)}</td>}<td className="text-right num font-semibold">{fmt(s.amount)}</td></tr>)}
                  <tr className="font-semibold"><td colSpan={x.weighting === "points" ? 4 : 3}>Total</td><td className="text-right num">{fmt(x.distributed)}</td></tr></tbody></table>
                {excluded.length > 0 && <div className="px-5 py-3 border-t border-line text-[12.5px] text-ink-3"><b className="text-ink-2">Not included:</b> {excluded.map((s) => `${s.name} (${s.excludedReason})`).join(" · ")}</div>}
              </div>)}
          </Card>
        </div>
        <div className="space-y-6">
          {x && <Card title="Approval">
            <p className="text-[13px] text-ink-2">Prepared by {names[x.preparedBy] ?? "—"}.{x.approvedBy && <> Approved by {names[x.approvedBy] ?? "—"}.</>}</p>
            <div className="mt-3 space-y-3">
              {mayApprove && <ActionButton className="btn btn-primary w-full" label={`Approve ${fmt(x.amount, cur)}`} confirm="Approve these shares? Staff will be told their share." action={approveScAction.bind(null, slug, x.id)} />}
              {draft && x.preparedBy === ctx.user.id && ctx.approvalsRequired && can(ctx, "payroll.approve") && <Notice tone="amber">You prepared this, so someone else must approve it.</Notice>}
              {x.status === "approved" && <Notice tone="green">{locked ? `Paid through payroll ${locked.no}.` : "Approved. Prepare or recalculate this month's payroll and the shares appear on the payslips."}</Notice>}
              {locked && draft && <Notice tone="amber">Payroll {locked.no} for this month is already {locked.status}, so this can no longer be approved.</Notice>}
              {!locked && !ctx.support && (can(ctx, "payroll.approve") || draft) && <details><summary className="cursor-pointer text-[13px] link">Cancel…</summary><div className="mt-2">
                <GenericForm idPrefix="scx" cols={1} danger action={cancelScAction.bind(null, slug, x.id)} submit="Cancel service charge" fields={[{ name: "reason", label: "Reason", required: true }]} /></div></details>}
            </div>
          </Card>}
          {prep && !locked && (!x || draft) && <Card title={x ? "Recalculate" : "Work out the shares"} description="Set each person's points on their employee record (1 standard, 0 not eligible).">
            <GenericForm idPrefix="sc" cols={1} action={prepareScAction.bind(null, slug)} submit={x ? "Recalculate" : "Work out shares"} fields={[
              { name: "month", type: "hidden", value: month },
              { name: "amount", label: `Service charge collected (${cur})`, type: "money", defaultValue: x?.amount ?? "", required: true },
              { name: "basis", label: "Share by", type: "select", defaultValue: x?.basis ?? "attendance", options: [{ value: "attendance", label: "Days worked (attendance)" }, { value: "employed", label: "Days employed in the month" }] },
              { name: "weighting", label: "Weighting", type: "select", defaultValue: x?.weighting ?? "equal", options: [{ value: "equal", label: "Equal for everyone per day" }, { value: "points", label: "By points (e.g. supervisors 1.5)" }] },
              { name: "includePaidLeave", label: "Paid leave counts as days worked", type: "checkbox", defaultChecked: x?.includePaidLeave ?? true },
              { name: "excludeProbation", label: "Leave out staff on probation", type: "checkbox", defaultChecked: x?.excludeProbation ?? false },
              { name: "minDays", label: "Minimum days to qualify", type: "number", defaultValue: String(x?.minDays ?? 0) },
              { name: "notes", label: "Notes (optional)", type: "textarea", defaultValue: x?.notes },
            ]} />
          </Card>}
          {history.length > 0 && <Card title="Recent months" pad={false}><ul className="divide-y divide-line">{[...history].reverse().slice(0, 12).map((h) => (
            <li key={h.id} className="px-5 py-2.5 flex items-center justify-between text-[13px]"><Link className="link" href={`${base}/payroll/service-charge?month=${h.periodStart.slice(0, 7)}`}>{label(h.periodStart.slice(0, 7))}</Link>
              <span className="num">{fmt(h.amount, cur)} <span className="text-ink-3">· {SC_STATUS_LABEL[h.status]}</span></span></li>))}</ul></Card>}
        </div>
      </div>
    </>
  );
}
