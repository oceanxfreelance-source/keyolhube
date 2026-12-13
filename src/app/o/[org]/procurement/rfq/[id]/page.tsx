import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { getRfq } from "@/modules/procurement/service";
import { listSuppliers } from "@/modules/suppliers/service";
import { Attachments } from "@/ui/Attachments";
import { Badge, Card, formatDate, formatDateTime, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { cancelRfqAction, inviteAction, quotationAction, selectAction, withdrawAction } from "../../actions";
import { QuotationForm } from "./QuotationForm";

export default async function RfqPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`;
  const d = await getRfq(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const { rfq, request, comparison, invited } = d;
  const tz = ctx.org.timeZone;
  const proc = can(ctx, "procurement.process") && !ctx.support;
  const decide = can(ctx, "quotations.decide") && !ctx.support;
  const live = ["open", "evaluating"].includes(rfq.status);
  const suppliers = proc && live ? (await listSuppliers(ctx, { status: "active" })) : [];
  const quoted = new Set(comparison.map((c) => c.q.supplierId));
  const invitable = suppliers.filter((s) => !invited.some((i) => i.id === s.id));
  const selected = comparison.find((c) => c.q.id === rfq.selectedQuotationId);
  return (
    <>
      <PageHeader title={`${rfq.number} · ${rfq.title}`} description={`For ${request.number} · ${request.title}${rfq.dueDate ? ` · Quotes due ${formatDate(rfq.dueDate, tz)}` : ""}`}
        crumbs={[{ label: "Procurement", href: `${base}/procurement` }, { label: rfq.number }]}
        actions={<div className="flex gap-2 items-center"><Link href={`${base}/requests/${request.id}`} className="btn btn-sm">Open request</Link><StatusBadge status={rfq.status === "awarded" ? "approved" : rfq.status === "evaluating" ? "pending" : rfq.status === "open" ? "submitted" : "cancelled"} label={rfq.status} /></div>} />
      {selected && <div className="mb-4"><Notice tone="green" title={`Selected: ${selected.supplier} · ${selected.q.currency} ${Number(selected.q.total).toLocaleString("en", { minimumFractionDigits: 2 })}`}>
        {rfq.decisionReason} <span className="text-ink-3">— {d.decider}, {rfq.decidedAt ? formatDateTime(rfq.decidedAt, tz) : ""}{rfq.decisionNotLowest ? " · not the lowest compliant quotation" : ""}</span></Notice></div>}
      <Card title="Comparison" description={`Approved amount: ${request.currency} ${Number(d.approvedAmount).toLocaleString("en", { minimumFractionDigits: 2 })}. Flags show facts only; the decision and its reason are recorded by a person.`} pad={false} className="mb-6">
        {comparison.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No quotations recorded yet.</p> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Request item</th>{comparison.map((c) => <th key={c.q.id} className="text-right">{c.supplier}</th>)}</tr></thead>
            <tbody>
              {d.requestItems.map((ri) => (
                <tr key={ri.id}><td>{ri.description} <span className="text-ink-3">× {Number(ri.quantity)}</span></td>
                  {comparison.map((c) => { const li = c.items.find((i) => i.requestItemId === ri.id) ?? c.items.find((i) => i.lineNo === ri.lineNo); return <td key={c.q.id} className="text-right">{li ? <><Money v={li.total} /><div className="text-[11.5px] text-ink-3">{Number(li.quantity)} × {li.unitPrice}</div></> : <span className="text-ink-3">—</span>}</td>; })}</tr>))}
              <tr><td>Tax</td>{comparison.map((c) => <td key={c.q.id} className="text-right"><Money v={c.q.taxAmount} /></td>)}</tr>
              <tr className="font-semibold"><td>Total</td>{comparison.map((c) => <td key={c.q.id} className="text-right"><Money v={c.q.total} c={c.q.currency} /></td>)}</tr>
              <tr><td>Delivery</td>{comparison.map((c) => <td key={c.q.id} className="text-right">{c.q.deliveryDays != null ? `${c.q.deliveryDays} days` : "—"}</td>)}</tr>
              <tr><td>Payment terms</td>{comparison.map((c) => <td key={c.q.id} className="text-right text-[12.5px]">{c.q.paymentTerms ?? "—"}</td>)}</tr>
              <tr><td>Warranty</td>{comparison.map((c) => <td key={c.q.id} className="text-right text-[12.5px]">{c.q.warranty ?? "—"}</td>)}</tr>
              <tr><td>Valid until</td>{comparison.map((c) => <td key={c.q.id} className="text-right text-[12.5px]">{c.q.validUntil ? formatDate(c.q.validUntil, tz) : "—"}</td>)}</tr>
              <tr><td>Flags</td>{comparison.map((c) => <td key={c.q.id} className="text-right"><div className="flex flex-wrap gap-1 justify-end">
                {c.flags.lowest && <Badge tone="green">Lowest compliant</Badge>}{c.flags.overApproved && <Badge tone="amber">Above approved amount</Badge>}{c.flags.expired && <Badge tone="red">Expired</Badge>}{c.flags.notCompliant && <Badge tone="red">Does not meet requirements</Badge>}{c.flags.supplierBlocked && <Badge tone="red">Supplier blocked</Badge>}
                {c.q.status === "selected" && <Badge tone="green">Selected</Badge>}</div></td>)}</tr>
              {proc && live && <tr><td /> {comparison.map((c) => <td key={c.q.id} className="text-right"><details><summary className="cursor-pointer text-[12px] link">Remove</summary><div className="mt-2 text-left"><GenericForm idPrefix={`wd${c.q.id.slice(0, 5)}`} cols={1} danger action={withdrawAction.bind(null, ctx.org.slug, c.q.id)} submit="Remove quotation" fields={[{ name: "reason", label: "Reason" }]} /></div></details></td>)}</tr>}
            </tbody>
          </table></div>
        )}
      </Card>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {decide && rfq.status === "evaluating" && comparison.length > 0 && (
            <Card title="Record the selection" description="Choose a quotation and explain why. If it is not the lowest compliant one, a fuller justification is required. This cannot be undone.">
              <GenericForm idPrefix="sel" cols={1} action={selectAction.bind(null, ctx.org.slug, rfq.id)} submit="Record selection" fields={[
                { name: "quotationId", label: "Quotation", type: "select", options: [{ value: "", label: "Choose…" }, ...comparison.filter((c) => !c.flags.expired && !c.flags.supplierBlocked).map((c) => ({ value: c.q.id, label: `${c.supplier} · ${c.q.currency} ${c.q.total}${c.flags.lowest ? " (lowest compliant)" : ""}` }))] },
                { name: "reason", label: "Reason for the decision", type: "textarea" },
              ]} />
            </Card>
          )}
          {proc && live && (
            <Card title="Record a quotation" description="Enter what the supplier quoted. Attach the supplier's quotation document below.">
              <QuotationForm action={quotationAction.bind(null, ctx.org.slug, rfq.id)} suppliers={suppliers.filter((s) => !quoted.has(s.id)).map((s) => ({ value: s.id, label: `${s.name}${invited.some((i) => i.id === s.id) ? " (invited)" : ""}` }))}
                items={d.requestItems.map((i) => ({ requestItemId: i.id, description: i.description, quantity: String(Number(i.quantity)), unit: i.unit, unitPrice: "" }))} />
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <Card title="Invited suppliers">
            {invited.length === 0 ? <p className="text-[13px] text-ink-3">None yet.</p> : <ul className="text-[13px] space-y-1 mb-3">{invited.map((s) => <li key={s.id} className="flex justify-between"><Link className="link" href={`${base}/suppliers/${s.id}`}>{s.name}</Link>{quoted.has(s.id) ? <Badge tone="green">Quoted</Badge> : <Badge>Waiting</Badge>}</li>)}</ul>}
            {proc && live && invitable.length > 0 && <GenericForm idPrefix="inv" cols={1} action={inviteAction.bind(null, ctx.org.slug, rfq.id)} submit="Add supplier" fields={[{ name: "supplierIds", label: "Supplier", type: "select", options: invitable.map((s) => ({ value: s.id, label: s.name })) }]} />}
          </Card>
          <Attachments slug={ctx.org.slug} type="rfq" subjectId={rfq.id} rows={d.attachments} canUpload={proc} title="Quotation documents" kinds={[{ value: "quotation", label: "Supplier quotation" }, { value: "evaluation", label: "Evaluation sheet" }, { value: "other", label: "Other" }]} />
          {proc && rfq.status !== "cancelled" && <Card title="Cancel RFQ"><GenericForm idPrefix="crfq" cols={1} danger action={cancelRfqAction.bind(null, ctx.org.slug, rfq.id)} submit="Cancel RFQ" fields={[{ name: "reason", label: "Reason" }]} /></Card>}
        </div>
      </div>
    </>
  );
}
