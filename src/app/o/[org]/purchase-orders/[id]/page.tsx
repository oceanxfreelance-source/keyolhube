import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { getPo, PO_STATUS_LABEL } from "@/modules/orders/service";
import { INVOICE_STATUS_LABEL, invoicesForPo } from "@/modules/invoices/service";
import { invoiceTone } from "../../invoices/tone";
import { listSuppliers } from "@/modules/suppliers/service";
import { purchaseRatings } from "@/modules/suppliers/performance";
import { RateSupplier } from "../../suppliers/RateSupplier";
import { Attachments } from "@/ui/Attachments";
import { ActionButton } from "@/ui/ConfirmButton";
import { Card, formatDate, formatDateTime, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { cancelPoAction, closePoAction, decidePoAction, issuePoAction, savePoAction, submitPoAction } from "../actions";
import { PoForm } from "../PoForm";
import { poTone } from "../tone";

export default async function PoPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (ctx.org.type === "council") notFound();
  const base = `/o/${ctx.org.slug}`;
  const d = await getPo(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const { po, lines, supplier, request } = d;
  const tz = ctx.org.timeZone;
  const ro = !!ctx.support;
  const manage = can(ctx, "po.manage") && !ro, approve = can(ctx, "po.approve") && !ro && (po.createdBy !== ctx.user.id || !ctx.approvalsRequired), issue = can(ctx, "po.issue") && !ro;
  const receive = can(ctx, "receiving.record") && !ro && ["issued", "partially_received"].includes(po.status);
  const invoices = await invoicesForPo(ctx, po.id);
  const enterInv = can(ctx, "invoices.manage") && !ro && ctx.features.has("invoices") && ["issued", "partially_received", "received", "closed"].includes(po.status);
  const seeInv = ["invoices.manage", "invoices.verify", "payments.record"].some((p) => can(ctx, p));
  const suppliers = manage && po.status === "draft" ? await listSuppliers(ctx, { status: "active" }) : [];
  const ratings = po.issuedAt && po.status !== "cancelled" ? await purchaseRatings(ctx, { poId: po.id }) : null;
  return (
    <>
      <PageHeader title={`${po.number} · ${supplier.name}`} description={`For ${request.number} · ${request.title}`} crumbs={[{ label: "Purchase orders", href: `${base}/purchase-orders` }, { label: po.number }]}
        actions={<div className="flex items-center gap-2">
          <a className="btn btn-sm" href={`/api/orgs/${ctx.org.slug}/purchase-orders/${po.id}/pdf`} target="_blank" rel="noopener">PDF</a>
          <Link className="btn btn-sm" href={`${base}/requests/${request.id}`}>Request</Link>
          {manage && po.status === "draft" && <ActionButton className="btn btn-sm btn-primary" label={ctx.approvalsRequired ? "Send for approval" : "Approve PO"} action={submitPoAction.bind(null, ctx.org.slug, po.id)} />}
          {issue && po.status === "approved" && <ActionButton className="btn btn-sm btn-primary" label="Mark as issued to supplier" confirm="Confirm the PO has been sent to the supplier." action={issuePoAction.bind(null, ctx.org.slug, po.id)} />}
          {receive && <Link className="btn btn-sm btn-primary" href={`${base}/receiving/new?po=${po.id}`}>Receive goods</Link>}
          {enterInv && <Link className="btn btn-sm" href={`${base}/invoices/new?po=${po.id}`}>Enter invoice</Link>}
          <StatusBadge status={poTone(po.status)} label={PO_STATUS_LABEL[po.status]} />
        </div>} />
      {po.status === "pending_approval" && po.createdBy === ctx.user.id && ctx.approvalsRequired && <div className="mb-4"><Notice>Waiting for someone else with approval rights. You cannot approve a purchase order you created.</Notice></div>}
      {po.status === "cancelled" && <div className="mb-4"><Notice tone="red" title="Cancelled">{po.cancelReason}</Notice></div>}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {manage && po.status === "draft" ? (
            <Card title="Edit draft">
              <PoForm action={savePoAction.bind(null, ctx.org.slug, request.id, po.id)} submit="Save draft" suppliers={suppliers.map((s) => ({ value: s.id, label: s.name }))}
                initial={{ supplierId: po.supplierId, deliveryDate: po.deliveryDate ?? "", deliveryAddress: po.deliveryAddress ?? "", paymentTerms: po.paymentTerms ?? "", terms: po.terms ?? "", notes: po.notes ?? "", taxAmount: po.taxAmount, lines: lines.map((l) => ({ requestItemId: l.requestItemId ?? "", description: l.description, quantity: String(Number(l.quantity)), unit: l.unit, unitPrice: l.unitPrice })) }} />
            </Card>
          ) : (
            <Card title="Lines" pad={false}>
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>#</th><th>Description</th><th className="text-right">Qty</th><th className="text-right">Received</th><th className="text-right">Unit price</th><th className="text-right">Total</th></tr></thead>
                <tbody>{lines.map((l) => <tr key={l.id}><td>{l.lineNo}</td><td>{l.description}</td><td className="text-right num">{Number(l.quantity)} {l.unit}</td><td className="text-right num">{Number(l.receivedQty)}</td><td className="text-right"><Money v={l.unitPrice} /></td><td className="text-right"><Money v={l.total} /></td></tr>)}</tbody>
                <tfoot><tr><td colSpan={5} className="text-right">Subtotal</td><td className="text-right"><Money v={po.subtotal} /></td></tr><tr><td colSpan={5} className="text-right">Tax</td><td className="text-right"><Money v={po.taxAmount} /></td></tr><tr><td colSpan={5} className="text-right font-semibold">Total</td><td className="text-right font-semibold"><Money v={po.total} c={po.currency} /></td></tr></tfoot>
              </table></div>
            </Card>
          )}
          <Card title="Deliveries" pad={false}>
            {d.receipts.length === 0 ? <p className="p-5 text-[13px] text-ink-3">Nothing received yet.</p> : (
              <table className="table"><thead><tr><th>Receipt</th><th>Date</th><th>Delivery note</th><th>Lines</th><th>By</th></tr></thead>
                <tbody>{d.receipts.map(({ g, by, lines: gl }) => <tr key={g.id}><td className="font-medium">{g.number}</td><td>{formatDate(g.receivedOn, tz)}</td><td>{g.deliveryNoteNo ?? "—"}</td>
                  <td className="text-[12.5px]">{gl.map((l) => <div key={l.id}>{l.description}: {Number(l.quantityReceived)} received{Number(l.quantityRejected) ? `, ${Number(l.quantityRejected)} rejected` : ""}{l.conditionNote ? ` (${l.conditionNote})` : ""}</div>)}</td><td>{by}</td></tr>)}</tbody></table>
            )}
          </Card>
          {seeInv && invoices.length > 0 && (
            <Card title="Supplier invoices" pad={false}>
              <table className="table"><thead><tr><th>Invoice</th><th>Supplier ref.</th><th>Date</th><th className="text-right">Total</th><th>Status</th></tr></thead>
                <tbody>{invoices.map((i) => <tr key={i.id}><td><Link className="link font-medium" href={`${base}/invoices/${i.id}`}>{i.number}</Link></td><td>{i.supplierInvoiceNo}</td><td>{formatDate(i.invoiceDate, tz)}</td><td className="text-right"><Money v={i.total} /></td><td><StatusBadge status={invoiceTone(i.status)} label={INVOICE_STATUS_LABEL[i.status]} /></td></tr>)}</tbody></table>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          {approve && po.status === "pending_approval" && (
            <Card title="Approve this purchase order" description="On approval, the budget commitment for the request becomes the PO total.">
              <GenericForm idPrefix="pod" cols={1} action={decidePoAction.bind(null, ctx.org.slug, po.id)} submit="Record decision" fields={[
                { name: "decision", label: "Decision", type: "select", options: [{ value: "approve", label: "Approve" }, { value: "return", label: "Send back to draft" }] }, { name: "comment", label: "Comment", type: "textarea" }]} />
            </Card>
          )}
          <Card title="Summary">
            <dl className="text-[13px] space-y-2">{([["Supplier", <Link key="s" className="link" href={`${base}/suppliers/${supplier.id}`}>{supplier.name}</Link>], ["Required by", po.deliveryDate ? formatDate(po.deliveryDate, tz) : "—"], ["Payment terms", po.paymentTerms ?? "—"],
              ["Created by", `${d.createdBy} · ${formatDateTime(po.createdAt, tz)}`], ["Approved by", d.approvedBy ? `${d.approvedBy} · ${formatDateTime(po.approvedAt!, tz)}${po.approvalWaived ? " (approvals off)" : ""}` : "—"], ["Issued", d.issuedBy ? `${d.issuedBy} · ${formatDateTime(po.issuedAt!, tz)}` : "—"]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-ink-3">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>
          </Card>
          <RateSupplier slug={ctx.org.slug} target={{ poId: po.id }} supplier={{ id: supplier.id, name: supplier.name }} data={ratings} tz={tz} />
          <Attachments slug={ctx.org.slug} type="purchase_order" subjectId={po.id} rows={d.attachments} canUpload={manage} kinds={[{ value: "signed_po", label: "Signed PO" }, { value: "acknowledgement", label: "Supplier acknowledgement" }, { value: "other", label: "Other" }]} />
          {manage && ["draft", "pending_approval", "approved", "issued"].includes(po.status) && d.receipts.length === 0 && <Card title="Cancel purchase order"><GenericForm idPrefix="cpo" cols={1} danger action={cancelPoAction.bind(null, ctx.org.slug, po.id)} submit="Cancel PO" fields={[{ name: "reason", label: "Reason" }]} /></Card>}
          {manage && ["issued", "partially_received", "received"].includes(po.status) && d.receipts.length > 0 && <Card title="Close purchase order" description="Use when nothing more will be delivered."><GenericForm idPrefix="clpo" cols={1} action={closePoAction.bind(null, ctx.org.slug, po.id)} submit="Close PO" fields={[{ name: "reason", label: "Reason" }]} /></Card>}
        </div>
      </div>
    </>
  );
}
