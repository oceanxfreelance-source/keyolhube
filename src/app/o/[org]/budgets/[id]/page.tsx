import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { lineDetail } from "@/modules/budgets/service";
import { listMembers } from "@/modules/members/service";
import { Card, formatDateTime, Money, PageHeader, StatusBadge, UsageBar } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { adjustmentAction, lineStatusAction, updateLineAction } from "../actions";

const LABEL: Record<string, string> = { allocation: "Original allocation", revision: "Revision", supplementary: "Supplementary allocation", transfer_in: "Transfer in", transfer_out: "Transfer out", commitment: "Commitment (approved purchase)", commitment_release: "Commitment released", expenditure: "Expenditure", payment: "Payment" };

export default async function LinePage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const { line, ledger, adjustments, transfers } = await lineDetail(ctx, id);
  const base = `/o/${ctx.org.slug}`;
  const manage = can(ctx, "budgets.manage") && !ctx.support;
  const approve = can(ctx, "budgets.approve") && !ctx.support;
  const members = manage && can(ctx, "members.view") ? (await listMembers(ctx)).members.filter((x) => x.status === "active") : [];
  const b = line.balance, c = line.currency;
  const rows: [string, string, string?][] = [["Current allocation", b.allocation, "Original + revisions + supplementary + transfers"], ["Requested", b.requested, "Submitted requests awaiting approval (not deducted)"], ["Committed", b.commitment, "Approved purchases not yet recognised as spent"], ["Spent", b.expenditure], ["Paid", b.paid], ["Unpaid", b.unpaid, "Spent but not yet paid"], ["Available", b.available, "Allocation − committed − spent"]];
  return (
    <>
      <PageHeader title={`${line.code} · ${line.codeName}`} description={`${line.financialYear}${line.departmentName ? ` · ${line.departmentName}` : ""}${line.projectCode ? ` · Project ${line.projectCode}` : ""} · ${c}`}
        crumbs={[{ label: "Budgets", href: `${base}/budgets?fy=${line.financialYearId}` }, { label: line.code }]}
        actions={<StatusBadge status={line.status === "open" ? "active" : line.status === "frozen" ? "pending" : "cancelled"} label={line.status} />} />
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Balance">
            <div className="mb-4"><UsageBar used={Number(b.commitment) + Number(b.expenditure)} committed={Number(b.commitment)} total={Number(b.allocation)} /></div>
            <dl className="divide-y divide-line">{rows.map(([k, v, hint]) => (
              <div key={k} className="flex items-center justify-between py-2.5"><dt><div className={k === "Available" ? "font-semibold" : ""}>{k}</div>{hint && <div className="text-[12px] text-ink-3">{hint}</div>}</dt><dd className={k === "Available" ? "font-semibold text-[15px]" : ""}><Money v={v} c={c} /></dd></div>
            ))}</dl>
          </Card>
          <Card title="Ledger" description="Every movement on this line, newest first. Entries cannot be edited or deleted." pad={false}>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>When</th><th>Entry</th><th>Note</th><th>By</th><th className="text-right">Amount</th></tr></thead>
              <tbody>{ledger.map(({ e, by }) => (
                <tr key={e.seq}><td className="text-[12.5px] whitespace-nowrap">{formatDateTime(e.createdAt, ctx.org.timeZone)}</td><td>{LABEL[e.entryType]}</td><td className="text-[12.5px] text-ink-2">{e.memo}</td><td className="text-[12.5px]">{by}</td><td className="text-right"><Money v={e.amount} /></td></tr>
              ))}</tbody></table></div>
          </Card>
          {(adjustments.length > 0 || transfers.length > 0) && (
            <Card title="Revision and transfer history" pad={false}>
              <table className="table"><thead><tr><th>Change</th><th>Amount</th><th>Reason</th><th>Requested by</th><th>Status</th></tr></thead><tbody>
                {adjustments.map(({ a, by }) => <tr key={a.id}><td>{a.kind === "revision" ? "Revision" : "Supplementary"}</td><td><Money v={a.amount} /></td><td className="text-[12.5px]">{a.reason}</td><td>{by}</td><td><StatusBadge status={a.status === "pending" ? "pending" : a.status} /></td></tr>)}
                {transfers.map(({ t, by }) => <tr key={t.id}><td>Transfer {t.fromLineId === line.id ? "out" : "in"}</td><td><Money v={t.fromLineId === line.id ? `-${t.amount}` : t.amount} /></td><td className="text-[12.5px]">{t.reason}</td><td>{by}</td><td><StatusBadge status={t.status === "pending" ? "pending" : t.status} /></td></tr>)}
              </tbody></table>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          {manage && line.status !== "closed" && (
            <Card title="Request a revision" description="Takes effect after another person approves it.">
              <GenericForm idPrefix="adj" cols={1} action={adjustmentAction.bind(null, ctx.org.slug, line.id)} resetOnSuccess submit="Request change" fields={[
                { name: "kind", label: "Type", type: "select", options: [{ value: "revision", label: "Revision (increase or decrease)" }, { value: "supplementary", label: "Supplementary allocation (increase)" }] },
                { name: "amount", label: "Amount", type: "text", hint: "Use a minus sign to reduce, e.g. -5000" }, { name: "reason", label: "Reason" },
              ]} />
            </Card>
          )}
          {manage && (
            <Card title="Settings">
              <GenericForm idPrefix="ls" cols={1} action={updateLineAction.bind(null, ctx.org.slug, line.id)} submit="Save" fields={[
                { name: "ownerMemberId", label: "Budget owner", type: "select", defaultValue: line.ownerMemberId ?? "", options: [{ value: "", label: "Not set" }, ...members.map((x) => ({ value: x.id, label: x.name }))] },
                { name: "controlMode", label: "If a purchase would exceed it", type: "select", defaultValue: line.controlMode, options: [{ value: "warn", label: "Warn and require exception approval" }, { value: "block", label: "Block (hard limit)" }] },
                { name: "notes", label: "Notes", type: "textarea", defaultValue: line.notes },
              ]} />
            </Card>
          )}
          {approve && line.status !== "closed" && (
            <Card title={line.status === "open" ? "Freeze or close" : "Reopen"} description={line.status === "open" ? "A frozen line accepts no new commitments." : undefined}>
              {line.status === "open" ? (
                <div className="space-y-4">
                  <GenericForm idPrefix="fr" cols={1} action={lineStatusAction.bind(null, ctx.org.slug, line.id, "frozen")} submit="Freeze line" fields={[{ name: "reason", label: "Reason" }]} />
                  <GenericForm idPrefix="cl" cols={1} danger action={lineStatusAction.bind(null, ctx.org.slug, line.id, "closed")} submit="Close line" fields={[{ name: "reason", label: "Reason for closing" }]} />
                </div>
              ) : <GenericForm idPrefix="ro" cols={1} action={lineStatusAction.bind(null, ctx.org.slug, line.id, "open")} submit="Reopen line" fields={[{ name: "reason", label: "Reason" }]} />}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
