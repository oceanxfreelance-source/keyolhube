import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { orgPage } from "@/lib/page";
import { listPos, PO_STATUS_LABEL } from "@/modules/orders/service";
import { Card, EmptyState, formatDate, Money, PageHeader, StatusBadge } from "@/ui/core";
import { poTone } from "./tone";

export const metadata = { title: "Purchase orders" };

export default async function Pos({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ status?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (ctx.org.type === "council" || !ctx.features.has("purchase_orders")) notFound();
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const status = sp.status && sp.status in PO_STATUS_LABEL ? sp.status : undefined;
  const header = <PageHeader title="Purchase orders" description="Orders to suppliers. Each is approved by someone other than its author before it can be issued." crumbs={[{ label: "Overview", href: base }, { label: "Purchase orders" }]} />;
  const rows = await listPos(ctx, { status }).catch(() => null);
  if (!rows) return <>{header}<Card><EmptyState title="You do not have access to purchase orders" /></Card></>;
  return (
    <>
      {header}
      <div className="flex flex-wrap gap-2 mb-4">{["", ...Object.keys(PO_STATUS_LABEL)].map((s) => <Link key={s || "all"} href={s ? `?status=${s}` : "?"} className={`btn btn-sm ${(status ?? "") === s ? "btn-primary" : ""}`}>{s ? PO_STATUS_LABEL[s as keyof typeof PO_STATUS_LABEL] : "All"}</Link>)}</div>
      <Card pad={false}>
        {rows.length === 0 ? <EmptyState icon={<ClipboardList size={20} />} title="No purchase orders">Raise one from an approved purchase request.</EmptyState> : (
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>PO</th><th>Supplier</th><th>Request</th><th>Created</th><th className="text-right">Total</th><th>Status</th></tr></thead>
            <tbody>{rows.map(({ po, supplier, request }) => <tr key={po.id}><td><Link className="link font-medium" href={`${base}/purchase-orders/${po.id}`}>{po.number}</Link></td><td>{supplier}</td><td>{request}</td><td className="text-[12.5px]">{formatDate(po.createdAt, ctx.org.timeZone)}</td><td className="text-right"><Money v={po.total} c={po.currency} /></td><td><StatusBadge status={poTone(po.status)} label={PO_STATUS_LABEL[po.status]} /></td></tr>)}</tbody></table></div>
        )}
      </Card>
    </>
  );
}
