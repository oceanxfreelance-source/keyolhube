import Link from "next/link";
import { PiggyBank } from "lucide-react";
import { orgPage } from "@/lib/page";
import { add } from "@/lib/money";
import { can } from "@/modules/access/context";
import { listActivityCodes, listLines, listProjects, listYears, pendingChanges } from "@/modules/budgets/service";
import { listDepartments } from "@/modules/departments/service";
import { listMembers } from "@/modules/members/service";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, EmptyState, formatDate, Money, Notice, PageHeader, StatCard, StatusBadge, UsageBar } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { createLineAction, createYearAction, decideAdjustmentAction, decideTransferAction, transferAction, yearStatusAction } from "./actions";

export const metadata = { title: "Budgets" };

export default async function Budgets({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ fy?: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  if (!can(ctx, "budgets.view")) return <><PageHeader title="Budgets" /><Card><EmptyState title="You do not have access to budgets" /></Card></>;
  const years = await listYears(ctx);
  const fyParam = (await searchParams).fy;
  const fy = years.find((y) => y.id === fyParam) ?? years.find((y) => y.status === "open") ?? years[0];
  const [lines, codes, depts, projects, pending] = await Promise.all([
    fy ? listLines(ctx, fy.id) : Promise.resolve([]), listActivityCodes(ctx), listDepartments(ctx), ctx.features.has("projects") ? listProjects(ctx) : Promise.resolve([]), pendingChanges(ctx),
  ]);
  const manage = can(ctx, "budgets.manage") && !ctx.support;
  const approve = can(ctx, "budgets.approve") && !ctx.support;
  const members = manage && can(ctx, "members.view") ? (await listMembers(ctx)).members.filter((x) => x.status === "active") : [];
  const cur = ctx.org.baseCurrency;
  const tot = (k: "allocation" | "commitment" | "expenditure" | "available" | "requested") => add(...lines.map((l) => l.balance[k]));
  const usedFor = (l: (typeof lines)[number]) => Number(l.balance.commitment) + Number(l.balance.expenditure);
  return (
    <>
      <PageHeader title="Budgets" description="Allocations per activity code, with commitments, spending and what is still available. Every change is a ledger entry that cannot be edited."
        crumbs={[{ label: "Overview", href: base }, { label: "Budgets" }]}
        actions={years.length > 0 && (
          <form method="get" className="flex items-center gap-2"><label htmlFor="fy" className="text-[13px] text-ink-2">Financial year</label>
            <select id="fy" name="fy" className="input w-44" defaultValue={fy?.id}>{years.map((y) => <option key={y.id} value={y.id}>{y.label} ({y.status})</option>)}</select>
            <button className="btn">Show</button></form>
        )} />
      {years.length === 0 ? (
        <Card><EmptyState icon={<PiggyBank size={20} />} title="No financial years yet">{manage ? "Create your first financial year below, then add budget lines for your activity codes." : "An administrator has not set up budgets yet."}</EmptyState></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
            <StatCard label="Allocated" value={<Money v={tot("allocation")} />} hint={`Amounts in ${cur}`} />
            <StatCard label="Requested" value={<Money v={tot("requested")} />} hint="Awaiting approval" />
            <StatCard label="Committed" value={<Money v={tot("commitment")} />} hint="Approved, not yet spent" />
            <StatCard label="Spent" value={<Money v={tot("expenditure")} />} />
            <StatCard label="Available" value={<Money v={tot("available")} />} />
          </div>
          {fy?.status === "planning" && <div className="mb-6"><Notice tone="amber">This financial year is in planning. Open it to start using its budgets for purchase requests.</Notice></div>}
          <Card pad={false} title={`${fy?.label} budget lines`} description={fy ? `${formatDate(fy.startDate, ctx.org.timeZone)} – ${formatDate(fy.endDate, ctx.org.timeZone)}` : undefined}>
            {lines.length === 0 ? <EmptyState title="No budget lines in this year">{manage ? "Add one using the form below." : null}</EmptyState> : (
              <div className="overflow-x-auto"><table className="table">
                <thead><tr><th>Activity code</th><th>Department / project</th><th>Owner</th><th className="text-right">Allocated</th><th className="text-right">Committed</th><th className="text-right">Spent</th><th className="text-right">Available</th><th className="w-36">Used</th><th>Status</th></tr></thead>
                <tbody>{lines.map((l) => (
                  <tr key={l.id}>
                    <td><Link className="link" href={`${base}/budgets/${l.id}`}>{l.code}</Link><div className="text-[12px] text-ink-2">{l.codeName}</div></td>
                    <td className="text-[12.5px]">{l.departmentName ?? "—"}{l.projectCode && <div className="text-ink-3">Project {l.projectCode}</div>}</td>
                    <td className="text-[12.5px]">{l.ownerName ?? <span className="text-ink-3">Not set</span>}</td>
                    <td className="text-right"><Money v={l.balance.allocation} /></td>
                    <td className="text-right"><Money v={l.balance.commitment} /></td>
                    <td className="text-right"><Money v={l.balance.expenditure} /></td>
                    <td className="text-right font-semibold"><Money v={l.balance.available} /></td>
                    <td><UsageBar used={usedFor(l)} committed={Number(l.balance.commitment)} total={Number(l.balance.allocation)} /></td>
                    <td><StatusBadge status={l.status === "open" ? "active" : l.status === "frozen" ? "pending" : "cancelled"} label={l.status === "open" ? (l.controlMode === "block" ? "Open · hard limit" : "Open") : l.status === "frozen" ? "Frozen" : "Closed"} /></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </Card>
        </>
      )}
      {(pending.adjustments.length > 0 || pending.transfers.length > 0) && (
        <Card className="mt-6" title="Changes waiting for approval" description="Revisions, supplementary allocations and transfers take effect only after someone other than the requester approves them." pad={false}>
          <table className="table"><thead><tr><th>Change</th><th>Amount</th><th>Reason</th><th>Requested by</th><th /></tr></thead>
            <tbody>
              {pending.adjustments.map(({ a, code, by }) => (
                <tr key={a.id}><td>{a.kind === "revision" ? "Revision" : "Supplementary"} · {code}</td><td><Money v={a.amount} c={cur} /></td><td className="text-[12.5px]">{a.reason}</td><td>{by}</td>
                  <td className="text-right whitespace-nowrap">{approve && (a.requestedBy !== ctx.user.id || !ctx.approvalsRequired) && <><ActionButton className="btn btn-sm btn-primary" label="Approve" action={decideAdjustmentAction.bind(null, ctx.org.slug, a.id, true)} /> <ActionButton className="btn btn-sm btn-danger" label="Reject" confirm="Reject this change?" action={decideAdjustmentAction.bind(null, ctx.org.slug, a.id, false)} /></>}{a.requestedBy === ctx.user.id && ctx.approvalsRequired && <Badge tone="neutral">Your request</Badge>}</td></tr>
              ))}
              {pending.transfers.map((t) => (
                <tr key={t.id}><td>Transfer · {t.from_code} → {t.to_code}</td><td><Money v={t.amount} c={cur} /></td><td className="text-[12.5px]">{t.reason}</td><td>{t.by}</td>
                  <td className="text-right whitespace-nowrap">{approve && (t.requested_by !== ctx.user.id || !ctx.approvalsRequired) && <><ActionButton className="btn btn-sm btn-primary" label="Approve" action={decideTransferAction.bind(null, ctx.org.slug, t.id, true)} /> <ActionButton className="btn btn-sm btn-danger" label="Reject" confirm="Reject this transfer?" action={decideTransferAction.bind(null, ctx.org.slug, t.id, false)} /></>}{t.requested_by === ctx.user.id && ctx.approvalsRequired && <Badge tone="neutral">Your request</Badge>}</td></tr>
              ))}
            </tbody></table>
        </Card>
      )}
      {manage && (
        <div className="grid lg:grid-cols-3 gap-6 mt-6 items-start">
          {fy && (
            <Card title="Add budget line" className="lg:col-span-2" description={codes.length === 0 ? undefined : `Amounts in ${cur}.`}>
              {codes.length === 0 ? <p className="text-ink-2 text-[13px]">First create activity codes on the <Link className="link" href={`${base}/activity-codes`}>Activity Codes</Link> page.</p> : (
                <GenericForm idPrefix="line" action={createLineAction.bind(null, ctx.org.slug)} resetOnSuccess submit="Add budget line" fields={[
                  { name: "financialYearId", type: "hidden", value: fy.id },
                  { name: "activityCodeId", label: "Activity code", type: "select", options: [{ value: "", label: "Choose…" }, ...codes.filter((c) => c.active).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }))] },
                  { name: "originalAmount", label: "Allocation", type: "money" },
                  { name: "departmentId", label: "Department", type: "select", options: [{ value: "", label: "Organisation-wide" }, ...depts.filter((d) => d.active).map((d) => ({ value: d.id, label: `${d.code} · ${d.name}` }))] },
                  ...(ctx.features.has("projects") ? [{ name: "projectId", label: "Project", type: "select" as const, options: [{ value: "", label: "None" }, ...projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))] }] : []),
                  { name: "ownerMemberId", label: "Budget owner", type: "select", options: [{ value: "", label: "Not set" }, ...members.map((x) => ({ value: x.id, label: x.name }))] },
                  { name: "controlMode", label: "If a purchase would exceed it", type: "select", options: [{ value: "", label: "Organisation default" }, { value: "warn", label: "Warn and require exception approval" }, { value: "block", label: "Block (hard limit)" }] },
                ]} />
              )}
            </Card>
          )}
          <Card title="Financial years">
            <ul className="divide-y divide-line mb-4 -mt-2">
              {years.map((y) => (
                <li key={y.id} className="flex items-center justify-between gap-2 py-2.5 text-[13px]">
                  <span><span className="font-semibold">{y.label}</span> <span className="text-ink-3">{formatDate(y.startDate, ctx.org.timeZone)} – {formatDate(y.endDate, ctx.org.timeZone)}</span></span>
                  <span className="flex items-center gap-1.5"><StatusBadge status={y.status === "open" ? "active" : y.status === "planning" ? "draft" : "cancelled"} label={y.status} />
                    {y.status === "planning" && <ActionButton label="Open" action={yearStatusAction.bind(null, ctx.org.slug, y.id, "open")} />}
                    {y.status === "open" && <ActionButton label="Close" confirm={`Close ${y.label}? All its budget lines will be closed.`} action={yearStatusAction.bind(null, ctx.org.slug, y.id, "closed")} />}</span>
                </li>
              ))}
            </ul>
            <GenericForm idPrefix="fy" cols={1} action={createYearAction.bind(null, ctx.org.slug)} resetOnSuccess submit="Create financial year" fields={[
              { name: "label", label: "Label", placeholder: "e.g. 2027 or FY 2027/28" },
              { name: "startDate", label: "Starts", type: "date" }, { name: "endDate", label: "Ends", type: "date" },
            ]} />
          </Card>
          {lines.length >= 2 && (
            <Card title="Request a transfer" className="lg:col-span-2" description="Moves budget from one line to another after approval.">
              <GenericForm idPrefix="tr" action={transferAction.bind(null, ctx.org.slug)} resetOnSuccess submit="Request transfer" fields={[
                { name: "fromLineId", label: "From", type: "select", options: lines.filter((l) => l.status === "open").map((l) => ({ value: l.id, label: `${l.code}${l.departmentName ? ` · ${l.departmentName}` : ""} (available ${l.balance.available})` })) },
                { name: "toLineId", label: "To", type: "select", options: lines.filter((l) => l.status === "open").map((l) => ({ value: l.id, label: `${l.code}${l.departmentName ? ` · ${l.departmentName}` : ""}` })) },
                { name: "amount", label: "Amount", type: "money" }, { name: "reason", label: "Reason" },
              ]} />
            </Card>
          )}
        </div>
      )}
    </>
  );
}
