import { platformAudit } from "@/modules/platform/service";
import { Card, EmptyState, formatDateTime, PageHeader } from "@/ui/core";

export const metadata = { title: "Platform audit" };
export default async function PlatformAuditPage() {
  const rows = await platformAudit();
  return (
    <>
      <PageHeader title="Platform audit" description="Every action by OceanX staff. Actions on an organisation are also written to that organisation's own audit log." />
      <Card pad={false}>{rows.length === 0 ? <EmptyState title="No platform activity yet" /> : (
        <table className="table"><thead><tr><th>Time</th><th>Staff</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>{rows.map(({ log, actorName }) => (
            <tr key={log.seq}><td className="text-[12.5px] whitespace-nowrap">{formatDateTime(log.at, "Indian/Maldives")}</td><td>{actorName}</td><td><code className="text-[12px] bg-surface-2 px-1.5 py-0.5 rounded">{log.action}</code></td>
              <td className="text-[12px] text-ink-2">{log.comment && <div>“{log.comment}”</div>}{log.after != null && <div>{JSON.stringify(log.after)}</div>}</td></tr>
          ))}</tbody></table>
      )}</Card>
    </>
  );
}
