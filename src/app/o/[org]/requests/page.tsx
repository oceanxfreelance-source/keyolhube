import Link from "next/link";
import { FileText, Plus } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listRequests } from "@/modules/requests/service";
import { STATUS_LABEL } from "@/modules/requests/workflow";
import { Badge, Card, EmptyState, formatDate, Money, PageHeader, StatusBadge } from "@/ui/core";

export const metadata = { title: "Purchase requests" };
const FILTERS = ["", "draft", "awaiting_approval", "changes_requested", "approved", "in_procurement", "completed", "rejected", "cancelled"] as const;

export default async function Requests({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ status?: string; q?: string; scope?: string }> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const status = FILTERS.includes(sp.status as never) ? sp.status : "";
  const rows = await listRequests(ctx, { status: status || undefined, q: sp.q?.slice(0, 100), scope: sp.scope === "mine" ? "mine" : "all" });
  const create = can(ctx, "requests.create") && !ctx.support;
  const qs = (s: string) => `?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(sp.q ? { q: sp.q } : {}), ...(sp.scope ? { scope: sp.scope } : {}) })}`;
  return (
    <>
      <PageHeader title="Purchase requests" description="Ask for something to be bought. Each request is checked against the budget and routed to the right approvers."
        crumbs={[{ label: "Overview", href: base }, { label: "Purchase requests" }]}
        actions={create && <Link href={`${base}/requests/new`} className="btn btn-primary"><Plus size={15} /> New request</Link>} />
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {FILTERS.map((s) => <Link key={s || "all"} href={qs(s)} className={`btn btn-sm ${status === s ? "btn-primary" : ""}`}>{s ? STATUS_LABEL[s] : "All"}</Link>)}
        <form method="get" className="ml-auto flex gap-2">
          {status && <input type="hidden" name="status" value={status} />}
          <select name="scope" defaultValue={sp.scope ?? "all"} className="input w-36" aria-label="Whose requests"><option value="all">All I can see</option><option value="mine">Only mine</option></select>
          <input name="q" defaultValue={sp.q} placeholder="Search title or number" className="input w-56" aria-label="Search" /><button className="btn">Search</button>
        </form>
      </div>
      <Card pad={false}>
        {rows.length === 0 ? <EmptyState icon={<FileText size={20} />} title="No purchase requests">{create ? "Create a request to get started." : undefined}</EmptyState> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Number</th><th>Title</th><th>Requester</th><th>Department</th><th>Activity</th><th>Created</th><th className="text-right">Estimated</th><th>Status</th></tr></thead>
            <tbody>{rows.map(({ r, requester, dept, code }) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap"><Link className="link font-medium" href={`${base}/requests/${r.id}`}>{r.number}</Link></td>
                <td>{r.title}{r.budgetException && <> <Badge tone="amber" title="Exceeds the available budget or has no budget line">Budget exception</Badge></>}{r.priority === "urgent" && <> <Badge tone="red">Urgent</Badge></>}</td>
                <td>{requester}</td><td>{dept ?? "—"}</td><td>{code ?? "—"}</td>
                <td className="whitespace-nowrap text-[12.5px]">{formatDate(r.createdAt, ctx.org.timeZone)}</td>
                <td className="text-right"><Money v={r.estimatedTotal} c={r.currency} /></td>
                <td><StatusBadge status={r.status} label={STATUS_LABEL[r.status]} /></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}
