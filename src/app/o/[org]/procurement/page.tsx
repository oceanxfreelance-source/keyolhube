import Link from "next/link";
import { Workflow } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { procurementQueue, STAGE_LABEL } from "@/modules/procurement/service";
import { STATUS_LABEL } from "@/modules/requests/workflow";
import { Badge, Card, EmptyState, formatDate, Money, PageHeader, StatusBadge } from "@/ui/core";

export const metadata = { title: "Procurement" };

export default async function Procurement({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  const council = ctx.org.type === "council";
  const header = <PageHeader title="Procurement" description={council ? "Approved requests: collect quotations, select a supplier, and track the official process in VIYA. Official POs and PVs are issued in VIYA, not here." : "Approved requests waiting to be bought: collect quotations, select a supplier, then raise a purchase order."} crumbs={[{ label: "Overview", href: base }, { label: "Procurement" }]} />;
  if (!can(ctx, "procurement.process")) return <>{header}<Card><EmptyState title="You do not have access to procurement" /></Card></>;
  const { requests, rfqs } = await procurementQueue(ctx);
  const tz = ctx.org.timeZone;
  const rfqByReq = new Map(rfqs.filter((r) => r.status !== "cancelled").map((r) => [r.requestId, r]));
  return (
    <>
      {header}
      <Card title={`Approved and in progress (${requests.length})`} pad={false} className="mb-6">
        {requests.length === 0 ? <EmptyState icon={<Workflow size={20} />} title="Nothing waiting">Approved purchase requests appear here.</EmptyState> : (
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Request</th><th>Department</th><th>Approved</th><th className="text-right">Committed</th><th>Status</th><th>{council ? "VIYA stage" : "Quotations"}</th></tr></thead>
            <tbody>{requests.map(({ r, dept }) => { const q = rfqByReq.get(r.id); return (
              <tr key={r.id}><td><Link className="link font-medium" href={`${base}/requests/${r.id}`}>{r.number}</Link> · {r.title}{r.priority === "urgent" && <> <Badge tone="red">Urgent</Badge></>}</td><td>{dept ?? "—"}</td>
                <td className="text-[12.5px]">{r.approvedAt ? formatDate(r.approvedAt, tz) : "—"}</td><td className="text-right"><Money v={r.committedAmount} c={r.currency} /></td>
                <td><StatusBadge status={r.status} label={STATUS_LABEL[r.status]} /></td>
                <td className="text-[12.5px]">{council && r.councilStage ? STAGE_LABEL[r.councilStage] : null}{q ? <>{council && r.councilStage ? " · " : ""}<Link className="link" href={`${base}/procurement/rfq/${q.id}`}>{q.number}</Link> ({q.quotes} quote{q.quotes === 1 ? "" : "s"}, {q.status})</> : !r.councilStage && <span className="text-ink-3">Not started</span>}</td></tr>); })}</tbody></table></div>
        )}
      </Card>
      <Card title="Recent RFQs" pad={false}>
        {rfqs.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No RFQs yet. Open an approved request to start one.</p> : (
          <table className="table"><thead><tr><th>RFQ</th><th>Title</th><th>Due</th><th>Quotations</th><th>Status</th></tr></thead>
            <tbody>{rfqs.map((r) => <tr key={r.id}><td><Link className="link font-medium" href={`${base}/procurement/rfq/${r.id}`}>{r.number}</Link></td><td>{r.title}</td><td className="text-[12.5px]">{r.dueDate ? formatDate(r.dueDate, tz) : "—"}</td><td>{r.quotes}</td><td><StatusBadge status={r.status === "awarded" ? "approved" : r.status === "evaluating" ? "pending" : r.status === "open" ? "submitted" : "cancelled"} label={r.status} /></td></tr>)}</tbody></table>
        )}
      </Card>
    </>
  );
}
