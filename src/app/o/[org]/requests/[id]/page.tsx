import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { getRequest } from "@/modules/requests/service";
import { EDITABLE, STATUS_LABEL } from "@/modules/requests/workflow";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, formatDate, formatDateTime, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { cancelAction, decideAction, moveAction, submitAction } from "../actions";
import { DecisionForm } from "./DecisionForm";
import { attachmentsFor } from "@/modules/attachments/service";
import { councilTracking, REF_LABEL, rfqsForRequest, selectedQuotationFor, STAGE_LABEL } from "@/modules/procurement/service";
import { listSuppliers } from "@/modules/suppliers/service";
import { purchaseRatings } from "@/modules/suppliers/performance";
import { RateSupplier } from "../../suppliers/RateSupplier";
import { Attachments } from "@/ui/Attachments";
import { PO_STATUS_LABEL, posForRequest, receiptsForRequest } from "@/modules/orders/service";
import { draftPoAction } from "../../purchase-orders/actions";
import { createRfqAction, referenceAction, removeReferenceAction, stageAction } from "../../procurement/actions";

const ACTION_LABEL: Record<string, string> = { created: "Created", submitted: "Submitted for approval", resubmitted: "Resubmitted", approved: "Fully approved", rejected: "Rejected", changes_requested: "Sent back for changes", cancelled: "Cancelled", in_procurement: "Accepted by procurement", completed: "Completed" };

