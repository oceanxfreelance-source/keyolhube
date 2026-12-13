import Link from "next/link";
import { ORG_TYPE_LABEL } from "@/modules/access/catalog";
import { platformOverview } from "@/modules/platform/service";
import { Badge, Card, formatDate, PageHeader, StatCard, StatusBadge } from "@/ui/core";

export const metadata = { title: "Organisations" };
export default async function Platform() {
  const { orgs, userCount } = await platformOverview();
  const by = (t: string) => orgs.filter((o) => o.type === t).length;
  return (
    <>
      <PageHeader title="Organisations" description="Registered organisations, their plans and status. Organisation records are not visible here; use support access when a customer asks for help." />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
        <StatCard label="Organisations" value={orgs.length} /><StatCard label="Councils" value={by("council")} /><StatCard label="Companies" value={by("business")} /><StatCard label="Sole proprietors" value={by("sole_trader")} /><StatCard label="Other" value={by("other")} /><StatCard label="User accounts" value={userCount} />
      </div>
      <Card pad={false}>
        <div className="overflow-x-auto"><table className="table">
          <thead><tr><th>Organisation</th><th>Type</th><th>Plan</th><th>Subscription</th><th className="text-right">Members</th><th>Status</th><th>Created</th></tr></thead>
          <tbody>{orgs.map((o) => (
            <tr key={o.id}>
              <td><Link className="link" href={`/platform/orgs/${o.id}`}>{o.name}</Link>{o.is_demo && <> <Badge tone="blue">Demo</Badge></>}<div className="text-[11.5px] text-ink-3">{o.slug}</div></td>
              <td>{ORG_TYPE_LABEL[o.type]}</td><td>{o.plan_name ?? "None"}</td><td>{o.sub_status ? <StatusBadge status={o.sub_status} /> : "None"}</td>
              <td className="text-right num">{o.members}</td><td><StatusBadge status={o.status} /></td><td className="text-[12.5px]">{formatDate(o.created_at, "Indian/Maldives")}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </Card>
    </>
  );
}
