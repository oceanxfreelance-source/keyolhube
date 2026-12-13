import Link from "next/link";
import { notFound } from "next/navigation";
import { Wallet } from "lucide-react";
import { orgPage } from "@/lib/page";
import { METHOD_LABEL, paymentsQueue } from "@/modules/invoices/service";
import { Badge, Card, EmptyState, formatDate, Money, PageHeader } from "@/ui/core";

export const metadata = { title: "Payments" };

export default async function Payments({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (ctx.org.type === "council" || !ctx.features.has("payments")) notFound();
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Payments" description="Approved invoices waiting to be paid, and the payments you have recorded. Payments are made in your bank or by cheque; this system keeps the record and updates the budget — it does not move money." crumbs={[{ label: "Overview", href: base }, { label: "Payments" }]} />;
  const q = await paymentsQueue(ctx).catch(() => null);
  if (!q) return <>{header}<Card><EmptyState title="You do not have access to payments" /></Card></>;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      {header}
      <div className="space-y-6">
        <Card title="To pay" pad={false}>
          {q.due.length === 0 ? <EmptyState icon={<Wallet size={20} />} title="Nothing waiting to be paid" /> : (
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Invoice</th><th>Supplier</th><th>Supplier ref.</th><th>Due</th><th className="text-right">Total</th><th className="text-right">Outstanding</th></tr></thead>
              <tbody>{q.due.map(({ i, supplier, outstanding }) => <tr key={i.id}><td><Link className="link font-medium" href={`${base}/invoices/${i.id}`}>{i.number}</Link></td><td>{supplier}</td><td>{i.supplierInvoiceNo}</td>
                <td>{i.dueDate ? <>{formatDate(i.dueDate, ctx.org.timeZone)} {i.dueDate < today && <Badge tone="red">Overdue</Badge>}</> : "—"}</td><td className="text-right"><Money v={i.total} /></td><td className="text-right font-medium"><Money v={outstanding} c={i.currency} /></td></tr>)}</tbody></table></div>
          )}
        </Card>
        <Card title="Recent payments" pad={false}>
          {q.recent.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No payments recorded yet.</p> : (
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Payment</th><th>Invoice</th><th>Supplier</th><th>Paid on</th><th>Method</th><th>Reference</th><th>By</th><th className="text-right">Amount</th></tr></thead>
              <tbody>{q.recent.map(({ p, inv, invId, supplier, by }) => <tr key={p.id} className={p.status === "voided" ? "opacity-60" : ""}><td className="font-medium">{p.number}{p.status === "voided" && <> <Badge tone="neutral">Voided</Badge></>}</td><td><Link className="link" href={`${base}/invoices/${invId}`}>{inv}</Link></td><td>{supplier}</td><td>{formatDate(p.paidOn, ctx.org.timeZone)}</td><td>{METHOD_LABEL[p.method as keyof typeof METHOD_LABEL]}</td><td>{p.reference ?? "—"}</td><td>{by}</td><td className="text-right"><Money v={p.amount} /></td></tr>)}</tbody></table></div>
          )}
        </Card>
      </div>
    </>
  );
}
