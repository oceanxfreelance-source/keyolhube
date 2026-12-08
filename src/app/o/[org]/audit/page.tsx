import Link from "next/link";
import { Download, ScrollText } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listAudit } from "@/modules/audit/queries";
import { Badge, Card, EmptyState, formatDateTime, PageHeader } from "@/ui/core";

export const metadata = { title: "Audit log" };
type SP = { q?: string; action?: string; from?: string; to?: string; before?: string };

function Json({ v }: { v: unknown }) {
  if (v == null) return null;
  const entries: [string, unknown][] = typeof v === "object" ? Object.entries(v as Record<string, unknown>) : [["value", v]];
  return <span className="text-[12px] text-ink-2">{entries.slice(0, 6).map(([k, x]) => <span key={k} className="mr-2"><span className="text-ink-3">{k}:</span> {typeof x === "object" ? JSON.stringify(x) : String(x)}</span>)}</span>;
}

export default async function AuditPage({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<SP> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  if (!can(ctx, "audit.view")) return <><PageHeader title="Audit log" /><Card><EmptyState title="You do not have access to the audit log" /></Card></>;
  const f = { q: sp.q, action: sp.action, from: sp.from, to: sp.to, before: sp.before ? Number(sp.before) : undefined };
  const { rows, more, actions } = await listAudit(ctx, f);
  const qs = new URLSearchParams(Object.entries({ q: sp.q, action: sp.action, from: sp.from, to: sp.to }).filter(([, v]) => v) as [string, string][]);
  return (
    <>
      <PageHeader title="Audit log" description="A permanent, tamper-evident record of sensitive actions. Entries cannot be edited or deleted by anyone."
        crumbs={[{ label: "Overview", href: base }, { label: "Audit log" }]}
        actions={can(ctx, "audit.export") ? <a className="btn" href={`${base}/audit/export?${qs}`}><Download size={15} /> Export CSV</a> : undefined} />
      <Card pad={false}>
        <form className="flex flex-wrap items-end gap-3 p-4 border-b border-line" method="get">
          <div className="flex-1 min-w-48"><label className="label" htmlFor="q">Search</label><input id="q" name="q" defaultValue={sp.q} className="input" placeholder="Person, action or record type" /></div>
          <div className="w-56"><label className="label" htmlFor="action">Action</label>
            <select id="action" name="action" defaultValue={sp.action ?? ""} className="input"><option value="">All actions</option>{actions.map((a) => <option key={a} value={a}>{a}</option>)}</select></div>
          <div><label className="label" htmlFor="from">From</label><input id="from" type="date" name="from" defaultValue={sp.from} className="input" /></div>
          <div><label className="label" htmlFor="to">To</label><input id="to" type="date" name="to" defaultValue={sp.to} className="input" /></div>
          <button className="btn">Filter</button>
          {qs.toString() && <Link className="btn btn-ghost" href={`${base}/audit`}>Clear</Link>}
        </form>
        {rows.length === 0 ? <EmptyState icon={<ScrollText size={20} />} title="No matching entries" /> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Time</th><th>Person</th><th>Action</th><th>Record</th><th>Change</th></tr></thead>
              <tbody>
                {rows.map(({ log, actorName, actorEmail }) => (
                  <tr key={log.seq}>
                    <td className="whitespace-nowrap text-[12.5px] num">{formatDateTime(log.at, ctx.org.timeZone)}</td>
                    <td><div className="font-medium">{actorName ?? "System"}</div>{actorEmail && <div className="text-[11.5px] text-ink-3">{actorEmail}</div>}{log.actorKind === "platform_staff" && <Badge tone="amber">OceanX staff</Badge>}</td>
                    <td><code className="text-[12px] bg-surface-2 px-1.5 py-0.5 rounded">{log.action}</code>{log.comment && <div className="text-[12px] text-ink-2 mt-1">“{log.comment}”</div>}</td>
                    <td className="text-[12.5px]">{log.subjectType}</td>
                    <td className="max-w-md">
                      {log.before != null && <div><span className="text-[11px] font-semibold text-ink-3 uppercase mr-1">Before</span><Json v={log.before} /></div>}
                      {log.after != null && <div><span className="text-[11px] font-semibold text-ink-3 uppercase mr-1">After</span><Json v={log.after} /></div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more && <div className="p-4 border-t border-line text-center"><Link className="btn" href={`${base}/audit?${new URLSearchParams({ ...Object.fromEntries(qs), before: String(rows[rows.length - 1]!.log.seq) })}`}>Older entries</Link></div>}
      </Card>
    </>
  );
}
