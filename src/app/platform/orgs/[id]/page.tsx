import Link from "next/link";
import { editionAllows, FEATURES, ORG_TYPE_LABEL, type FeatureKey } from "@/modules/access/catalog";
import { platformOrg } from "@/modules/platform/service";
import { Badge, Card, formatDateTime, PageHeader, StatusBadge } from "@/ui/core";
import { ConfirmButton } from "@/app/o/[org]/settings/members/MemberForms";
import { grantAction, overrideAction, revokeGrantAction, statusAction, subscriptionAction } from "../../actions";
import { GrantForm, OverrideForm, StatusForm, SubscriptionForm } from "./Forms";

export default async function PlatformOrg({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { org, sub, overrides, grants, plans, memberCount } = await platformOrg(id);
  const now = new Date();
  const active = grants.find(({ g }) => !g.revokedAt && g.expiresAt > now);
  const edition = org.type === "council" ? "council" : "business";
  return (
    <>
      <PageHeader title={org.name} description={`${ORG_TYPE_LABEL[org.type]} · ${memberCount} active members · ${org.slug}`} crumbs={[{ label: "Organisations", href: "/platform" }, { label: org.name }]}
        actions={<><StatusBadge status={org.status} />{org.isDemo && <Badge tone="blue">Demo</Badge>}</>} />
      <div className="grid lg:grid-cols-2 gap-6 items-start">
        <Card title="Subscription">{sub && <SubscriptionForm action={subscriptionAction.bind(null, org.id)} plans={plans.filter((p) => p.edition === "any" || p.edition === edition)} sub={{ planId: sub.planId, status: sub.status, currentPeriodEnd: sub.currentPeriodEnd, notes: sub.notes }} />}</Card>
        <Card title={org.status === "active" ? "Suspend organisation" : "Activate organisation"} description={org.status === "active" ? "Members lose access immediately. Data is kept." : undefined}>
          <StatusForm action={statusAction.bind(null, org.id, org.status === "active" ? "suspended" : "active")} suspend={org.status === "active"} />
        </Card>
        <Card title="Support access" description="Read-only, time-limited, and recorded in the organisation's own audit log." className="lg:col-span-2">
          {active ? (
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <Badge tone="amber">Open until {formatDateTime(active.g.expiresAt, org.timeZone)}</Badge>
              <Link className="btn btn-sm" href={`/o/${org.slug}`}>Open organisation (read-only)</Link>
              <ConfirmButton label="Close access now" confirm="Close support access now?" action={revokeGrantAction.bind(null, org.id, active.g.id)} />
            </div>
          ) : <GrantForm action={grantAction.bind(null, org.id)} />}
          {grants.length > 0 && (
            <table className="table mt-4"><thead><tr><th>Staff</th><th>Reason</th><th>From</th><th>Until</th><th>State</th></tr></thead>
              <tbody>{grants.map(({ g, staffName }) => (
                <tr key={g.id}><td>{staffName}</td><td className="text-[12.5px]">{g.reason}</td><td className="text-[12.5px]">{formatDateTime(g.startsAt, org.timeZone)}</td><td className="text-[12.5px]">{formatDateTime(g.expiresAt, org.timeZone)}</td>
                  <td>{g.revokedAt ? <StatusBadge status="cancelled" label="Closed" /> : g.expiresAt < now ? <StatusBadge status="expired" /> : <StatusBadge status="active" label="Open" />}</td></tr>
              ))}</tbody></table>
          )}
        </Card>
        <Card title="Feature overrides" description="Exceptions to the plan for this organisation. Edition rules always apply: VIYA features never for non-councils, purchase orders and invoices never for councils." className="lg:col-span-2" pad={false}>
          <table className="table"><thead><tr><th>Feature</th><th>Current override</th><th>Change</th></tr></thead>
            <tbody>{(Object.keys(FEATURES) as FeatureKey[]).map((f) => {
              const o = overrides.find((x) => x.featureKey === f);
              const allowed = editionAllows(org.type, f);
              return (
                <tr key={f}><td>{FEATURES[f]}{!allowed && <> <Badge tone="neutral">Not for this edition</Badge></>}</td>
                  <td>{o ? <Badge tone={o.enabled ? "green" : "red"}>{o.enabled ? "Forced on" : "Forced off"}</Badge> : <span className="text-ink-3">From plan</span>}{o && <div className="text-[11.5px] text-ink-3">{o.reason}</div>}</td>
                  <td><OverrideForm action={overrideAction.bind(null, org.id)} feature={f} mode={o ? (o.enabled ? "on" : "off") : "plan"} allowed={allowed} /></td></tr>
              );
            })}</tbody></table>
        </Card>
      </div>
    </>
  );
}
