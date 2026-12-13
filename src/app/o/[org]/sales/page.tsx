import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeDollarSign, CircleAlert, FileText, Receipt } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listDocs, listReceipts, METHOD_LABEL, SALES_STATUS_LABEL, salesVisible } from "@/modules/sales/service";
import { Badge, Card, EmptyState, formatDate, Money, PageHeader, StatCard } from "@/ui/core";
import { salesTone } from "./tone";

export const metadata = { title: "Sales & Invoicing" };
const TABS = [{ k: "invoices", label: "Invoices" }, { k: "quotes", label: "Quotes" }, { k: "credit_notes", label: "Credit notes" }, { k: "receipts", label: "Receipts" }] as const;
const KIND = { invoices: "invoice", quotes: "quote", credit_notes: "credit_note" } as const;

export default async function Sales({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ tab?: string; status?: string; q?: string; overdue?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!salesVisible(ctx)) notFound();
  const sp = await searchParams;
  const tab = (TABS.find((t) => t.k === sp.tab)?.k ?? "invoices") as (typeof TABS)[number]["k"];
  const base = `/o/${ctx.org.slug}`, cur = ctx.org.baseCurrency, tz = ctx.org.timeZone;
  const manage = can(ctx, "sales.manage") && !ctx.support;
  const today = new Date().toISOString().slice(0, 10);
  const inv = await listDocs(ctx, { kind: "invoice" });
  const header = (
    <PageHeader title="Sales & Invoicing" description="Quotes, tax invoices, credit notes and money received from customers." crumbs={[{ label: "Overview", href: base }, { label: "Sales" }]}
      actions={manage && <div className="flex gap-2"><Link className="btn btn-sm" href={`${base}/sales/new?kind=quote`}>New quote</Link><Link className="btn btn-sm btn-primary" href={`${base}/sales/new?kind=invoice`}>New invoice</Link></div>} />
  );
  const stats = (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
      <StatCard label="Owed to you" value={<Money v={inv.totals.outstanding} c={cur} />} icon={BadgeDollarSign} href={`${base}/sales?tab=invoices&status=open`} />
      <StatCard label="Overdue" value={<Money v={inv.totals.overdue} c={cur} />} icon={CircleAlert} tone={Number(inv.totals.overdue) > 0 ? "red" : "green"} href={`${base}/sales?tab=invoices&overdue=1`} />
      <StatCard label="Invoiced this month" value={<Money v={inv.totals.this_month} c={cur} />} icon={Receipt} tone="teal" />
      <StatCard label="Draft invoices" value={inv.totals.drafts} icon={FileText} tone="violet" href={`${base}/sales?tab=invoices&status=draft`} />
    </div>
  );
  const tabs = (
    <div className="flex gap-1 border-b border-line mb-4 overflow-x-auto" role="tablist">
      {TABS.map((t) => <Link key={t.k} href={`${base}/sales?tab=${t.k}`} role="tab" aria-selected={tab === t.k} className={`px-3.5 h-10 inline-flex items-center text-[13.5px] font-medium border-b-2 -mb-px whitespace-nowrap ${tab === t.k ? "border-accent text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}>{t.label}</Link>)}
    </div>
  );
  if (tab === "receipts") {
    const rows = await listReceipts(ctx);
    return <>{header}{stats}{tabs}<Card pad={false}>{rows.length === 0 ? <EmptyState icon={<Receipt size={20} />} title="No receipts yet">Record money received from an issued invoice.</EmptyState> : (
      <div className="overflow-x-auto"><table className="table"><thead><tr><th>Receipt</th><th>Date</th><th>Customer</th><th>Invoice</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th></tr></thead>
        <tbody>{rows.map(({ r, customer, invoice }) => (
          <tr key={r.id} className={r.voidedAt ? "opacity-60" : ""}><td className="font-medium">{r.number}{r.voidedAt && <> <Badge tone="red">Void</Badge></>}</td><td>{formatDate(r.receivedOn, tz)}</td><td>{customer}</td>
            <td><Link className="link" href={`${base}/sales/${r.invoiceId}`}>{invoice}</Link></td><td>{METHOD_LABEL[r.method]}</td><td>{r.reference ?? "—"}</td><td className="text-right"><Money v={r.amount} /></td></tr>))}</tbody></table></div>)}</Card></>;
  }
  const kind = KIND[tab];
  const data = kind === "invoice" && !sp.status && !sp.q && !sp.overdue ? inv : await listDocs(ctx, { kind, status: sp.status?.slice(0, 20), q: sp.q?.slice(0, 100), overdue: sp.overdue === "1" });
  const statuses = kind === "quote" ? ["draft", "sent", "accepted", "declined", "invoiced"] : kind === "invoice" ? ["open", "draft", "issued", "partially_paid", "paid", "void"] : ["draft", "issued", "void"];
  return (
    <>
      {header}{stats}{tabs}
      <form method="get" className="flex flex-wrap gap-2 mb-3">
        <input type="hidden" name="tab" value={tab} />
        <input name="q" defaultValue={sp.q} placeholder="Search number, customer or reference" className="input max-w-sm" aria-label="Search" />
        <select name="status" defaultValue={sp.status ?? ""} className="input w-40" aria-label="Status"><option value="">Any status</option>{statuses.map((s) => <option key={s} value={s}>{s === "open" ? "Unpaid (all)" : SALES_STATUS_LABEL[s as keyof typeof SALES_STATUS_LABEL]}</option>)}</select>
        <button className="btn">Filter</button>
      </form>
      <Card pad={false}>
        {data.rows.length === 0 ? <EmptyState icon={<FileText size={20} />} title={`No ${TABS.find((t) => t.k === tab)!.label.toLowerCase()} yet`}>{kind === "credit_note" ? "Credit notes are raised from an issued invoice." : manage ? <Link className="link" href={`${base}/sales/new?kind=${kind}`}>Create the first one</Link> : null}</EmptyState> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Number</th><th>Date</th><th>Customer</th><th>{kind === "quote" ? "Valid until" : kind === "invoice" ? "Due" : "Invoice"}</th><th>Status</th><th className="text-right">Total</th>{kind === "invoice" && <th className="text-right">Unpaid</th>}</tr></thead>
            <tbody>{data.rows.map(({ d, customer }) => {
              const open = Number(d.total) - Number(d.paidAmount) - Number(d.creditedAmount);
              const overdue = kind === "invoice" && ["issued", "partially_paid"].includes(d.status) && (d.dueDate ?? d.issueDate) < today;
              return (
                <tr key={d.id}><td className="font-medium"><Link className="link" href={`${base}/sales/${d.id}`}>{d.number ?? "Draft"}</Link></td><td>{formatDate(d.issueDate, tz)}</td><td>{customer}</td>
                  <td>{kind === "quote" ? (d.validUntil ? formatDate(d.validUntil, tz) : "—") : kind === "invoice" ? (d.dueDate ? formatDate(d.dueDate, tz) : "—") : d.reference ?? "—"}</td>
                  <td><Badge tone={salesTone(d.status, overdue)}>{overdue ? "Overdue" : SALES_STATUS_LABEL[d.status]}</Badge></td>
                  <td className="text-right"><Money v={d.total} /></td>{kind === "invoice" && <td className="text-right">{["issued", "partially_paid"].includes(d.status) ? <Money v={open.toFixed(2)} /> : "—"}</td>}</tr>);
            })}</tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}
