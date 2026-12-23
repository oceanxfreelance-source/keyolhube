import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import {
  ArrowRight, BadgeCheck, BarChart3, Building2, CalendarCheck, CalendarDays, CheckCircle2, Clock, FileWarning, FolderLock, Landmark, Lock, Network, PiggyBank, Plane, Receipt, ScrollText, ShieldCheck, User, UserCog, Users, Wallet,
} from "lucide-react";
import { getSessionUser } from "@/modules/access/context";
import { BrandLockup } from "@/ui/Brand";

const FLOW = [
  { icon: Users, title: "Hire and onboard", text: "Add employees with their ID, passport, work permit, contract and pay details." },
  { icon: Plane, title: "Leave", text: "Staff request leave from their phone; balances follow the Employment Act." },
  { icon: Clock, title: "Attendance", text: "Daily attendance and overtime, checked by the manager." },
  { icon: Wallet, title: "Payroll", text: "Monthly payroll with allowances, overtime, unpaid leave and pension." },
  { icon: BadgeCheck, title: "Approve and pay", text: "A second person approves; bank transfer and pension files are ready." },
  { icon: Receipt, title: "Payslips", text: "Every employee sees their own payslips and leave in self-service." },
];

const MODULES = [
  { icon: Users, title: "Employee records", text: "Personal details, national ID, passport, work permit, visa, contract, job, reporting line and encrypted bank details." },
  { icon: FileWarning, title: "Expiry alerts", text: "Work permits, passports, visas, contracts and probation periods flagged before they lapse, so no one works on an expired permit." },
  { icon: Plane, title: "Leave management", text: "Annual, sick, family, maternity and paternity leave set up from the Maldives Employment Act, with balances, carry-over and certificates." },
  { icon: CalendarCheck, title: "Approvals", text: "Leave goes to the employee's own manager. Nobody can approve their own leave or payroll, and the database enforces it." },
  { icon: CalendarDays, title: "Team calendar", text: "See who is away on any day, with the Friday–Saturday weekend and your public holidays marked." },
  { icon: Clock, title: "Attendance & overtime", text: "Daily attendance, late arrivals, absences and overtime hours feeding straight into payroll." },
  { icon: Wallet, title: "Payroll", text: "Monthly runs with basic pay, allowances, overtime, unpaid leave and deductions, calculated exactly, never with rounding errors." },
  { icon: PiggyBank, title: "Pension (MRPS)", text: "Employee and employer contributions of 7% on pensionable pay, compulsory for Maldivians and optional for expatriates." },
  { icon: Receipt, title: "Payslips", text: "Clear PDF payslips for every employee, available in self-service once payroll is approved." },
  { icon: UserCog, title: "Self-service", text: "Employees sign in to see their record, request leave, check balances and download payslips." },
  { icon: BarChart3, title: "HR reports", text: "Headcount, Maldivian and expatriate mix, turnover, leave, expiring documents and salary cost, exported to Excel, CSV or PDF." },
  { icon: Network, title: "Departments & roles", text: "Your structure, ready-made HR roles and your own custom roles with fine-grained permissions." },
  { icon: FolderLock, title: "Documents", text: "Contracts, ID copies and certificates on each employee, plus a policy library for the whole company." },
  { icon: ScrollText, title: "Audit trail", text: "Every change to a salary, bank account, leave decision or payroll is recorded permanently." },
];

const STATS = [
  { value: "Maldives-first", label: "Employment Act and MRPS built in" },
  { value: "Sun–Thu", label: "working week, Fri–Sat weekend" },
  { value: "7% + 7%", label: "pension calculated for you" },
  { value: "Database-enforced", label: "controls and isolation" },
];

const CONTROLS = [
  { icon: Lock, title: "Your data stays yours", text: "Every organisation is isolated inside the database itself, not just in the screens." },
  { icon: ShieldCheck, title: "Salaries are private", text: "Pay and bank details are visible only to people with salary access, and to the employee. Bank details are encrypted." },
  { icon: Users, title: "Separation of duties", text: "Nobody approves their own leave. Payroll is approved by someone other than the person who prepared it." },
  { icon: ScrollText, title: "Tamper-evident audit log", text: "Every important action is recorded permanently and cannot be edited or deleted." },
];

