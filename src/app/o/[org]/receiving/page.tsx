import Link from "next/link";
import { PackageCheck } from "lucide-react";
import { orgPage } from "@/lib/page";
import { receivingQueue } from "@/modules/orders/service";
import { Card, EmptyState, formatDate, PageHeader } from "@/ui/core";

export const metadata = { title: "Goods receiving" };

export default async function Receiving({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  const council = ctx.org.type === "council";
  const header = <PageHeader title="Goods receiving" description={council ? "Record what arrives against approved requests. Record the VIYA GRN number on the request too." : "Record deliveries against issued purchase orders. Partial deliveries are fine."} crumbs={[{ label: "Overview", href: base }, { label: "Goods receiving" }]} />;
  const q = await receivingQueue(ctx).catch(() => null);
  if (!q) return <>{header}<Card><EmptyState title="You do not have access to receiving" /></Card></>;
  const tz = ctx.org.timeZone;
  return (
    <>
      {header}
      <Card title="Waiting for delivery" pad={false} className="mb-6">
        {council ? (q.requests.length === 0 ? <EmptyState icon={<PackageCheck size={20} />} title="Nothing waiting" /> : (
          <table className="table"><thead><tr><th>Request</th><th>Title</th><th /></tr></thead>
            <tbody>{q.requests.map((r) => <tr key={r.id}><td><Link className="link" href={`${base}/requests/${r.id}`}>{r.number}</Link></td><td>{r.title}</td><td className="text-right"><Link className="btn btn-sm" href={`${base}/receiving/new?request=${r.id}`}>Receive</Link></td></tr>)}</tbody></table>
        )) : (q.pos.length === 0 ? <EmptyState icon={<PackageCheck size={20} />} title="No issued purchase orders waiting" /> : (
          <table className="table"><thead><tr><th>PO</th><th>Supplier</th><th>Required by</th><th>Status</th><th /></tr></thead>
            <tbody>{q.pos.map(({ po, supplier }) => <tr key={po.id}><td><Link className="link" href={`${base}/purchase-orders/${po.id}`}>{po.number}</Link></td><td>{supplier}</td><td>{po.deliveryDate ? formatDate(po.deliveryDate, tz) : "—"}</td><td>{po.status === "partially_received" ? "Partly received" : "Issued"}</td><td className="text-right"><Link className="btn btn-sm" href={`${base}/receiving/new?po=${po.id}`}>Receive</Link></td></tr>)}</tbody></table>
        ))}
      </Card>
      <Card title="Recent receipts" pad={false}>
        {q.recent.length === 0 ? <p className="p-5 text-[13px] text-ink-3">None yet.</p> : (
          <table className="table"><thead><tr><th>Receipt</th><th>Request</th><th>Date</th><th>Delivery note</th><th>By</th></tr></thead>
            <tbody>{q.recent.map(({ g, request, by }) => <tr key={g.id}><td className="font-medium">{g.number}</td><td><Link className="link" href={`${base}/requests/${g.requestId}`}>{request}</Link></td><td>{formatDate(g.receivedOn, tz)}</td><td>{g.deliveryNoteNo ?? "—"}</td><td>{by}</td></tr>)}</tbody></table>
        )}
      </Card>
    </>
  );
}
