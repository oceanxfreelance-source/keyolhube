import Link from "next/link";
import { notFound } from "next/navigation";
import { Receipt } from "lucide-react";
import { orgPage } from "@/lib/page";
import type { InvoiceStatus } from "@/db/schema";
import { INVOICE_STATUS_LABEL, listInvoices } from "@/modules/invoices/service";
import { Badge, Card, EmptyState, formatDate, Money, PageHeader, StatusBadge } from "@/ui/core";
import { invoiceTone } from "./tone";

export const metadata = { title: "Invoices" };

export default async function Invoices({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ status?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (ctx.org.type === "council" || !ctx.features.has("invoices")) notFound();
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const status = sp.status && sp.status in INVOICE_STATUS_LABEL ? sp.status : undefined;
  const header = <PageHeader title="Supplier invoices" description="Each invoice is checked against its purchase order and the goods received (three-way match), then approved by someone other than the person who entered it." crumbs={[{ label: "Overview", href: base }, { label: "Invoices" }]} />;
  const rows = await listInvoices(ctx, { status }).catch(() => null);
  if (!rows) return <>{header}<Card><EmptyState title="You do not have access to invoices" /></Card></>;
  return (
    <>
      {header}
      <div className="flex flex-wrap gap-2 mb-4">{["", ...Object.keys(INVOICE_STATUS_LABEL)].map((s) => <Link key={s || "all"} href={s ? `?status=${s}` : "?"} className={`btn btn-sm ${(status ?? "") === s ? "btn-primary" : ""}`}>{s ? INVOICE_STATUS_LABEL[s as InvoiceStatus] : "All"}</Link>)}</div>
      <Card pad={false}>
        {rows.length === 0 ? <EmptyState icon={<Receipt size={20} />} title="No invoices">Enter a supplier invoice from an issued purchase order.</EmptyState> : (
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Invoice</th><th>Supplier ref.</th><th>Supplier</th><th>PO</th><th>Due</th><th>Match</th><th className="text-right">Total</th><th className="text-right">Outstanding</th><th>Status</th></tr></thead>
            <tbody>{rows.map(({ i, supplier, po, outstanding }) => <tr key={i.id}>
              <td><Link className="link font-medium" href={`${base}/invoices/${i.id}`}>{i.number}</Link></td><td>{i.supplierInvoiceNo}</td><td>{supplier}</td><td>{po}</td>
              <td className="text-[12.5px]">{i.dueDate ? formatDate(i.dueDate, ctx.org.timeZone) : "—"}</td>
              <td>{i.matchStatus === "matched" ? <Badge tone="green">Matched</Badge> : <Badge tone="amber">Discrepancy</Badge>}</td>
              <td className="text-right"><Money v={i.total} c={i.currency} /></td><td className="text-right"><Money v={outstanding} /></td>
              <td><StatusBadge status={invoiceTone(i.status)} label={INVOICE_STATUS_LABEL[i.status]} /></td></tr>)}</tbody></table></div>
        )}
      </Card>
    </>
  );
}
