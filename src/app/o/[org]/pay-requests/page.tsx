import Link from "next/link";
import { CheckCheck, Clock, HandCoins } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { todayIn } from "@/modules/hr/service";
import { instalments, mayApproveAdvance, PAY_REQUEST_STATUS, payRequests } from "@/modules/hr/pay-requests";
import { fmt } from "@/lib/money";
import { ActionButton } from "@/ui/ConfirmButton";
import { Card, EmptyState, PageHeader, SectionHead, StatusBadge, cx, formatDate } from "@/ui/core";
import { cancelPayRequestAction } from "./actions";
import { DecideAdvance, DecideOvertime, NewRequest } from "./PayForms";

export const metadata = { title: "Pay requests" };
const tone = (s: string) => (s === "approved" ? "approved" : s === "pending" ? "pending" : s === "rejected" ? "rejected" : "cancelled");
const monthName = (d: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d.slice(0, 7)}-01T00:00:00Z`));
const addMonths = (month: string, n: number) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

export default async function PayRequestsPage({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { org } = await params; const sp = await searchParams;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`, tz = ctx.org.timeZone, cur = ctx.org.baseCurrency, slug = ctx.org.slug;
  const hasOt = ctx.features.has("attendance"), hasAdv = ctx.features.has("payroll");
  const header = <PageHeader title="Pay requests" description="Claim overtime or ask for a salary advance. No paper forms." crumbs={[{ label: ctx.org.name, href: base }, { label: "Pay requests" }]} />;
  if (!hasOt && !hasAdv) return <>{header}<Card><EmptyState title="Not part of your plan" /></Card></>;
  const d = await payRequests(ctx);
  const toDecide = d.overtime.toDecide.length + d.advances.toDecide.length;
  const canAsk = !!d.me || d.team.length > 0;
  const tab = sp.tab === "approve" && d.canDecideAny ? "approve" : canAsk ? "mine" : "approve";
  const seeSalary = can(ctx, "hr.salary") || can(ctx, "payroll.approve") || can(ctx, "payroll.prepare");
  const firstMonths = Array.from({ length: 4 }, (_, i) => addMonths(d.nextPayMonth, i)).map((mm) => ({ value: mm, label: monthName(`${mm}-01`) }));
  const mine = [
    ...d.overtime.mine.map((x) => ({ kind: "overtime" as const, at: x.r.createdAt, x })),
    ...d.advances.mine.map((x) => ({ kind: "advance" as const, at: x.r.createdAt, x })),
  ].sort((a, b) => +b.at - +a.at);

  return (
    <div className="space-y-6">
      {header}
      {d.canDecideAny && canAsk && <nav className="flex gap-1 border-b border-line -mt-2" aria-label="Pay requests">
        {[["mine", "My requests"], ["approve", `To approve${toDecide ? ` (${toDecide})` : ""}`]].map(([k, l]) => <Link key={k} href={`${base}/pay-requests?tab=${k}`} aria-current={tab === k ? "page" : undefined}
          className={cx("px-3.5 py-2.5 text-[14px] border-b-2 -mb-px whitespace-nowrap", tab === k ? "border-accent text-ink font-medium" : "border-transparent text-ink-2 hover:text-ink")}>{l}</Link>)}
      </nav>}

      {tab === "mine" && <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr] items-start">
        <Card title="New request" className="rise">
          <NewRequest slug={slug} who={{ me: d.me, team: d.team }} today={todayIn(tz)} currency={cur} overtime={hasOt && !(d.me?.overtimeNone && d.team.length === 0)} advance={hasAdv} />
        </Card>
        <div className={mine.length ? "max-lg:order-first" : ""}>
          <SectionHead title="My requests" count={mine.length} />
          {mine.length === 0 ? <div className="card"><EmptyState icon={<HandCoins size={22} />} title="No requests yet">Overtime claims and salary advances you send appear here with their status.</EmptyState></div>
            : <ul className="space-y-2.5">{mine.map((it, i) => {
              const r = it.x.r, isOt = it.kind === "overtime";
              const title = isOt ? `Overtime: ${Number((it.x.r as { hours: string }).hours)} hours on ${formatDate((it.x.r as { workDate: string }).workDate, "UTC")}` : `Salary advance: ${cur} ${fmt((it.x.r as { amount: string }).amount)}`;
              const adv = !isOt ? (it.x.r as { amount: string; months: number; firstMonth: string | null }) : null;
              const plan = adv ? instalments(adv.amount, adv.months) : null;
              return (
                <li key={r.id} className="card p-4 rise" style={{ "--i": Math.min(i, 8) + 1 } as React.CSSProperties}>
                  <div className="flex items-start gap-3">
                    <span className={cx("size-10 rounded-xl grid place-items-center shrink-0", isOt ? "bg-warning-soft text-warning" : "bg-success-soft text-success")}>{isOt ? <Clock size={18} /> : <HandCoins size={18} />}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold text-[14px]">{title}</span><StatusBadge status={tone(r.status)} label={PAY_REQUEST_STATUS[r.status]} /></div>
                      <div className="text-[12.5px] text-ink-3 mt-0.5">{d.me?.id !== r.employeeId ? `For ${it.x.name} · ` : ""}Sent {formatDate(r.createdAt.toISOString().slice(0, 10), tz)}{r.reason ? ` · ${r.reason}` : ""}</div>
                      {isOt && r.status === "approved" && <div className="text-[12.5px] text-success mt-1">{Number((r as { approvedHours: string }).approvedHours)} hours approved, paid with that month&apos;s salary.</div>}
                      {adv && r.status === "approved" && adv.firstMonth && <div className="text-[12.5px] text-success mt-1">Repaid {cur} {fmt(plan!.each)} a month from {monthName(adv.firstMonth)}{adv.months > 1 ? ` for ${adv.months} months` : ""}.</div>}
                      {adv && r.status === "pending" && <div className="text-[12.5px] text-ink-3 mt-1">Repay over {adv.months} month{adv.months > 1 ? "s" : ""}: about {cur} {fmt(plan!.each)} a month.</div>}
                      {r.decisionNote && <p className={cx("mt-1.5 text-[13px]", r.status === "rejected" ? "text-danger" : "text-ink-2")}>{r.decisionNote}</p>}
                    </div>
                    {r.status === "pending" && r.requestedBy === ctx.user.id && <ActionButton label="Cancel" confirm="Cancel this request?" action={cancelPayRequestAction.bind(null, slug, it.kind, r.id)} />}
                  </div>
                </li>); })}</ul>}
        </div>
      </div>}

      {tab === "approve" && <div className="space-y-6">
        {hasOt && <div>
          <SectionHead title="Overtime claims" count={d.overtime.toDecide.length} />
          {d.overtime.toDecide.length === 0 ? <div className="card px-4 py-5 text-[13.5px] text-success flex items-center gap-2"><CheckCheck size={18} /> No overtime claims waiting.</div>
            : <ul className="grid gap-3 lg:grid-cols-2">{d.overtime.toDecide.map(({ r, name, employeeNo }) => (
              <li key={r.id} className="card p-4">
                <div className="flex items-baseline justify-between gap-2"><span className="font-semibold text-[14px]">{name}</span><span className="text-[12px] text-ink-3">{employeeNo}</span></div>
                <div className="text-[13.5px] mt-1"><b className="num">{Number(r.hours)} hours</b> on {formatDate(r.workDate, "UTC")}</div>
                <p className="text-[13px] text-ink-2 mt-0.5">“{r.reason}”</p>
                <Link href={`${base}/attendance?tab=month&month=${r.workDate.slice(0, 7)}`} className="text-[12px] link">See their attendance</Link>
                <div className="mt-3"><DecideOvertime slug={slug} id={r.id} hours={r.hours} /></div>
              </li>))}</ul>}
        </div>}
        {hasAdv && mayApproveAdvance(ctx) ? <div>
          <SectionHead title="Salary advances" count={d.advances.toDecide.length} />
          {d.advances.toDecide.length === 0 ? <div className="card px-4 py-5 text-[13.5px] text-success flex items-center gap-2"><CheckCheck size={18} /> No advance requests waiting.</div>
            : <ul className="grid gap-3 lg:grid-cols-2">{d.advances.toDecide.map(({ r, name, employeeNo, basic }) => { const plan = instalments(r.amount, r.months); return (
              <li key={r.id} className="card p-4">
                <div className="flex items-baseline justify-between gap-2"><span className="font-semibold text-[14px]">{name}</span><span className="text-[12px] text-ink-3">{employeeNo}</span></div>
                <div className="text-[13.5px] mt-1"><b className="num">{cur} {fmt(r.amount)}</b> over {r.months} month{r.months > 1 ? "s" : ""} ({cur} {fmt(plan.each)} a month)</div>
                {seeSalary && basic && <div className="text-[12px] text-ink-3">Basic salary {cur} {fmt(basic)}</div>}
                <p className="text-[13px] text-ink-2 mt-0.5">“{r.reason}”</p>
                <div className="mt-3"><DecideAdvance slug={slug} id={r.id} months={r.months} firstMonths={firstMonths} /></div>
              </li>); })}</ul>}
        </div> : null}
        {(d.overtime.decided.length + d.advances.decided.length) > 0 && <div>
          <SectionHead title="Recently decided by you" />
          <div className="card divide-y divide-line">{[...d.overtime.decided.map((x) => ({ id: x.r.id, name: x.name, what: `Overtime ${Number(x.r.approvedHours ?? x.r.hours)}h on ${formatDate(x.r.workDate, "UTC")}`, s: x.r.status })),
            ...d.advances.decided.map((x) => ({ id: x.r.id, name: x.name, what: `Advance ${cur} ${fmt(x.r.amount)}`, s: x.r.status }))].map((x) => (
            <div key={x.id} className="flex items-center gap-3 px-4 py-3 text-[13px]"><span className="flex-1"><b className="font-medium">{x.name}</b> <span className="text-ink-3">· {x.what}</span></span><StatusBadge status={tone(x.s)} label={PAY_REQUEST_STATUS[x.s]} /></div>))}</div>
        </div>}
      </div>}
    </div>
  );
}