export default async function Home() {
  if (await getSessionUser()) redirect("/start");
  return (
    <div className="min-h-dvh bg-surface">
      {/* hero */}
      <div className="bg-ocean text-white relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-50" />
        <header className="relative max-w-6xl mx-auto px-6 h-18 py-4 flex items-center justify-between">
          <BrandLockup light />
          <nav className="flex items-center gap-2">
            <Link className="btn btn-ghost text-white/85 hover:bg-white/10 hover:text-white" href="/sign-in">Sign in</Link>
            <Link className="btn bg-white text-[#0a2746] border-white hover:bg-white/90" href="/sign-up">Get started</Link>
          </nav>
        </header>
        <section className="relative max-w-6xl mx-auto px-6 pt-14 sm:pt-20 pb-8 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[.06] px-3.5 py-1.5 text-[12.5px] text-white/80">
            <span className="size-1.5 rounded-full bg-[#5ee0d6]" />HR and payroll platform for the Maldives
          </span>
          <h1 className="mt-6 text-[40px] sm:text-[60px] leading-[1.03] font-semibold tracking-[-0.035em]">Your People.<br /><span className="text-gradient">In Good Hands.</span></h1>
          <p className="mt-6 text-[16.5px] sm:text-[18px] text-white/70 max-w-2xl mx-auto leading-relaxed">Employee records, leave, attendance, payroll, pension and payslips in one secure system, built around the Maldives Employment Act, the Friday–Saturday weekend and the Maldives Retirement Pension Scheme.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link className="btn btn-primary h-12 px-6 text-[15px]" href="/sign-up">Create your organisation <ArrowRight size={17} /></Link>
            <Link className="btn h-12 px-6 text-[15px] bg-white/10 text-white border-white/20 hover:bg-white/15" href="/sign-in">Sign in</Link>
          </div>
        </section>
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 mt-10">
          <div className="rounded-t-2xl border border-white/15 border-b-0 bg-white/[.06] p-2 pb-0 shadow-[0_-20px_80px_-20px_rgb(17_181_168/.35)]">
            <div className="flex items-center gap-1.5 px-2 pb-2"><span className="size-2.5 rounded-full bg-white/25" /><span className="size-2.5 rounded-full bg-white/25" /><span className="size-2.5 rounded-full bg-white/25" /></div>
            <Image src="/product-dashboard.png" alt="The OceanX HR overview showing leave balances, people on leave today, headcount by department and documents expiring soon" width={2880} height={1640} priority className="rounded-t-lg w-full h-auto" />
          </div>
        </div>
      </div>

      {/* stats */}
      <section className="border-b border-line bg-surface">
        <div className="max-w-6xl mx-auto px-6 py-10 grid grid-cols-2 lg:grid-cols-4 gap-6 text-center">
          {STATS.map((x) => (
            <div key={x.label}><div className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.02em] text-gradient-dark">{x.value}</div><div className="mt-1 text-[13px] text-ink-3">{x.label}</div></div>
          ))}
        </div>
      </section>

      {/* flow */}
      <section className="max-w-6xl mx-auto px-6 py-20">
        <div className="text-center max-w-2xl mx-auto">
          <p className="text-[12.5px] font-semibold uppercase tracking-[.14em] text-teal">How it works</p>
          <h2 className="mt-3 text-[32px] font-semibold tracking-[-0.025em]">From joining day to payday, every step connected</h2>
          <p className="mt-3 text-ink-2 text-[15.5px]">Leave and attendance flow straight into payroll, so nothing is typed twice and nobody is paid without approval.</p>
        </div>
        <ol className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FLOW.map((f, i) => (
            <li key={f.title} className="card card-hover p-6 relative">
              <span className="absolute top-5 right-5 text-[12px] font-semibold text-ink-3 num">0{i + 1}</span>
              <span className="size-11 rounded-xl bg-gradient-to-br from-accent to-teal text-white grid place-items-center shadow-md"><f.icon size={20} /></span>
              <h3 className="mt-4 font-semibold text-[16px]">{f.title}</h3>
              <p className="mt-1.5 text-[14px] text-ink-2 leading-relaxed">{f.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* modules */}
      <section className="bg-bg border-y border-line">
        <div className="max-w-6xl mx-auto px-6 py-20">
          <div className="text-center max-w-2xl mx-auto">
            <p className="text-[12.5px] font-semibold uppercase tracking-[.14em] text-teal">The complete suite</p>
            <h2 className="mt-3 text-[32px] font-semibold tracking-[-0.025em]">Everything HR needs, in one place</h2>
            <p className="mt-3 text-ink-2 text-[15.5px]">Every module shares the same employee record, approvals and audit trail.</p>
          </div>
          <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {MODULES.map((m) => (
              <div key={m.title} className="card card-hover p-5">
                <span className="size-10 rounded-lg bg-accent-soft text-accent grid place-items-center"><m.icon size={19} /></span>
                <h3 className="mt-3.5 font-semibold text-[15px]">{m.title}</h3>
                <p className="mt-1 text-[13.5px] text-ink-2 leading-relaxed">{m.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* editions */}
      <section>
        <div className="max-w-6xl mx-auto px-6 py-20">
          <div className="text-center max-w-2xl mx-auto">
            <p className="text-[12.5px] font-semibold uppercase tracking-[.14em] text-teal">For every employer</p>
            <h2 className="mt-3 text-[32px] font-semibold tracking-[-0.025em]">Built for how you actually work</h2>
          </div>
          <div className="mt-12 grid lg:grid-cols-3 gap-6">
            <div className="card p-8">
              <span className="size-12 rounded-xl bg-accent-soft text-accent grid place-items-center"><Building2 size={22} /></span>
              <h3 className="mt-5 text-[20px] font-semibold tracking-tight">Companies and resorts</h3>
              <p className="mt-2 text-ink-2">For teams of 10 to 1,000, with Maldivian and expatriate staff across departments and islands.</p>
              <ul className="mt-5 space-y-2.5 text-[14px]">{["Work permit and visa tracking for expatriates", "Department managers approve their own teams", "Payroll with a second-person approval", "Headcount, turnover and cost reports"].map((t) => <li key={t} className="flex gap-2.5"><CheckCircle2 size={17} className="text-teal shrink-0 mt-0.5" />{t}</li>)}</ul>
            </div>
            <div className="card p-8">
              <span className="size-12 rounded-xl bg-violet-soft text-violet grid place-items-center"><User size={22} /></span>
              <h3 className="mt-5 text-[20px] font-semibold tracking-tight">Small businesses</h3>
              <p className="mt-2 text-ink-2">For shops, cafés and family businesses with a handful of staff, without the paperwork.</p>
              <ul className="mt-5 space-y-2.5 text-[14px]">{["Set up in minutes, no HR knowledge needed", "Leave balances worked out for you", "Payroll and payslips in a few clicks", "Switch payroll approval off if you run it alone"].map((t) => <li key={t} className="flex gap-2.5"><CheckCircle2 size={17} className="text-teal shrink-0 mt-0.5" />{t}</li>)}</ul>
            </div>
            <div className="card p-8">
              <span className="size-12 rounded-xl bg-teal-soft text-teal grid place-items-center"><Landmark size={22} /></span>
              <h3 className="mt-5 text-[20px] font-semibold tracking-tight">Councils</h3>
              <p className="mt-2 text-ink-2">For island and atoll councils looking after council staff records, leave and pay.</p>
              <ul className="mt-5 space-y-2.5 text-[14px]">{["Staff records and documents in one place", "Leave approvals by the head of each section", "Monthly payroll with pension", "A permanent audit trail for every change"].map((t) => <li key={t} className="flex gap-2.5"><CheckCircle2 size={17} className="text-teal shrink-0 mt-0.5" />{t}</li>)}</ul>
            </div>
          </div>
        </div>
      </section>

      {/* controls */}
      <section className="max-w-6xl mx-auto px-6 py-20">
        <div className="grid lg:grid-cols-[1fr_1.4fr] gap-12 items-start">
          <div>
            <p className="text-[12.5px] font-semibold uppercase tracking-[.14em] text-teal">Control built in</p>
            <h2 className="mt-3 text-[32px] font-semibold tracking-[-0.025em]">Rules that can&rsquo;t be quietly bypassed</h2>
            <p className="mt-3 text-ink-2 text-[15.5px]">The important safeguards are enforced by the database itself, so they hold even if someone tries to work around the screens.</p>
            <div className="mt-6 flex items-center gap-2 text-[14px] text-ink-2"><BarChart3 size={17} className="text-accent" />Reports export to Excel, CSV and PDF.</div>
          </div>
          <div className="grid sm:grid-cols-2 gap-5">
            {CONTROLS.map((c) => (
              <div key={c.title} className="card p-6"><c.icon size={20} className="text-accent" /><h3 className="mt-3 font-semibold">{c.title}</h3><p className="mt-1.5 text-[14px] text-ink-2 leading-relaxed">{c.text}</p></div>
            ))}
          </div>
        </div>
      </section>

      {/* cta */}
      <section className="max-w-6xl mx-auto px-6 pb-20">
        <div className="bg-ocean rounded-3xl px-8 py-14 text-center text-white relative overflow-hidden">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-50" />
          <h2 className="relative text-[30px] sm:text-[36px] font-semibold tracking-[-0.025em]">Look after your people properly</h2>
          <p className="relative mt-3 text-white/70 max-w-xl mx-auto">Set up your organisation in a few minutes. Add your employees, your public holidays and run your first payroll this month.</p>
          <Link className="relative btn mt-8 h-12 px-6 text-[15px] bg-white text-[#0a2746] border-white hover:bg-white/90" href="/sign-up">Create your organisation <ArrowRight size={17} /></Link>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-[12.5px] text-ink-3">
          <BrandLockup />
          <span>© OCEANX · Your People. In Good Hands.</span>
        </div>
      </footer>
    </div>
  );
}
