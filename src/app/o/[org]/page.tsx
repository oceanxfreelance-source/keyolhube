import Link from "next/link";
import { BadgeDollarSign, Boxes, Building, CalendarRange, CheckCircle2, CheckSquare, Circle, ClipboardList, ImageIcon, Network, Receipt, ShieldCheck, Users, Wallet, Workflow, KeyRound, Mail, type LucideIcon } from "lucide-react";
import { orgPage } from "@/lib/page";
import { EDITION_LABEL, FEATURES } from "@/modules/access/catalog";
import { can } from "@/modules/access/context";
import { upcomingModules } from "@/modules/access/nav";
import { overviewStats } from "@/modules/organisations/service";
import { dashboard } from "@/modules/reports/service";
import { fmt } from "@/lib/money";
import { BudgetBar, MonthColumns } from "@/ui/charts";
import { Badge, Card, EmptyState, formatDateTime, Money, Notice, StatCard } from "@/ui/core";

export const metadata = { title: "Overview" };
function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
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
  type Tile = { label: string; value: number; hint?: string; href: string; icon: LucideIcon; tone: "blue" | "teal" | "violet" | "amber" | "green" | "red" };
  const attention = ([
    d.myApprovals !== undefined && { label: "Waiting for my approval", value: d.myApprovals, hint: d.myApprovals ? "Open your approvals inbox" : "You're all caught up", href: `${base}/approvals`, icon: CheckSquare, tone: "blue" as const },
    d.procurement && { label: "Approved, to source", value: d.procurement.awaiting, hint: `${d.procurement.openRfqs} open RFQs`, href: `${base}/procurement`, icon: Workflow, tone: "teal" as const },
    d.orders && { label: "POs awaiting approval", value: d.orders.pendingApproval, hint: `${d.orders.toIssue} to issue · ${d.orders.awaitingDelivery} awaiting delivery`, href: `${base}/purchase-orders`, icon: ClipboardList, tone: "violet" as const },
    d.invoices && { label: "Invoices to approve", value: d.invoices.awaitingApproval, hint: d.invoices.discrepancies ? `${d.invoices.discrepancies} with discrepancies` : "Checked against PO and delivery", href: `${base}/invoices?status=received`, icon: Receipt, tone: (d.invoices.discrepancies ? "amber" : "green") as "amber" | "green" },
    d.payments && { label: "Invoices to pay", value: d.payments.due, hint: `${ctx.org.baseCurrency} ${fmt(d.payments.dueAmount)}${d.payments.overdue ? ` · ${d.payments.overdue} overdue` : ""}`, href: `${base}/payments`, icon: Wallet, tone: (d.payments.overdue ? "red" : "teal") as "red" | "teal" },
    d.sales && { label: "Owed to you", value: d.sales.overdueCount, hint: `${ctx.org.baseCurrency} ${fmt(d.sales.outstanding)} unpaid${Number(d.sales.overdue) ? ` · ${fmt(d.sales.overdue)} overdue` : ""}`, href: `${base}/sales?tab=invoices&status=open`, icon: BadgeDollarSign, tone: (Number(d.sales.overdue) ? "red" : "green") as "red" | "green" },
    d.stock && { label: "Stock to reorder", value: d.stock.low, hint: d.stock.low ? "At or below reorder level" : `All ${d.stock.items} items above reorder level`, href: `${base}/stock${d.stock.low ? "?filter=low" : ""}`, icon: Boxes, tone: (d.stock.low ? "amber" : "green") as "amber" | "green" },
  ] as (Tile | false | undefined)[]).filter((x): x is Tile => !!x);
  return (
    <>
      <section className="bg-ocean rounded-2xl text-white px-6 sm:px-8 py-7 mb-6 relative overflow-hidden animate-in">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-50" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[12.5px] text-white/60">{new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: ctx.org.timeZone }).format(new Date())}</p>
            <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.025em]">{greeting(ctx.org.timeZone)}, {ctx.user.name.split(" ")[0]}</h1>
            <p className="mt-1 text-white/70">{ctx.org.name} · {EDITION_LABEL[ctx.org.type]} · {ctx.org.baseCurrency}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[12px]"><ShieldCheck size={13} className="text-[#5ee0d6]" />{ctx.planName}</span>
            {ctx.features.has("purchase_requests") && <Link href={`${base}/requests/new`} className="btn bg-white text-[#0a2746] border-white hover:bg-white/90">New request</Link>}
          </div>
        </div>
      </section>
      {council && (
        <div className="mb-6"><Notice title="Council Edition: working alongside VIYA">OceanX records are <strong>internal management records</strong>. Official purchase orders and payment vouchers are still made in VIYA; OceanX stores their reference numbers for internal tracking.</Notice></div>
      )}
      {attention.length > 0 && (
        <div className={`grid grid-cols-2 gap-4 mb-6 ${attention.length === 5 ? "lg:grid-cols-5" : attention.length === 3 || attention.length === 6 ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
          {attention.map((t) => <StatCard key={t.label} label={t.label} value={t.value} hint={t.hint} href={t.href} icon={t.icon} tone={t.tone} />)}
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
          <StatCard label="Active members" value={s.members} href={`${base}/settings/members`} icon={Users} tone="blue" />
          <StatCard label="Pending invitations" value={s.pendingInvites} icon={Mail} tone="amber" />
          <StatCard label="Departments" value={s.departments} href={`${base}/departments`} icon={Network} tone="teal" />
          <StatCard label="Roles" value={s.roles} href={`${base}/settings/roles`} icon={KeyRound} tone="violet" />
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
