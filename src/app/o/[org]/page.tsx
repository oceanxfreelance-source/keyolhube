import Link from "next/link";
import { ArrowRight, Award, Building, CakeSlice, CalendarDays, Clock, FileText, History, Wallet, CalendarRange, CheckCircle2, CheckSquare, Circle, FileWarning, ImageIcon, Network, Plane, UserPlus, Users, type LucideIcon } from "lucide-react";
import { orgPage } from "@/lib/page";
import { EDITION_LABEL, FEATURES } from "@/modules/access/catalog";
import { can } from "@/modules/access/context";
import { upcomingModules } from "@/modules/access/nav";
import { overviewStats } from "@/modules/organisations/service";
import { ALERT_LABEL, hrOverview, leaveFormOptions, listHolidays } from "@/modules/hr/service";
import { BarList, TrendColumns } from "@/ui/charts";
import { hrDashboard } from "@/modules/hr/dashboard";
import { PAYROLL_STATUS_LABEL } from "@/modules/payroll/service";
import { Avatar, Badge, Card, EmptyState, formatDate, formatDateTime, StatCard, StatusBadge } from "@/ui/core";
import { hrWorkQueue } from "@/modules/hr/workqueue";
import { WorkQueue } from "@/ui/WorkQueue";

export const metadata = { title: "Overview" };
function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
const actionLabel = (a: string) => a.replace(/^platform\./, "OceanX: ").replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default async function Overview({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const hr = ctx.features.has("hr");
  const [s, ov, mine, holidays, dash] = await Promise.all([overviewStats(ctx), hr ? hrOverview(ctx) : null, hr ? leaveFormOptions(ctx) : null, hr && can(ctx, "leave.manage") ? listHolidays(ctx, new Date().getFullYear()) : null, hr ? hrDashboard(ctx) : null]);
  const queues = hr ? await hrWorkQueue(ctx) : [];
  const base = `/o/${ctx.org.slug}`;
  const steps = [
    { done: s.hasLogo && s.hasAddress, label: "Complete the organisation profile and logo", href: `${base}/settings`, icon: Building, perm: "settings.manage" },
    { done: s.departments > 0, label: "Create your departments", href: `${base}/departments`, icon: Network, perm: "departments.manage" },
    { done: (ov?.total ?? 0) > 0, label: "Add your employees", href: `${base}/employees/new`, icon: UserPlus, perm: "hr.manage" },
    { done: (holidays?.length ?? 0) > 0, label: "Add this year's public holidays", href: `${base}/settings/leave`, icon: CalendarRange, perm: "leave.manage" },
    { done: s.members + s.pendingInvites > 1, label: "Invite your team so they can use self-service", href: `${base}/settings/members`, icon: Users, perm: "members.manage" },
  ].filter((x) => can(ctx, x.perm));
  const upcoming = upcomingModules(ctx);
  const annual = mine?.balances.find((b) => b.code === "ANNUAL");
  type Tile = { label: string; value: number | string; hint?: string; href: string; icon: LucideIcon; tone: "blue" | "teal" | "violet" | "amber" | "green" | "red" };
  const tiles = ([
    mine?.me && annual && { label: "My annual leave left", value: annual.remaining ?? 0, hint: annual.eligible ? `${annual.taken} taken${annual.pending ? ` · ${annual.pending} pending` : ""}` : annual.reason ?? "", href: `${base}/leave`, icon: Plane, tone: "teal" as const },
    ov && mine?.team && { label: "Leave to approve", value: ov.toDecide, hint: ov.toDecide ? "Approve or reject" : "You're all caught up", href: `${base}/leave?tab=approvals`, icon: CheckSquare, tone: (ov.toDecide ? "amber" : "green") as Tile["tone"] },
    ov && ov.scopeAll && { label: "Employees", value: ov.total, hint: `${ov.locals} Maldivian · ${ov.expats} expatriate`, href: `${base}/employees`, icon: Users, tone: "blue" as const },
    ov && { label: "On leave today", value: ov.onLeave.length, hint: ov.onLeave.slice(0, 2).map((x) => x.name).join(", ") || "Everyone is in", href: `${base}/leave?tab=calendar`, icon: CalendarDays, tone: "violet" as const },
    ov && ov.scopeAll && { label: "Expiring soon", value: ov.alerts.length, hint: ov.alerts[0] ? `${ov.alerts[0].name}: ${ALERT_LABEL[ov.alerts[0].kind].toLowerCase()}` : "Nothing in the next 60 days", href: `${base}/reports/expiring-documents`, icon: FileWarning, tone: (ov.alerts.some((a) => a.days < 0) ? "red" : ov.alerts.length ? "amber" : "green") as Tile["tone"] },
  ] as (Tile | false | undefined | null)[]).filter((x): x is Tile => !!x);
  return (
    <>
      <section className="bg-ocean rounded-2xl text-white px-6 sm:px-8 py-7 mb-6 relative overflow-hidden animate-in">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-50" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[12.5px] text-white/60">{new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: ctx.org.timeZone }).format(new Date())}</p>
            <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.025em]">{greeting(ctx.org.timeZone)}, {ctx.user.name.split(" ")[0]}</h1>
            <p className="mt-1 text-white/70">{ctx.org.name} · {EDITION_LABEL[ctx.org.type]}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {can(ctx, "hr.manage") && !ctx.support && <Link href={`${base}/employees/new`} className="btn bg-white/10 text-white border-white/20 hover:bg-white/20"><UserPlus size={15} /> Add employee</Link>}
            {ctx.features.has("payroll") && can(ctx, "payroll.prepare") && !ctx.support && <Link href={`${base}/payroll`} className="btn bg-white/10 text-white border-white/20 hover:bg-white/20"><Wallet size={15} /> Payroll</Link>}
            {mine?.me && ctx.features.has("attendance") && <Link href={`${base}/attendance`} className="btn bg-white/10 text-white border-white/20 hover:bg-white/20"><Clock size={15} /> Check in</Link>}
            {mine?.me && <Link href={`${base}/leave`} className="btn bg-white text-[#0a2746] border-white hover:bg-white/90"><Plane size={15} /> Request leave</Link>}
          </div>
        </div>
      </section>
      {(queues.length > 0 || (ov?.scopeAll && can(ctx, "hr.manage"))) && <WorkQueue queues={queues} documents={ov?.scopeAll && can(ctx, "hr.manage") ? { count: ov.alerts.length, overdue: ov.alerts.filter((a) => a.days < 0).length, href: `${base}/reports/expiring-documents`,
        items: ov.alerts.slice(0, 3).map((a) => ({ id: `${a.employeeId}-${a.kind}`, name: a.name, what: `${ALERT_LABEL[a.kind]}: ${formatDate(a.date, ctx.org.timeZone)}${a.days < 0 ? " (overdue)" : ""}`, at: a.date, href: `${base}/employees/${a.employeeId}` })) } : undefined} />}
      {tiles.length > 0 && (
        <div className={`grid grid-cols-2 gap-4 mb-6 ${tiles.length === 5 ? "lg:grid-cols-5" : tiles.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
          {tiles.map((t) => <StatCard key={t.label} label={t.label} value={t.value} hint={t.hint} href={t.href} icon={t.icon} tone={t.tone} />)}
        </div>
      )}
      {dash && (dash.attendance || dash.payroll || dash.events.length > 0) && (
        <div className="grid lg:grid-cols-3 gap-6 mb-6">
          {dash.attendance && (() => { const t = dash.attendance, seg = [["Present", t.present, "bg-success"], ["Late", t.late, "bg-warning"], ["Absent", t.absent, "bg-danger"], ["Not in yet", t.notIn, "bg-line"]] as const; return (
            <Card title="Today" description={t.rostered != null ? `${t.rostered} people rostered on a shift` : "Attendance so far today"} actions={<Link className="link text-[13px]" href={`${base}/attendance?tab=month`}>Attendance</Link>}>
              <div className="flex items-baseline gap-2"><span className="text-[30px] font-semibold num tracking-tight">{t.present + t.late}</span><span className="text-ink-3 text-[13px]">of {t.total} checked in</span></div>
              <div className="mt-3 flex h-2.5 rounded-full overflow-hidden bg-surface-2" role="img" aria-label="Attendance today">{seg.map(([l, v, c]) => v > 0 && <span key={l} className={c} style={{ width: `${(v / Math.max(t.total, 1)) * 100}%` }} />)}</div>
              <ul className="mt-4 grid grid-cols-2 gap-y-2 text-[13px]">{seg.map(([l, v, c]) => <li key={l} className="flex items-center gap-2"><span className={`size-2.5 rounded-full ${c}`} /><span className="text-ink-2">{l}</span><span className="ml-auto mr-4 num font-semibold">{v}</span></li>)}</ul>
            </Card>); })()}
          {dash.payroll ? (
            <Card title="Payroll" description={new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${dash.payroll.month}-01T00:00:00Z`))} actions={<StatusBadge status={dash.payroll.status} label={PAYROLL_STATUS_LABEL[dash.payroll.status as keyof typeof PAYROLL_STATUS_LABEL]} />}>
              <div className="text-[12.5px] text-ink-3">Net pay</div>
              <div className="text-[30px] font-semibold num tracking-tight"><span className="text-[15px] text-ink-3 font-medium mr-1">{ctx.org.baseCurrency}</span>{Number(dash.payroll.net).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              <div className="text-[13px] text-ink-2 mt-1">{dash.payroll.employees} payslips</div>
              <Link href={`${base}/payroll/${dash.payroll.id}`} className="btn btn-sm mt-4">{dash.payroll.status === "draft" ? "Review and approve" : "Open payroll"} <ArrowRight size={14} /></Link>
            </Card>
          ) : ctx.features.has("payroll") && can(ctx, "payroll.prepare") ? <Card title="Payroll"><EmptyState icon={<Wallet size={20} />} title="No payroll yet"><Link className="link" href={`${base}/payroll`}>Prepare the first month</Link></EmptyState></Card> : null}
          <Card title="Celebrations" description="Birthdays and work anniversaries in the next 30 days" pad={false}>
            {dash.events.length === 0 ? <EmptyState title="None in the next 30 days" /> : (
              <ul className="divide-y divide-line">{dash.events.map((e) => (
                <li key={e.id + e.kind}><Link href={`${base}/employees/${e.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-surface-2">
                  <Avatar name={e.name} size={32} src={e.photo ? `/api/orgs/${ctx.org.slug}/files/${e.photo}` : null} />
                  <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-medium truncate">{e.name}</span>
                    <span className="flex items-center gap-1 text-[12px] text-ink-3">{e.kind === "birthday" ? <><CakeSlice size={12} /> Birthday</> : <><Award size={12} /> {e.years} year{e.years > 1 ? "s" : ""} with us</>}</span></span>
                  <span className="text-[12px] text-ink-2 whitespace-nowrap">{e.days === 0 ? "Today" : e.days === 1 ? "Tomorrow" : formatDate(e.date, "UTC")}</span>
                </Link></li>))}</ul>)}
          </Card>
        </div>
      )}
      {dash && (dash.trend.length > 0 || dash.week.length > 0) && (() => {
        const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], cur = ctx.org.baseCurrency;
        const short = (v: number) => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}K` : String(Math.round(v));
        const money = (v: string) => Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const last = dash.trend.at(-1), prev = dash.trend.at(-2);
        const change = last && prev && Number(prev.gross) > 0 ? ((Number(last.gross) - Number(prev.gross)) / Number(prev.gross)) * 100 : null;
        const total = dash.attendance?.total ?? 0;
        const rate = dash.week.length && total ? Math.round((dash.week.reduce((t, d) => t + d.present + d.late, 0) / Math.max(1, dash.week.filter((d) => d.present + d.late + d.absent > 0).length * total)) * 100) : null;
        return (
          <div className="grid lg:grid-cols-2 gap-6 mb-6">
            {dash.trend.length > 0 && <Card title="Payroll cost" description="Gross pay (light) and net pay by month"
              actions={change != null ? <Badge tone={change > 0 ? "amber" : "green"}>{change > 0 ? "▲" : "▼"} {Math.abs(change).toFixed(1)}% vs last month</Badge> : undefined}>
              <TrendColumns label="Payroll cost by month" format={(v) => `${cur} ${short(v)}`} empty="No payroll yet"
                data={dash.trend.map((t) => ({ key: t.month, label: `${MON[Number(t.month.slice(5)) - 1]} ${t.month.slice(2, 4)}`, value: Number(t.net), back: Number(t.gross), title: `${MON[Number(t.month.slice(5)) - 1]} ${t.month.slice(0, 4)}: gross ${cur} ${money(t.gross)}, net ${cur} ${money(t.net)}` }))} />
            </Card>}
            {dash.week.length > 0 && <Card title="Attendance, last 7 days" description="People in (present or late) against headcount"
              actions={rate != null ? <Badge tone={rate >= 90 ? "green" : rate >= 75 ? "amber" : "red"}>{rate}% attendance</Badge> : undefined}>
              <TrendColumns label="Attendance in the last 7 days" format={(v) => `${v}`} empty="No attendance recorded in the last 7 days"
                data={dash.week.map((d) => { const dt = new Date(`${d.date}T00:00:00Z`); return { key: d.date, label: new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(dt), value: d.present + d.late, back: total, title: `${formatDate(d.date, "UTC")}: ${d.present} present, ${d.late} late, ${d.absent} absent of ${total}` }; })} />
            </Card>}
          </div>
        );
      })()}
      {ov && ov.scopeAll && ov.total > 0 && (
        <div className="grid lg:grid-cols-3 gap-6 mb-6 items-start">
          <Card title="Headcount by department" actions={<Link className="link text-[13px]" href={`${base}/reports/headcount`}>Report</Link>}>
            <BarList rows={ov.headcount.map((h) => ({ label: h.label, value: String(h.value) }))} currency="" count />
          </Card>
          <Card title="Needs attention" description="Documents and dates in the next 60 days" className="lg:col-span-2" pad={false} actions={<Link className="link text-[13px]" href={`${base}/reports/expiring-documents`}>All</Link>}>
            {ov.alerts.length === 0 ? <EmptyState title="Nothing expiring soon" /> : (
              <ul className="divide-y divide-line">{ov.alerts.slice(0, 6).map((a, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13px]"><span><Link className="link font-medium" href={`${base}/employees/${a.employeeId}`}>{a.name}</Link> <span className="text-ink-2">· {ALERT_LABEL[a.kind].toLowerCase()} {formatDate(a.date, ctx.org.timeZone)}</span></span>
                  <Badge tone={a.days < 0 ? "red" : a.days <= 14 ? "amber" : "blue"}>{a.days < 0 ? `${-a.days} days ago` : a.days === 0 ? "Today" : `In ${a.days} days`}</Badge></li>))}</ul>
            )}
          </Card>
        </div>
      )}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {steps.length > 0 && (
            <Card title="Set up your organisation" description="A few steps to get your HR running.">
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
          <Card title={can(ctx, "audit.view") ? "Recent activity" : "My recent activity"} description={can(ctx, "audit.view") ? "From the audit log" : "Things you did in OceanX HR"} pad={false}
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
          {mine?.me && (
            <Card title="Quick links" pad={false}>
              <ul className="divide-y divide-line">
                {([
                  ctx.features.has("attendance") && [`${base}/attendance`, Clock, "Check in or out", "Scan the office QR or use the office Wi-Fi"],
                  [`${base}/leave`, Plane, "Request leave", "See your balances and apply"],
                  ctx.features.has("payroll") && [`${base}/payroll`, Wallet, "My payslips", "Download any month as PDF"],
                  [`${base}/employees/${mine.me.id}`, FileText, "My profile and letters", "Employment letter for a job or a bank"],
                  ctx.features.has("attendance") && [`${base}/attendance?tab=corrections`, History, "Fix a missed check-in", "Ask HR to correct your times"],
                ] as ([string, LucideIcon, string, string] | false)[]).filter((x): x is [string, LucideIcon, string, string] => !!x).map(([href, Icon, title, hint]) => (
                  <li key={href}><Link href={href} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2">
                    <span className="size-9 rounded-lg bg-accent-soft text-accent grid place-items-center shrink-0"><Icon size={17} /></span>
                    <span className="min-w-0"><span className="block text-[13.5px] font-medium">{title}</span><span className="block text-[12px] text-ink-3">{hint}</span></span>
                  </Link></li>
                ))}
              </ul>
            </Card>
          )}
          {can(ctx, "settings.manage") && upcoming.length > 0 && <Card title="Your plan includes" description={upcoming.length ? "These modules are being built and will appear in the menu when ready." : undefined}>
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
          </Card>}
          {!s.hasLogo && can(ctx, "settings.manage") && (
            <Card><div className="flex items-center gap-3"><ImageIcon size={18} className="text-ink-3" /><span className="text-[13px]">Add your organisation logo in <Link className="link" href={`${base}/settings`}>Settings</Link>.</span></div></Card>
          )}
        </div>
      </div>
    </>
  );
}
