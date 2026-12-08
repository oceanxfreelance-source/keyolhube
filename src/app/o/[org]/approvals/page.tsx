import Link from "next/link";
import { CheckSquare } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listDelegations, memberDirectory, myApprovals } from "@/modules/requests/service";
import { STATUS_LABEL } from "@/modules/requests/workflow";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, EmptyState, formatDate, Money, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { delegationAction, revokeDelegationAction } from "../requests/actions";

export const metadata = { title: "My approvals" };

export default async function Approvals({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="My approvals" description="Requests waiting for your decision. Open one to see its items, budget and history."
    crumbs={[{ label: "Overview", href: base }, { label: "My approvals" }]}
    actions={can(ctx, "approval_workflows.manage") && <Link href={`${base}/approvals/workflows`} className="btn">Approval workflows</Link>} />;
  if (!can(ctx, "approvals.act") || !ctx.features.has("approvals")) return <>{header}<Card><EmptyState title="You are not an approver in this organisation" /></Card></>;
  const [{ pending, history }, delegations, people] = await Promise.all([myApprovals(ctx), listDelegations(ctx), memberDirectory(ctx)]);
  const tz = ctx.org.timeZone;
  const manageAll = can(ctx, "approval_workflows.manage");
  const mineDelegations = delegations.filter((d) => manageAll || d.from_member_id === ctx.memberId || d.to_member_id === ctx.memberId);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      {header}
      <Card title={`Waiting for you (${pending.length})`} pad={false} className="mb-6">
        {pending.length === 0 ? <EmptyState icon={<CheckSquare size={20} />} title="Nothing to approve">You are all caught up.</EmptyState> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Request</th><th>Requester</th><th>Step</th><th>Waiting since</th><th className="text-right">Amount</th><th className="text-right">Budget available</th></tr></thead>
            <tbody>{pending.map(({ t, r, requester, budget }) => (
              <tr key={t.id}>
                <td><Link className="link font-medium" href={`${base}/requests/${r.id}`}>{r.number}</Link> · {r.title}{r.budgetException && <> <Badge tone="amber">Budget exception</Badge></>}{r.priority === "urgent" && <> <Badge tone="red">Urgent</Badge></>}</td>
                <td>{requester}</td><td>{t.stepName}{t.viaDelegationFrom && <span className="text-ink-3"> (delegated)</span>}</td>
                <td className="text-[12.5px] whitespace-nowrap">{formatDate(t.createdAt, tz)}</td>
                <td className="text-right"><Money v={r.estimatedTotal} c={r.currency} /></td>
                <td className="text-right">{budget ? <Money v={budget.balance.available} /> : <span className="text-ink-3">—</span>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <Card title="Recent decisions" pad={false} className="lg:col-span-2">
          {history.length === 0 ? <EmptyState title="No decisions yet" /> : (
            <table className="table"><thead><tr><th>Request</th><th>Your decision</th><th>Request status</th><th>When</th></tr></thead>
              <tbody>{history.map(({ t, r }) => (
                <tr key={t.id}><td><Link className="link" href={`${base}/requests/${r.id}`}>{r.number}</Link> · {r.title}</td><td><StatusBadge status={t.status} /></td><td><StatusBadge status={r.status} label={STATUS_LABEL[r.status]} /></td><td className="text-[12.5px]">{t.decidedAt ? formatDate(t.decidedAt, tz) : ""}</td></tr>))}</tbody></table>
          )}
        </Card>
        <Card title="Delegation" description="Going on leave? Hand your approvals to a colleague for a period. You stay responsible for setting this up correctly.">
          {mineDelegations.length > 0 && <ul className="space-y-2 mb-4">{mineDelegations.map((d) => (
            <li key={d.id} className="text-[13px] flex items-start justify-between gap-2"><span><b>{d.from_name}</b> → <b>{d.to_name}</b><br /><span className="text-ink-3">{d.starts_on} to {d.ends_on}{d.reason ? ` · ${d.reason}` : ""}</span></span>
              {(manageAll || d.from_member_id === ctx.memberId) && !ctx.support && <ActionButton label="Revoke" confirm="Revoke this delegation?" action={revokeDelegationAction.bind(null, ctx.org.slug, d.id)} />}</li>))}</ul>}
          {!ctx.support && <GenericForm idPrefix="dl" cols={1} resetOnSuccess action={delegationAction.bind(null, ctx.org.slug)} submit="Delegate" fields={[
            ...(manageAll ? [{ name: "fromMemberId", label: "Whose approvals", type: "select" as const, defaultValue: ctx.memberId ?? "", options: people.map((p) => ({ value: p.id, label: p.name })) }] : []),
            { name: "toMemberId", label: "Delegate to", type: "select", options: [{ value: "", label: "Choose…" }, ...people.filter((p) => p.id !== ctx.memberId).map((p) => ({ value: p.id, label: p.name }))] },
            { name: "startsOn", label: "From", type: "date", defaultValue: today }, { name: "endsOn", label: "Until", type: "date" }, { name: "reason", label: "Reason (optional)" },
          ]} />}
        </Card>
      </div>
    </>
  );
}
