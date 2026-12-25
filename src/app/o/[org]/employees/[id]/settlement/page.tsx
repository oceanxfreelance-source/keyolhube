import Link from "next/link";
import { FileText, Receipt } from "lucide-react";
import { orgPage } from "@/lib/page";
import { fmt, m } from "@/lib/money";
import { getSettlement, SETTLEMENT_STATUS_LABEL } from "@/modules/hr/settlement";
import { todayIn } from "@/modules/hr/service";
import { ActionButton } from "@/ui/ConfirmButton";
import { Card, EmptyState, formatDate, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { addLineAction, approveSettlementAction, cancelSettlementAction, paySettlementAction, recalcSettlementAction, removeLineAction, startSettlementAction } from "./actions";

export const metadata = { title: "Final settlement" };
const tone = (s: string) => (s === "paid" ? "approved" : s === "approved" ? "active" : s === "draft" ? "pending" : "cancelled");

export default async function SettlementPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`, slug = ctx.org.slug, tz = ctx.org.timeZone, cur = ctx.org.baseCurrency;
  let data; try { data = await getSettlement(ctx, id); } catch { return <><PageHeader title="Final settlement" /><Card><EmptyState title="Not available">Payroll prepares final settlements.</EmptyState></Card></>; }
  const { emp, settlement: s, names, can } = data;
  const crumbs = [{ label: "Overview", href: base }, { label: "Employees", href: `${base}/employees` }, { label: emp.fullName, href: `${base}/employees/${emp.id}` }, { label: "Final settlement" }];
  const header = <PageHeader title={`Final settlement: ${emp.fullName}`} description={`${emp.employeeNo}${emp.jobTitle ? ` · ${emp.jobTitle}` : ""} · joined ${formatDate(emp.joinDate, tz)}`} crumbs={crumbs}
    actions={s ? <a className="btn" href={`/api/orgs/${slug}/employees/${emp.id}/settlement`} target="_blank" rel="noreferrer"><FileText size={16} /> Statement PDF</a> : undefined} />;

  if (!s) return (
    <>{header}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <Card className="lg:col-span-2" title="Prepare the final settlement" description="Everything is worked out from their records with the same rules as payroll. You can add other items afterwards, and someone else approves it.">
          {can.start ? <GenericForm idPrefix="fs" action={startSettlementAction.bind(null, slug, emp.id)} submit="Prepare settlement" fields={[
            { name: "lastWorkingDay", label: "Last working day", type: "date", defaultValue: emp.terminationDate ?? todayIn(tz), required: true },
            { name: "noticeDaysInLieu", label: "Pay in lieu of notice (working days)", type: "number", hint: "Leave empty if they served their notice", placeholder: "0" },
            { name: "reason", label: "Reason for leaving", type: "textarea", defaultValue: emp.terminationReason, full: true, placeholder: "Resigned / end of contract / dismissed (with the details)" },
          ]} /> : <Notice>You need payroll and salary access to prepare a settlement.</Notice>}
          {emp.status !== "terminated" && can.start && <p className="text-[12.5px] text-ink-3 mt-3">This also records them as leaving on that date.</p>}
        </Card>
        <Card title="What is included">
          <ul className="list-disc pl-5 space-y-1.5 text-[13px] text-ink-2">
            <li>Salary and allowances up to the last working day, with overtime, unpaid leave and absence from attendance. Skipped if that month&apos;s payroll already paid them, and left out of later payroll if paid here.</li>
            <li>Unused annual leave, accrued pro rata for this year, at the payroll daily rate.</li>
            <li>Pay in lieu of notice, if you enter days.</li>
            <li>Pension on the last month&apos;s pay.</li>
            <li>The whole remaining balance of loans and advances.</li>
            <li>Anything else you add: gratuity, air ticket, bonus, unreturned items…</li>
          </ul>
        </Card>
      </div>
    </>
  );

  const earnings = s.lines.map((l, i) => ({ ...l, i })).filter((l) => l.kind === "earning");
  const deductions = s.lines.map((l, i) => ({ ...l, i })).filter((l) => l.kind === "deduction");
  const Rows = ({ rows }: { rows: typeof earnings }) => <>{rows.map((l) => (
    <tr key={l.i}><td className="font-medium">{l.label}{!l.auto && <span className="ml-2 text-[11px] text-ink-3">added</span>}</td><td className="text-[12.5px] text-ink-3">{l.note}</td>
      <td className="text-right num">{fmt(l.amount)}</td>
      <td className="w-20 text-right">{can.edit && !l.auto && <ActionButton label="Remove" confirm="Remove this line?" action={removeLineAction.bind(null, slug, emp.id, s.id, l.i)} />}</td></tr>))}</>;

  return (
    <>{header}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card pad={false}>
            <div className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap border-b border-line">
              <div className="flex items-center gap-3"><Receipt size={18} className="text-brand" /><div><div className="font-semibold">Last working day {formatDate(s.lastWorkingDay, tz)}</div><div className="text-[12.5px] text-ink-3">{s.reason}</div></div></div>
              <StatusBadge status={tone(s.status)} label={SETTLEMENT_STATUS_LABEL[s.status]} />
            </div>
            <div className="overflow-x-auto"><table className="table">
              <thead><tr><th>What is paid</th><th>Details</th><th className="text-right">{cur}</th><th></th></tr></thead>
              <tbody><Rows rows={earnings} /><tr className="font-semibold"><td colSpan={2}>Total paid</td><td className="text-right num">{fmt(s.totalEarnings)}</td><td></td></tr></tbody>
              <thead><tr><th>What is deducted</th><th></th><th></th><th></th></tr></thead>
              <tbody>{deductions.length ? <Rows rows={deductions} /> : <tr><td colSpan={4} className="text-ink-3">Nothing</td></tr>}<tr className="font-semibold"><td colSpan={2}>Total deducted</td><td className="text-right num">{fmt(s.totalDeductions)}</td><td></td></tr></tbody>
            </table></div>
            <div className="px-5 py-4 border-t border-line flex items-center justify-between"><span className="text-[15px] font-semibold">Net payable</span><span className={`text-[22px] font-semibold num ${m(s.net).lt(0) ? "text-danger" : ""}`}>{fmt(s.net, cur)}</span></div>
            {m(s.employerPension).gt(0) && <p className="px-5 pb-4 text-[12.5px] text-ink-3">Employer pension for the last month, paid to the pension office separately: {fmt(s.employerPension, cur)}.</p>}
          </Card>
          {can.edit && <Card title="Add another item" description="For example end-of-service gratuity, air ticket, bonus, or unreturned uniform or equipment.">
            <GenericForm idPrefix="ln" cols={3} resetOnSuccess action={addLineAction.bind(null, slug, emp.id, s.id)} submit="Add" fields={[
              { name: "kind", label: "Type", type: "select", options: [{ value: "earning", label: "Pay to them" }, { value: "deduction", label: "Deduct" }] },
              { name: "label", label: "Description", required: true }, { name: "amount", label: `Amount (${cur})`, type: "money", required: true },
              { name: "note", label: "Details (optional)", full: true },
            ]} />
          </Card>}
        </div>
        <div className="space-y-6">
          <Card title="Progress">
            <ol className="space-y-3 text-[13px]">
              <li><b>Prepared</b> by {names[s.preparedBy] ?? "—"}<div className="text-ink-3 text-[12px]">{formatDate(s.createdAt.toISOString().slice(0, 10), tz)}</div></li>
              <li className={s.approvedBy ? "" : "text-ink-3"}><b>Approved</b> {s.approvedBy ? `by ${names[s.approvedBy] ?? "—"}` : "— waiting"}{s.approvedAt && <div className="text-ink-3 text-[12px]">{formatDate(s.approvedAt.toISOString().slice(0, 10), tz)}</div>}</li>
              <li className={s.paidAt ? "" : "text-ink-3"}><b>Paid</b> {s.paidAt ? `ref. ${s.paymentReference}` : "— not yet"}{s.paidAt && <div className="text-ink-3 text-[12px]">{formatDate(s.paidAt.toISOString().slice(0, 10), tz)} by {names[s.paidBy ?? ""] ?? "—"}</div>}</li>
            </ol>
            <div className="mt-4 space-y-3">
              {can.approve && <ActionButton className="btn btn-primary w-full" label={`Approve ${fmt(s.net, cur)}`} confirm="Approve this settlement? It will be locked." action={approveSettlementAction.bind(null, slug, emp.id, s.id)} />}
              {can.approveBlocked && <Notice tone="amber">You prepared this settlement, so someone else must approve it.</Notice>}
              {can.pay && <GenericForm idPrefix="pay" cols={1} action={paySettlementAction.bind(null, slug, emp.id, s.id)} submit="Mark paid" fields={[{ name: "reference", label: "Payment reference", placeholder: "Bank transfer or cheque no.", required: true }]} />}
              {s.status === "paid" && <Notice tone="green">Paid. Their recurring allowances and deductions have been stopped. Print the statement for them to sign.</Notice>}
            </div>
          </Card>
          {can.edit && <Card title="Recalculate" description="After changing leave, attendance or deductions, or to change the date.">
            <GenericForm idPrefix="rc" cols={1} action={recalcSettlementAction.bind(null, slug, emp.id, s.id)} submit="Recalculate" fields={[
              { name: "lastWorkingDay", label: "Last working day", type: "date", defaultValue: s.lastWorkingDay },
              { name: "noticeDaysInLieu", label: "Notice in lieu (working days)", type: "number", defaultValue: String(Number(s.noticeDaysInLieu)) },
            ]} />
          </Card>}
          {can.cancel && <Card title="Cancel settlement"><details><summary className="cursor-pointer text-[13px] link">Cancel…</summary><div className="mt-3">
            <GenericForm idPrefix="cx" cols={1} danger action={cancelSettlementAction.bind(null, slug, emp.id, s.id)} submit="Cancel settlement" fields={[{ name: "reason", label: "Reason", required: true }]} /></div></details></Card>}
          <Link className="link text-[13px]" href={`${base}/employees/${emp.id}`}>← Back to {emp.fullName}</Link>
        </div>
      </div>
    </>
  );
}
