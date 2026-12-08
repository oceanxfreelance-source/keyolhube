import Link from "next/link";
import { Building, CalendarRange, CheckCircle2, Circle, ImageIcon, Network, Users } from "lucide-react";
import { orgPage } from "@/lib/page";
import { EDITION_LABEL, FEATURES } from "@/modules/access/catalog";
import { can } from "@/modules/access/context";
import { upcomingModules } from "@/modules/access/nav";
import { overviewStats } from "@/modules/organisations/service";
import { Badge, Card, EmptyState, formatDateTime, Notice, PageHeader, StatCard } from "@/ui/core";

export const metadata = { title: "Overview" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const actionLabel = (a: string) => a.replace(/^platform\./, "OceanX: ").replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default async function Overview({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const s = await overviewStats(ctx);
  const base = `/o/${ctx.org.slug}`;
  const council = ctx.org.type === "council";
  const steps = [
    { done: s.hasLogo && s.hasAddress, label: "Complete the organisation profile and logo", href: `${base}/settings`, icon: Building, perm: "settings.manage" },
    { done: s.departments > 0, label: "Create your departments", href: `${base}/departments`, icon: Network, perm: "departments.manage" },
    { done: s.members + s.pendingInvites > 1, label: "Invite your team and assign roles", href: `${base}/settings/members`, icon: Users, perm: "members.manage" },
    { done: s.settings.financialYearStartMonth !== 1 || s.departments > 0, label: `Confirm the financial year (currently starts ${s.settings.financialYearStartDay} ${MONTHS[s.settings.financialYearStartMonth - 1]})`, href: `${base}/settings`, icon: CalendarRange, perm: "settings.manage" },
  ].filter((x) => can(ctx, x.perm));
  const upcoming = upcomingModules(ctx);
  return (
    <>
      <PageHeader title={`Welcome, ${ctx.user.name.split(" ")[0]}`} description={`${ctx.org.name} · ${EDITION_LABEL[ctx.org.type]} · ${ctx.org.baseCurrency}`}
        actions={<Badge tone="navy">{ctx.planName}</Badge>} />
      {council && (
        <div className="mb-6"><Notice title="Council Edition: working alongside VIYA">OceanX records are <strong>internal management records</strong>. Official purchase orders and payment vouchers are still made in VIYA; OceanX stores their reference numbers for internal tracking.</Notice></div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Active members" value={s.members} href={can(ctx, "members.view") ? `${base}/settings/members` : undefined} />
        <StatCard label="Pending invitations" value={s.pendingInvites} />
        <StatCard label="Departments" value={s.departments} href={`${base}/departments`} />
        <StatCard label="Roles" value={s.roles} href={can(ctx, "members.view") ? `${base}/settings/roles` : undefined} />
      </div>
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {steps.length > 0 && (
            <Card title="Set up your organisation" description="The foundation for budgets, purchase requests and approvals.">
              <ul className="divide-y divide-line -my-2">
                {steps.map((st) => (
                  <li key={st.label}>
                    <Link href={st.href} className="flex items-center gap-3 py-3 group">
                      {st.done ? <CheckCircle2 size={18} className="text-success shrink-0" /> : <Circle size={18} className="text-ink-3 shrink-0" />}
                      <st.icon size={16} className="text-ink-3 shrink-0" />
                      <span className={st.done ? "text-ink-3 line-through" : "group-hover:text-accent"}>{st.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Recent activity" description="From the audit log" pad={false}
            actions={can(ctx, "audit.view") ? <Link className="link text-[13px]" href={`${base}/audit`}>View all</Link> : undefined}>
            {s.recent.length === 0 ? <EmptyState title="No activity yet" /> : (
              <ul className="divide-y divide-line">
                {s.recent.map((r, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13px]">
                    <span><span className="font-medium">{r.actor ?? "System"}</span> <span className="text-ink-2">{actionLabel(r.action).toLowerCase()}</span></span>
                    <span className="text-ink-3 text-[12px] whitespace-nowrap">{formatDateTime(r.at, ctx.org.timeZone)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Your plan includes" description={upcoming.length ? "These modules are being built and will appear in the menu when ready." : undefined}>
            {upcoming.length === 0 ? <p className="text-ink-2">All modules in your plan are available.</p> : (
              <ul className="space-y-2">
                {upcoming.map((m) => (
                  <li key={m.key} className="flex items-center justify-between text-[13px]"><span>{m.label}</span><Badge tone="neutral">Coming soon</Badge></li>
                ))}
              </ul>
            )}
            <div className="mt-4 pt-4 border-t border-line flex flex-wrap gap-1.5">
              {[...ctx.features].slice(0, 30).map((f) => <Badge key={f} tone="blue">{FEATURES[f]}</Badge>)}
            </div>
          </Card>
          {!s.hasLogo && can(ctx, "settings.manage") && (
            <Card><div className="flex items-center gap-3"><ImageIcon size={18} className="text-ink-3" /><span className="text-[13px]">Add your organisation logo in <Link className="link" href={`${base}/settings`}>Settings</Link>.</span></div></Card>
          )}
        </div>
      </div>
    </>
  );
}