export default async function RequestPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`;
  const d = await getRequest(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const { r, items, events, tasks, budget } = d;
  const tz = ctx.org.timeZone;
  const mine = r.requesterMemberId === ctx.memberId && !ctx.support;
  const myTask = tasks.find((t) => t.t.memberId === ctx.memberId && t.t.status === "pending") && !ctx.support;
  const procurement = can(ctx, "procurement.process") && !ctx.support;
  const admin = can(ctx, "settings.manage") && !ctx.support;
  const canCancel = !["rejected", "completed", "cancelled"].includes(r.status) && ((mine && ["draft", "awaiting_approval", "changes_requested"].includes(r.status)) || procurement || admin);
  const rounds = [...new Set(tasks.map((t) => t.t.round))];
  const b = budget?.balance;
  const postApproval = ["approved", "in_procurement", "completed"].includes(r.status);
  const [files, rfqs, selected, tracking] = await Promise.all([
    attachmentsFor(ctx, "purchase_request", r.id),
    postApproval && ctx.features.has("rfq") && (procurement || can(ctx, "requests.view_all")) ? rfqsForRequest(ctx, r.id) : Promise.resolve([]),
    postApproval ? selectedQuotationFor(ctx, r.id) : Promise.resolve(null),
    postApproval ? councilTracking(ctx, r.id) : Promise.resolve(null),
  ]);
  const [pos, receipts] = await Promise.all([postApproval ? posForRequest(ctx, r.id) : Promise.resolve([]), postApproval ? receiptsForRequest(ctx, r.id) : Promise.resolve([])]);
  const livePo = pos.find((p) => p.status !== "cancelled");
  const council = ctx.org.type === "council";
  const ratings = council && selected ? await purchaseRatings(ctx, { requestId: r.id }) : null;
  const poManage = can(ctx, "po.manage") && !ctx.support && ctx.features.has("purchase_orders") && ctx.org.type !== "council";
  const activeRfq = rfqs.find((x) => x.status !== "cancelled");
  const suppliers = procurement && !activeRfq && postApproval && r.status !== "completed" && ctx.features.has("suppliers") && can(ctx, "suppliers.view") ? await listSuppliers(ctx, { status: "active" }) : [];
  const refsWrite = can(ctx, "council.references") && !ctx.support, finWrite = can(ctx, "council.finance") && !ctx.support;
  return (
    <>
      <PageHeader title={`${r.number} · ${r.title}`} description={`Requested by ${d.requester.name}${d.dept ? ` · ${d.dept.name}` : ""} · ${formatDate(r.createdAt, tz)}`}
        crumbs={[{ label: "Purchase requests", href: `${base}/requests` }, { label: r.number }]}
        actions={<div className="flex items-center gap-2">
          <StatusBadge status={r.status} label={STATUS_LABEL[r.status]} />
          {mine && EDITABLE.includes(r.status) && <><Link href={`${base}/requests/${r.id}/edit`} className="btn btn-sm">Edit</Link><ActionButton className="btn btn-sm btn-primary" label={!ctx.approvalsRequired ? "Approve" : r.status === "draft" ? "Submit for approval" : "Resubmit"} action={submitAction.bind(null, ctx.org.slug, r.id)} /></>}
          {procurement && r.status === "approved" && ctx.features.has("rfq") && <ActionButton className="btn btn-sm btn-primary" label="Accept for procurement" action={moveAction.bind(null, ctx.org.slug, r.id, "in_procurement")} />}
          {procurement && r.status === "approved" && !ctx.features.has("rfq") && <ActionButton className="btn btn-sm btn-primary" label="Start procurement" action={moveAction.bind(null, ctx.org.slug, r.id, "in_procurement")} />}
          {procurement && r.status === "in_procurement" && <ActionButton className="btn btn-sm" label="Mark completed" confirm="Mark this request as completed?" action={moveAction.bind(null, ctx.org.slug, r.id, "completed")} />}
        </div>} />
      {r.status === "changes_requested" && mine && <div className="mb-4"><Notice tone="amber" title="Changes requested">{events.findLast((e) => e.e.action === "changes_requested")?.e.comment} Edit the request and resubmit it.</Notice></div>}
      {(() => { const mineDone = [...tasks].reverse().find((t) => t.t.memberId === ctx.memberId && ["approved", "rejected", "changes_requested"].includes(t.t.status)); return mineDone && !myTask ? <div className="mb-4"><Notice tone={mineDone.t.status === "approved" ? "green" : "amber"} title={`Your decision: ${mineDone.t.status === "approved" ? "approved" : mineDone.t.status === "rejected" ? "rejected" : "sent back for changes"}`}>{mineDone.t.decidedAt ? formatDateTime(mineDone.t.decidedAt, tz) : ""}{mineDone.t.comment ? ` · “${mineDone.t.comment}”` : ""}</Notice></div> : null; })()}
      {r.budgetException && <div className="mb-4"><Notice tone="amber" title="Budget exception">This request exceeds the available budget, or no budget line exists for its activity code in the open financial year. Approvers see this before deciding.</Notice></div>}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Items" pad={false}>
            <div className="overflow-x-auto"><table className="table">
              <thead><tr><th>#</th><th>Description</th><th className="text-right">Qty</th><th>Unit</th><th className="text-right">Unit price</th><th className="text-right">Total</th></tr></thead>
              <tbody>{items.map((i) => <tr key={i.id}><td>{i.lineNo}</td><td>{i.description}</td><td className="text-right num">{Number(i.quantity).toLocaleString("en", { maximumFractionDigits: 3 })}</td><td>{i.unit}</td><td className="text-right"><Money v={i.unitPrice} /></td><td className="text-right"><Money v={i.total} /></td></tr>)}</tbody>
              <tfoot><tr><td colSpan={5} className="text-right font-semibold">Estimated total</td><td className="text-right font-semibold"><Money v={r.estimatedTotal} c={r.currency} /></td></tr></tfoot>
            </table></div>
          </Card>
          <Card title="Details">
            <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-[13.5px]">
              {([["Activity code", d.code ? `${d.code.code} · ${d.code.name}` : "—"], ["Project", d.project ? `${d.project.code} · ${d.project.name}` : "—"], ["Category", r.category ?? "—"], ["Priority", <Badge key="p" tone={r.priority === "urgent" ? "red" : r.priority === "high" ? "amber" : "neutral"}>{r.priority}</Badge>],
                ["Needed by", r.requiredDate ? formatDate(r.requiredDate, tz) : "—"], ["Approval route", d.workflow?.name ?? (r.status === "draft" ? "Decided on submission" : d.tasks.length === 0 ? "None: approved on submission" : "Default (department head)")]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt className="text-ink-3 text-[12px]">{k}</dt><dd>{v}</dd></div>)}
              {r.description && <div className="sm:col-span-2"><dt className="text-ink-3 text-[12px]">Description</dt><dd className="whitespace-pre-wrap">{r.description}</dd></div>}
              {r.justification && <div className="sm:col-span-2"><dt className="text-ink-3 text-[12px]">Justification</dt><dd className="whitespace-pre-wrap">{r.justification}</dd></div>}
            </dl>
          </Card>
          <Card title="Timeline" description="Every status change. These records cannot be edited.">
            <ol className="relative border-l border-line ml-2 space-y-4">
              {events.map(({ e, actor }) => (
                <li key={e.id} className="ml-4"><span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-accent" />
                  <div className="text-[13.5px]"><span className="font-medium">{ACTION_LABEL[e.action] ?? (e.action.startsWith("approved_step") ? "Step approved" : e.action)}</span> · {actor ?? "System"}</div>
                  <div className="text-[12px] text-ink-3">{formatDateTime(e.at, tz)}</div>
                  {e.comment && <div className="text-[13px] text-ink-2 mt-0.5 whitespace-pre-wrap">{e.comment}</div>}
                </li>))}
            </ol>
          </Card>
        </div>
        <div className="space-y-6">
          {selected && <Card title="Selected supplier"><p className="text-[13.5px]"><b>{selected.supplier.name}</b> · <Money v={selected.q.total} c={selected.q.currency} /></p><p className="text-[12.5px] text-ink-2 mt-1">{selected.rfq.decisionReason}</p></Card>}
          {(activeRfq || (procurement && postApproval && r.status !== "completed" && ctx.features.has("rfq"))) && (
            <Card title="Quotations">
              {activeRfq ? <p className="text-[13.5px]"><Link className="link font-medium" href={`${base}/procurement/rfq/${activeRfq.id}`}>{activeRfq.number}</Link> · {activeRfq.status}</p> : (
                <GenericForm idPrefix="rfq" cols={1} action={createRfqAction.bind(null, ctx.org.slug, r.id)} submit="Start request for quotation" fields={[
                  { name: "title", label: "Title", defaultValue: r.title }, { name: "dueDate", label: "Quotes due by", type: "date" },
                  ...(suppliers.length ? [{ name: "supplierIds", label: "Invite supplier (more can be added later)", type: "select" as const, options: [{ value: "", label: "None yet" }, ...suppliers.map((x) => ({ value: x.id, label: x.name }))] }] : []),
                  { name: "description", label: "Requirements", type: "textarea" },
                ]} />
              )}
            </Card>
          )}
          {(livePo || (poManage && ["approved", "in_procurement"].includes(r.status))) && (
            <Card title="Purchase order">
              {livePo ? <p className="text-[13.5px]"><Link className="link font-medium" href={`${base}/purchase-orders/${livePo.id}`}>{livePo.number}</Link> · <Money v={livePo.total} c={livePo.currency} /> · {PO_STATUS_LABEL[livePo.status]}</p>
                : selected ? <ActionButton className="btn btn-sm btn-primary" label="Create purchase order from selected quotation" action={draftPoAction.bind(null, ctx.org.slug, r.id)} />
                : activeRfq ? <p className="text-[13px] text-ink-3">Record the supplier selection on the RFQ first.</p>
                : <Link className="btn btn-sm btn-primary" href={`${base}/purchase-orders/new?request=${r.id}`}>Create purchase order</Link>}
            </Card>
          )}
          {(receipts.length > 0 || (ctx.org.type === "council" && can(ctx, "receiving.record") && !ctx.support && ["approved", "in_procurement"].includes(r.status) && ctx.features.has("receiving"))) && (
            <Card title="Goods received">
              {receipts.length === 0 ? <p className="text-[13px] text-ink-3 mb-3">Nothing received yet.</p> : <ul className="space-y-2 text-[13px] mb-3">{receipts.map(({ g, by, lines: gl }) => <li key={g.id}><b>{g.number}</b> · {formatDate(g.receivedOn, tz)} · {by}<div className="text-[12px] text-ink-2">{gl.map((l) => `${l.description}: ${Number(l.quantityReceived)}${Number(l.quantityRejected) ? ` (+${Number(l.quantityRejected)} rejected)` : ""}`).join("; ")}</div></li>)}</ul>}
              {ctx.org.type === "council" && can(ctx, "receiving.record") && !ctx.support && ["approved", "in_procurement"].includes(r.status) && <Link className="btn btn-sm" href={`${base}/receiving/new?request=${r.id}`}>Record goods received</Link>}
            </Card>
          )}
          {tracking && (
            <Card title="VIYA tracking" description="Official documents are issued in VIYA. Record their numbers here to keep this request in step.">
              {r.councilStage && <p className="text-[13.5px] mb-3">Current stage: <Badge tone="blue">{STAGE_LABEL[r.councilStage]}</Badge></p>}
              {tracking.refs.length > 0 && <ul className="space-y-2 mb-3">{tracking.refs.map(({ x, by }) => (
                <li key={x.id} className="text-[13px]"><div className="flex justify-between gap-2"><span><span className="text-ink-3">{REF_LABEL[x.refType]}</span><br /><b className="num">{x.refNo}</b>{x.amount && <> · <Money v={x.amount} /></>}</span><span className="text-[11.5px] text-ink-3 text-right">{x.refDate ? formatDate(x.refDate, tz) : ""}<br />{by}</span></div>
                  {refsWrite && x.refType !== "viya_payment" && <details><summary className="cursor-pointer text-[12px] link">Remove</summary><GenericForm idPrefix={`rr${x.id.slice(0, 5)}`} cols={1} danger action={removeReferenceAction.bind(null, ctx.org.slug, x.id)} submit="Remove reference" fields={[{ name: "reason", label: "Reason" }]} /></details>}</li>))}</ul>}
              {tracking.paid !== "0.00" && <p className="text-[13px] mb-3">Paid in VIYA: <b><Money v={tracking.paid} c={r.currency} /></b></p>}
              {(refsWrite || finWrite) && <details><summary className="cursor-pointer text-[13px] link">Record a VIYA reference</summary><div className="mt-3">
                <GenericForm idPrefix="ref" cols={1} resetOnSuccess action={referenceAction.bind(null, ctx.org.slug, r.id)} submit="Record reference" fields={[
                  { name: "refType", label: "Type", type: "select", options: (Object.keys(REF_LABEL) as (keyof typeof REF_LABEL)[]).filter((k) => (k === "viya_pv" || k === "viya_payment") ? finWrite : refsWrite).map((k) => ({ value: k, label: REF_LABEL[k] })) },
                  { name: "refNo", label: "Reference number" }, { name: "refDate", label: "Date", type: "date" },
                  { name: "amount", label: "Amount", type: "money", hint: "Required for a payment made in VIYA; it is recorded as spent and paid in the budget." }, { name: "notes", label: "Notes" },
                ]} />
              </div></details>}
              {(refsWrite || finWrite) && <details className="mt-2"><summary className="cursor-pointer text-[13px] link">Set the stage manually</summary><div className="mt-3">
                <GenericForm idPrefix="stg" cols={1} action={stageAction.bind(null, ctx.org.slug, r.id)} submit="Update stage" fields={[
                  { name: "stage", label: "Stage", type: "select", defaultValue: r.councilStage ?? "", options: (Object.keys(STAGE_LABEL) as (keyof typeof STAGE_LABEL)[]).filter((k) => ["sent_for_payment", "paid_in_viya"].includes(k) ? finWrite : refsWrite).map((k) => ({ value: k, label: STAGE_LABEL[k] })) },
                  { name: "note", label: "Note" },
                ]} />
              </div></details>}
              {tracking.stages.length > 0 && <ol className="mt-3 border-t border-line pt-3 space-y-1 text-[12px] text-ink-2">{tracking.stages.map(({ x, by }) => <li key={x.id}>{formatDateTime(x.at, tz)} · {STAGE_LABEL[x.stage as keyof typeof STAGE_LABEL] ?? x.stage} · {by}{x.note ? ` · ${x.note}` : ""}</li>)}</ol>}
            </Card>
          )}
          {myTask && <Card title="Your decision" description="You are an approver for this request."><DecisionForm action={decideAction.bind(null, ctx.org.slug, r.id)} /></Card>}
          {budget && b && (
            <Card title="Budget" description={`${budget.code} · ${budget.financialYear}`}>
              <dl className="divide-y divide-line text-[13.5px]">
                {([["Allocation", b.allocation], ["Committed", b.commitment], ["Spent", b.expenditure], ["Awaiting approval", b.requested], ["Available", b.available]] as const).map(([k, v]) => <div key={k} className="flex justify-between py-2"><dt className={k === "Available" ? "font-semibold" : ""}>{k}</dt><dd><Money v={v} c={budget.currency} /></dd></div>)}
              </dl>
              {["draft", "changes_requested", "awaiting_approval"].includes(r.status) && Number(b.available) < Number(r.estimatedTotal) && <p className="text-[12.5px] text-warning mt-2">This request is more than the available budget{budget.controlMode === "block" ? " and the line blocks overspending." : "."}</p>}
              {budget.status !== "open" && <p className="text-[12.5px] text-danger mt-2">This budget line is {budget.status}.</p>}
            </Card>
          )}
          {!budget && ctx.features.has("budgets") && ["draft", "changes_requested"].includes(r.status) && <Notice tone="amber">No budget line was found for this activity code in the open financial year. Submitting will flag a budget exception.</Notice>}
          {tasks.length > 0 && (
            <Card title="Approvals">
              {rounds.map((round) => (
                <div key={round} className="mb-3 last:mb-0">
                  {rounds.length > 1 && <div className="text-[12px] text-ink-3 mb-1">Round {round}</div>}
                  <ul className="space-y-2">{tasks.filter((t) => t.t.round === round).map(({ t, name }) => (
                    <li key={t.id} className="text-[13px]"><div className="flex items-center justify-between gap-2"><span><span className="text-ink-3">Step {t.stepNo}: {t.stepName}</span><br />{name}{t.viaDelegationFrom && <span className="text-ink-3"> (delegated)</span>}</span><StatusBadge status={t.status === "superseded" ? "cancelled" : t.status} label={t.status === "superseded" ? "Not needed" : undefined} /></div>
                      {t.comment && <div className="text-ink-2 text-[12.5px] mt-0.5">“{t.comment}”</div>}</li>))}</ul>
                </div>))}
            </Card>
          )}
          {council && selected && <RateSupplier slug={ctx.org.slug} target={{ requestId: r.id }} supplier={{ id: selected.supplier.id, name: selected.supplier.name }} data={ratings} tz={tz} />}
          <Attachments slug={ctx.org.slug} type="purchase_request" subjectId={r.id} rows={files} canUpload={(mine || procurement) && !ctx.support} kinds={[{ value: "specification", label: "Specification" }, { value: "quotation", label: "Quotation" }, { value: "approval", label: "Approval document" }, { value: "other", label: "Other" }]} />
          {canCancel && (
            <Card title="Cancel request" description={r.committedAmount !== "0.00" ? "The committed budget will be released." : undefined}>
              <GenericForm idPrefix="cx" cols={1} danger action={cancelAction.bind(null, ctx.org.slug, r.id)} submit="Cancel request" fields={[{ name: "reason", label: "Reason" }]} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
