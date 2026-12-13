import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { getInvoice, INVOICE_STATUS_LABEL, METHOD_LABEL } from "@/modules/invoices/service";
import { Attachments } from "@/ui/Attachments";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, formatDate, formatDateTime, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { cancelInvoiceAction, decideInvoiceAction, paymentAction, rematchAction, voidPaymentAction } from "../actions";
import { invoiceTone } from "../tone";

export default async function InvoicePage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (ctx.org.type === "council" || !ctx.features.has("invoices")) notFound();
  const base = `/o/${ctx.org.slug}`;
  const d = await getInvoice(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const { i } = d;
  const tz = ctx.org.timeZone;
  const ro = !!ctx.support;
  const manage = can(ctx, "invoices.manage") && !ro;
  const verify = can(ctx, "invoices.verify") && !ro && (i.enteredBy !== ctx.user.id || !ctx.approvalsRequired);
  const pay = can(ctx, "payments.record") && ctx.features.has("payments") && !ro;
  const owing = ["approved", "partially_paid"].includes(i.status);
  const poLine = new Map(d.poLines.map((l) => [l.id, l]));
  return (
    <>
      <PageHeader title={`${i.number} · ${d.supplier.name}`} description={`Supplier invoice ${i.supplierInvoiceNo} · against ${d.po.number}`} crumbs={[{ label: "Invoices", href: `${base}/invoices` }, { label: i.number }]}
        actions={<div className="flex items-center gap-2">
          <Link className="btn btn-sm" href={`${base}/purchase-orders/${d.po.id}`}>Purchase order</Link>
          {manage && i.status === "received" && <ActionButton className="btn btn-sm" label="Check match again" action={rematchAction.bind(null, ctx.org.slug, i.id)} />}
          <StatusBadge status={invoiceTone(i.status)} label={INVOICE_STATUS_LABEL[i.status]} />
        </div>} />
      {i.status === "received" && i.enteredBy === ctx.user.id && ctx.approvalsRequired && <div className="mb-4"><Notice>Waiting for someone else to approve. You cannot approve an invoice you entered.</Notice></div>}
      {i.status === "cancelled" && <div className="mb-4"><Notice tone="red" title="Cancelled">{i.cancelReason}</Notice></div>}
      {i.status === "rejected" && <div className="mb-4"><Notice tone="red" title="Rejected">{i.rejectedReason ?? "No comment."}</Notice></div>}
      <div className="mb-4">
        {i.matchStatus === "matched"
          ? <Notice tone="green" title="Three-way match passed">Quantities and prices agree with the purchase order and the goods received.</Notice>
          : <Notice tone="amber" title="Discrepancies found">
              <ul className="list-disc pl-5 space-y-0.5">{i.matchIssues.map((m, k) => <li key={k}>{m.message}</li>)}</ul>
              <p className="mt-2">This invoice can only be approved if the approver writes down why the difference is acceptable.{i.overrideReason ? "" : " Nothing is approved automatically."}</p>
            </Notice>}
      </div>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Invoice lines" pad={false}>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>#</th><th>Description</th><th className="text-right">Qty</th><th className="text-right">Unit price</th><th className="text-right">PO price</th><th className="text-right">Received on PO</th><th className="text-right">Total</th></tr></thead>
              <tbody>{d.lines.map((l) => { const p = l.poLineId ? poLine.get(l.poLineId) : undefined; return <tr key={l.id}><td>{l.lineNo}</td><td>{l.description}</td><td className="text-right num">{Number(l.quantity)}</td><td className="text-right"><Money v={l.unitPrice} /></td><td className="text-right">{p ? <Money v={p.unitPrice} /> : "—"}</td><td className="text-right num">{p ? Number(p.receivedQty) : "—"}</td><td className="text-right"><Money v={l.total} /></td></tr>; })}</tbody>
              <tfoot><tr><td colSpan={6} className="text-right">Subtotal</td><td className="text-right"><Money v={i.subtotal} /></td></tr><tr><td colSpan={6} className="text-right">Tax</td><td className="text-right"><Money v={i.taxAmount} /></td></tr><tr><td colSpan={6} className="text-right font-semibold">Total</td><td className="text-right font-semibold"><Money v={i.total} c={i.currency} /></td></tr></tfoot>
            </table></div>
          </Card>
          <Card title="Payments" description="Records of payments made outside this system (bank, cheque, cash). Recording one here does not move any money." pad={false}>
            {d.payments.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No payments recorded.</p> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Payment</th><th>Paid on</th><th>Method</th><th>Reference</th><th>By</th><th className="text-right">Amount</th><th></th></tr></thead>
                <tbody>{d.payments.map(({ p, by }) => <tr key={p.id} className={p.status === "voided" ? "opacity-60" : ""}><td className="font-medium">{p.number}</td><td>{formatDate(p.paidOn, tz)}</td><td>{METHOD_LABEL[p.method as keyof typeof METHOD_LABEL]}</td><td>{p.reference ?? "—"}</td><td>{by}</td>
                  <td className="text-right">{p.status === "voided" ? <s><Money v={p.amount} /></s> : <Money v={p.amount} />}</td>
                  <td>{p.status === "voided" ? <Badge tone="neutral">Voided: {p.voidReason}</Badge> : pay ? <details><summary className="link text-[12.5px] cursor-pointer">Void</summary><div className="mt-2 w-64"><GenericForm idPrefix={`void-${p.id.slice(0, 6)}`} cols={1} danger action={voidPaymentAction.bind(null, ctx.org.slug, p.id)} submit="Void payment" fields={[{ name: "reason", label: "Reason" }]} /></div></details> : null}</td></tr>)}</tbody></table></div>
            )}
            {d.outstanding !== null && <div className="px-5 py-3 border-t border-line text-[13px] flex justify-between"><span>Paid <Money v={d.paid} /></span><span className="font-semibold">Outstanding <Money v={d.outstanding} c={i.currency} /></span></div>}
          </Card>
        </div>
        <div className="space-y-6">
          {verify && i.status === "received" && (
            <Card title="Approve this invoice" description="Approval records the amount as spent against the budget and releases the matching commitment.">
              <GenericForm idPrefix="invd" cols={1} action={decideInvoiceAction.bind(null, ctx.org.slug, i.id)} submit="Record decision" fields={[
                { name: "decision", label: "Decision", type: "select", options: [{ value: "approve", label: "Approve for payment" }, { value: "reject", label: "Reject" }] },
                ...(i.matchStatus === "discrepancy" ? [{ name: "overrideReason", label: "Why is the discrepancy acceptable? (required to approve)", type: "textarea" as const }] : []),
                { name: "comment", label: "Comment", type: "textarea" }]} />
            </Card>
          )}
          {pay && owing && (
            <Card title="Record a payment" description={`Outstanding: ${i.currency} ${d.outstanding}`}>
              <GenericForm idPrefix="pay" cols={1} action={paymentAction.bind(null, ctx.org.slug, i.id)} submit="Record payment" fields={[
                { name: "amount", label: "Amount", type: "money", defaultValue: d.outstanding }, { name: "paidOn", label: "Paid on", type: "date", defaultValue: new Date().toISOString().slice(0, 10) },
                { name: "method", label: "Method", type: "select", options: Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label })) },
                { name: "reference", label: "Bank / cheque reference" }, { name: "notes", label: "Notes", type: "textarea" }]} />
            </Card>
          )}
          <Card title="Summary">
            <dl className="text-[13px] space-y-2">{([["Supplier", <Link key="s" className="link" href={`${base}/suppliers/${d.supplier.id}`}>{d.supplier.name}</Link>], ["Bank account", d.supplier.hint ? `ending ${d.supplier.hint}` : "—"],
              ["Invoice date", formatDate(i.invoiceDate, tz)], ["Due", i.dueDate ? formatDate(i.dueDate, tz) : "—"], ["Entered by", `${d.enteredBy} · ${formatDateTime(i.createdAt, tz)}`],
              ["Decided by", d.approvedBy ? `${d.approvedBy} · ${formatDateTime(i.approvedAt!, tz)}${i.approvalWaived ? " (approvals off)" : ""}` : "—"]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-ink-3">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>
            {i.overrideReason && <div className="mt-3 text-[13px]"><div className="text-ink-3">Discrepancy accepted because</div><div>{i.overrideReason}</div></div>}
            {i.notes && <div className="mt-3 text-[13px]"><div className="text-ink-3">Notes</div><div className="whitespace-pre-wrap">{i.notes}</div></div>}
          </Card>
          <Attachments slug={ctx.org.slug} type="invoice" subjectId={i.id} rows={d.attachments} canUpload={manage} kinds={[{ value: "invoice", label: "Supplier invoice" }, { value: "other", label: "Other" }]} />
          {manage && ["received", "approved"].includes(i.status) && <Card title="Cancel invoice" description="For an invoice entered by mistake. If it was approved, the spend is reversed."><GenericForm idPrefix="cinv" cols={1} danger action={cancelInvoiceAction.bind(null, ctx.org.slug, i.id)} submit="Cancel invoice" fields={[{ name: "reason", label: "Reason" }]} /></Card>}
        </div>
      </div>
    </>
  );
}
