import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { getDoc, KIND_LABEL, METHOD_LABEL, SALES_STATUS_LABEL, salesVisible } from "@/modules/sales/service";
import { taxSummary } from "@/modules/sales/tax";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, formatDate, formatDateTime, Money, Notice, PageHeader } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { convertAction, creditNoteAction, deleteDraftAction, issueAction, quoteStatusAction, receiptAction, voidAction, voidReceiptAction } from "../actions";
import { salesTone } from "../tone";

export default async function SalesDoc({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (!salesVisible(ctx)) notFound();
  const d = await getDoc(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const { doc, lines, customer, receipts, related } = d;
  const base = `/o/${ctx.org.slug}`, tz = ctx.org.timeZone, slug = ctx.org.slug;
  const ro = !!ctx.support;
  const manage = can(ctx, "sales.manage") && !ro, issue = can(ctx, "sales.issue") && !ro, takeMoney = can(ctx, "sales.receipts") && !ro;
  const today = new Date().toISOString().slice(0, 10);
  const open = ["issued", "partially_paid"].includes(doc.status);
  const overdue = doc.kind === "invoice" && open && (doc.dueDate ?? doc.issueDate) < today;
  const label = `${KIND_LABEL[doc.kind]} ${doc.number ?? "(draft)"}`;
  const summary = taxSummary(lines.map((l) => ({ taxCode: l.taxCode, taxRate: l.taxRate, net: l.net, tax: l.tax })));
  const dl = (rows: [string, React.ReactNode][]) => <dl className="space-y-2 text-[13px]">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-ink-3">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>;
  return (
    <>
      <PageHeader title={`${label} · ${customer.name}`} description={doc.reference ? `Reference: ${doc.reference}` : undefined} crumbs={[{ label: "Sales", href: `${base}/sales?tab=${doc.kind === "quote" ? "quotes" : doc.kind === "credit_note" ? "credit_notes" : "invoices"}` }, { label: doc.number ?? "Draft" }]}
        actions={<div className="flex flex-wrap items-center gap-2">
          <a className="btn btn-sm" href={`/api/orgs/${slug}/sales/${doc.id}/pdf`} target="_blank" rel="noopener">PDF</a>
          {manage && doc.status === "draft" && <Link className="btn btn-sm" href={`${base}/sales/${doc.id}/edit`}>Edit</Link>}
          {manage && doc.status === "draft" && <ActionButton className="btn btn-sm btn-ghost" label="Delete draft" confirm="Delete this draft?" action={deleteDraftAction.bind(null, slug, doc.id)} />}
          {issue && doc.status === "draft" && doc.kind !== "quote" && <ActionButton className="btn btn-sm btn-primary" label={doc.kind === "invoice" ? "Issue invoice" : "Issue credit note"} confirm="Once issued it gets its permanent number and cannot be edited. Continue?" action={issueAction.bind(null, slug, doc.id)} />}
          {manage && doc.kind === "quote" && doc.status === "draft" && <ActionButton className="btn btn-sm" label="Mark as sent" action={quoteStatusAction.bind(null, slug, doc.id, "sent")} />}
          {manage && doc.kind === "quote" && ["draft", "sent", "declined"].includes(doc.status) && <ActionButton className="btn btn-sm" label="Accepted" action={quoteStatusAction.bind(null, slug, doc.id, "accepted")} />}
          {manage && doc.kind === "quote" && ["draft", "sent", "accepted"].includes(doc.status) && <ActionButton className="btn btn-sm btn-ghost" label="Declined" action={quoteStatusAction.bind(null, slug, doc.id, "declined")} />}
          {manage && doc.kind === "quote" && ["draft", "sent", "accepted"].includes(doc.status) && <ActionButton className="btn btn-sm btn-primary" label="Convert to invoice" action={convertAction.bind(null, slug, doc.id)} />}
          {issue && doc.kind === "invoice" && open && <ActionButton className="btn btn-sm" label="Credit note" confirm="Create a draft credit note for this invoice?" action={creditNoteAction.bind(null, slug, doc.id)} />}
          <Badge tone={salesTone(doc.status, overdue)}>{overdue ? "Overdue" : SALES_STATUS_LABEL[doc.status]}</Badge>
        </div>} />
      {doc.status === "draft" && doc.kind !== "quote" && <div className="mb-4"><Notice>Draft: not yet sent to the customer. The PDF is watermarked until you issue it.</Notice></div>}
      {doc.status === "void" && <div className="mb-4"><Notice tone="red" title="Void">{doc.voidReason} · {d.voidedBy}{doc.voidedAt ? ` · ${formatDateTime(doc.voidedAt, tz)}` : ""}</Notice></div>}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Lines" pad={false}>
            <div className="overflow-x-auto"><table className="table">
              <thead><tr><th>#</th><th>Description</th><th className="text-right">Qty</th><th className="text-right">Price</th><th className="text-right">Disc</th><th>Tax</th><th className="text-right">Amount</th></tr></thead>
              <tbody>{lines.map((l) => (
                <tr key={l.id}><td>{l.lineNo}</td><td>{l.description}</td><td className="text-right num whitespace-nowrap">{Number(l.quantity)} {l.unit}</td><td className="text-right"><Money v={l.unitPrice} /></td>
                  <td className="text-right num">{Number(l.discountPct) ? `${Number(l.discountPct)}%` : "—"}</td><td className="whitespace-nowrap">{l.taxCode === "NONE" ? "—" : `${l.taxCode} ${Number(l.taxRate)}%`}</td><td className="text-right"><Money v={l.net} /></td></tr>))}</tbody>
              <tfoot>
                <tr><td colSpan={6} className="text-right">Subtotal</td><td className="text-right"><Money v={doc.subtotal} /></td></tr>
                {summary.filter((s) => s.taxCode !== "NONE").map((s) => <tr key={s.taxCode + s.taxRate}><td colSpan={6} className="text-right">{s.taxCode} {Number(s.taxRate)}% on <Money v={s.net} /></td><td className="text-right"><Money v={s.tax} /></td></tr>)}
                <tr><td colSpan={6} className="text-right font-semibold">Total ({doc.currency})</td><td className="text-right font-semibold"><Money v={doc.total} /></td></tr>
              </tfoot>
            </table></div>
          </Card>
          {doc.kind === "invoice" && doc.status !== "draft" && (
            <Card title="Money received" description={open ? `Unpaid: ${doc.currency} ${Number(d.outstanding).toLocaleString("en", { minimumFractionDigits: 2 })}` : undefined} pad={false}>
              {receipts.length === 0 ? <p className="p-5 text-[13px] text-ink-3">Nothing received yet.</p> : (
                <div className="overflow-x-auto"><table className="table"><thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th><th /></tr></thead>
                  <tbody>{receipts.map((r) => (
                    <tr key={r.id} className={r.voidedAt ? "opacity-60" : ""}><td className="font-medium">{r.number}{r.voidedAt && <> <Badge tone="red">Void</Badge></>}</td><td>{formatDate(r.receivedOn, tz)}</td><td>{METHOD_LABEL[r.method]}</td><td>{r.voidedAt ? r.voidReason : r.reference ?? "—"}</td><td className="text-right"><Money v={r.amount} /></td>
                      <td>{takeMoney && !r.voidedAt && <details><summary className="link text-[12.5px] cursor-pointer">Void</summary><div className="mt-2 w-64"><GenericForm idPrefix={`vr-${r.id.slice(0, 6)}`} cols={1} danger action={voidReceiptAction.bind(null, slug, r.id)} submit="Void receipt" fields={[{ name: "reason", label: "Reason" }]} /></div></details>}</td></tr>))}</tbody></table></div>
              )}
              {takeMoney && open && <div className="p-5 border-t border-line"><GenericForm idPrefix="rc" cols={3} action={receiptAction.bind(null, slug, doc.id)} submit="Record receipt" resetOnSuccess fields={[
                { name: "amount", label: "Amount", type: "money", defaultValue: d.outstanding }, { name: "receivedOn", label: "Received on", type: "date", defaultValue: today },
                { name: "method", label: "Method", type: "select", options: Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label })), defaultValue: "bank_transfer" },
                { name: "reference", label: "Reference", placeholder: "e.g. bank transfer ref", full: true }]} /></div>}
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <Card title="Summary">{dl([
            ["Customer", <Link key="c" className="link" href={`${base}/customers/${customer.id}`}>{customer.name}</Link>],
            ["Customer TIN", customer.tin ?? "—"],
            [doc.kind === "quote" ? "Quote date" : "Date", formatDate(doc.issueDate, tz)],
            ...(doc.kind === "invoice" ? [["Due", doc.dueDate ? formatDate(doc.dueDate, tz) : "—"] as [string, React.ReactNode]] : []),
            ...(doc.kind === "quote" ? [["Valid until", doc.validUntil ? formatDate(doc.validUntil, tz) : "—"] as [string, React.ReactNode]] : []),
            ...(doc.kind === "invoice" ? [["Paid", <Money key="p" v={doc.paidAmount} />], ["Credited", <Money key="cr" v={doc.creditedAmount} />], ["Unpaid", <Money key="u" v={open ? d.outstanding : "0"} className="font-semibold" />]] as [string, React.ReactNode][] : []),
            ["Created by", `${d.createdBy} · ${formatDateTime(doc.createdAt, tz)}`],
            ...(d.issuedBy ? [[doc.kind === "quote" ? "Sent by" : "Issued by", `${d.issuedBy}${doc.issuedAt ? ` · ${formatDateTime(doc.issuedAt, tz)}` : ""}`] as [string, React.ReactNode]] : []),
          ])}</Card>
          {related.length > 0 && <Card title="Related">{dl(related.map((r) => [KIND_LABEL[r.kind], <Link key={r.id} className="link" href={`${base}/sales/${r.id}`}>{r.number ?? "Draft"} · {SALES_STATUS_LABEL[r.status]}</Link>]))}</Card>}
          {doc.notes && <Card title="Notes on the document"><p className="text-[13px] whitespace-pre-wrap">{doc.notes}</p></Card>}
          {doc.internalNotes && <Card title="Internal notes"><p className="text-[13px] whitespace-pre-wrap">{doc.internalNotes}</p></Card>}
          {issue && doc.kind !== "quote" && ["issued", "partially_paid", "paid"].includes(doc.status) && (doc.kind === "credit_note" || (Number(doc.paidAmount) === 0 && Number(doc.creditedAmount) === 0)) && (
            <Card title={`Void ${KIND_LABEL[doc.kind].toLowerCase()}`} description="For mistakes only. The number stays used and the void is logged.">
              <GenericForm idPrefix="void" cols={1} danger action={voidAction.bind(null, slug, doc.id)} submit="Void" fields={[{ name: "reason", label: "Reason" }]} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
