import Link from "next/link";
import { Building, CalendarRange, CheckCircle2, Circle, ImageIcon, Network, Users } from "lucide-react";
import { orgPage } from "@/lib/page";
import { EDITION_LABEL, FEATURES } from "@/modules/access/catalog";
import { can } from "@/modules/access/context";
import { upcomingModules } from "@/modules/access/nav";
import { overviewStats } from "@/modules/organisations/service";
import { dashboard } from "@/modules/reports/service";
import { fmt } from "@/lib/money";
import { BudgetBar, MonthColumns } from "@/ui/charts";
import { Badge, Card, EmptyState, formatDateTime, Money, Notice, PageHeader, StatCard } from "@/ui/core";

export const metadata = { title: "Overview" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const actionLabel = (a: string) => a.replace(/^platform\./, "OceanX: ").replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default async function Overview({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const [s, d] = await Promise.all([overviewStats(ctx), dashboard(ctx)]);
  const base = `/o/${ctx.org.slug}`;
  const council = ctx.org.type === "council";
  const steps = [
    { done: s.hasLogo && s.hasAddress, label: "Complete the organisation profile and logo", href: `${base}/settings`, icon: Building, perm: "settings.manage" },
    { done: s.departments > 0, label: "Create your departments", href: `${base}/departments`, icon: Network, perm: "departments.manage" },
    { done: s.members + s.pendingInvites > 1, label: "Invite your team and assign roles", href: `${base}/settings/members`, icon: Users, perm: "members.manage" },
    { done: s.settings.financialYearStartMonth !== 1 || s.departments > 0, label: `Confirm the financial year (currently starts ${s.settings.financialYearStartDay} ${MONTHS[s.settings.financialYearStartMonth - 1]})`, href: `${base}/settings`, icon: CalendarRange, perm: "settings.manage" },
  ].filter((x) => can(ctx, x.perm));
  const upcoming = upcomingModules(ctx);
  const attention = [
    d.myApprovals !== undefined && { label: "Waiting for my approval", value: d.myApprovals, href: `${base}/approvals` },
    d.procurement && { label: "Approved, to source", value: d.procurement.awaiting, hint: `${d.procurement.openRfqs} open RFQs`, href: `${base}/procurement` },
    d.orders && { label: "POs awaiting approval", value: d.orders.pendingApproval, hint: `${d.orders.toIssue} to issue · ${d.orders.awaitingDelivery} awaiting delivery`, href: `${base}/purchase-orders` },
    d.invoices && { label: "Invoices to approve", value: d.invoices.awaitingApproval, hint: d.invoices.discrepancies ? `${d.invoices.discrepancies} with discrepancies` : undefined, href: `${base}/invoices?status=received` },
    d.payments && { label: "Invoices to pay", value: d.payments.due, hint: `${ctx.org.baseCurrency} ${fmt(d.payments.dueAmount)}${d.payments.overdue ? ` · ${d.payments.overdue} overdue` : ""}`, href: `${base}/payments` },
  ].filter((x): x is { label: string; value: number; hint?: string; href: string } => !!x);
  return (
    <>
      <PageHeader title={`Welcome, ${ctx.user.name.split(" ")[0]}`} description={`${ctx.org.name} · ${EDITION_LABEL[ctx.org.type]} · ${ctx.org.baseCurrency}`}
        actions={<Badge tone="navy">{ctx.planName}</Badge>} />
      {council && (
        <div className="mb-6"><Notice title="Council Edition: working alongside VIYA">OceanX records are <strong>internal management records</strong>. Official purchase orders and payment vouchers are still made in VIYA; OceanX stores their reference numbers for internal tracking.</Notice></div>
      )}
      {attention.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {attention.map((t) => <StatCard key={t.label} label={t.label} value={t.value} hint={t.hint} href={t.href} />)}
        </div>
      )}
      {d.budget && (
        <div className="grid lg:grid-cols-3 gap-6 mb-6">
          <Card title={`Budget · ${d.budget.label}`} description="All budget lines in the open financial year." actions={<Link className="link text-[13px]" href={`${base}/budgets`}>Budgets</Link>}>
            <div className="text-[13px] text-ink-3">Allocation</div>
            <div className="text-[22px] font-semibold mb-3"><Money v={d.budget.allocation} c={ctx.org.baseCurrency} /></div>
            <BudgetBar allocation={d.budget.allocation} committed={d.budget.committed} spent={d.budget.spent} currency={ctx.org.baseCurrency} />
            <div className="text-[12.5px] text-ink-2 mt-3">Paid so far <Money v={d.budget.paid} /></div>
          </Card>
          <Card title="Spending by month" description="Approved spend recorded against budgets." className="lg:col-span-2">
            <MonthColumns label="Spending by month" currency={ctx.org.baseCurrency} data={(d.monthly ?? []).map((x) => ({ month: x.month, value: x.spent }))} />
          </Card>
        </div>
      )}
      {d.council && d.council.some((c) => c.n > 0) && (
        <Card title="VIYA pipeline" description="Council purchases by their current VIYA stage." className="mb-6" actions={<Link className="link text-[13px]" href={`${base}/procurement`}>Procurement</Link>}>
          <ol className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">{d.council.map((c, k) => <li key={c.stage} className="rounded border border-line p-3"><div className="text-[11.5px] text-ink-3">{k + 1}. {c.stage}</div><div className="text-[20px] font-semibold num">{c.n}</div></li>)}</ol>
        </Card>
      )}
      {d.myRequests && (
        <Card title="My purchase requests" className="mb-6" actions={<Link className="link text-[13px]" href={`${base}/requests/new`}>New request</Link>}>
          {Object.keys(d.myRequests).length === 0 ? <p className="text-[13px] text-ink-3">You have not raised any requests yet.</p> : (
            <div className="flex flex-wrap gap-2">{Object.entries(d.myRequests).map(([st, n]) => <Link key={st} href={`${base}/requests?status=${st}`} className="rounded border border-line px-3 py-2 text-[13px] hover:border-line-strong"><span className="font-semibold num mr-1.5">{n}</span>{st.replace(/_/g, " ")}</Link>)}</div>
          )}
        </Card>
      )}
      {can(ctx, "members.view") && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <StatCard label="Active members" value={s.members} href={`${base}/settings/members`} />
          <StatCard label="Pending invitations" value={s.pendingInvites} />
          <StatCard label="Departments" value={s.departments} href={`${base}/departments`} />
          <StatCard label="Roles" value={s.roles} href={`${base}/settings/roles`} />
        </div>
      )}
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
