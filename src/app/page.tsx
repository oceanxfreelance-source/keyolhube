import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import {
  ArrowRight, BarChart3, CheckCircle2, ClipboardCheck, FileText, Landmark, Lock, PackageCheck, PiggyBank, Receipt, ScrollText, ShieldCheck, Scale, Users, Workflow,
} from "lucide-react";
import { getSessionUser } from "@/modules/access/context";
import { BrandLockup } from "@/ui/Brand";

const FLOW = [
  { icon: PiggyBank, title: "Budget", text: "Allocate money to activity codes, departments and projects." },
  { icon: FileText, title: "Request", text: "Staff raise purchase requests, checked against the budget." },
  { icon: Workflow, title: "Approve", text: "Routed by your rules. Nobody approves their own request." },
  { icon: Scale, title: "Quote & select", text: "Compare quotations side by side; a person decides, with a reason." },
  { icon: PackageCheck, title: "Order & receive", text: "Approved purchase orders, partial deliveries, receipts." },
  { icon: Receipt, title: "Invoice & pay", text: "Three-way match, then payments recorded against the budget." },
];

const CONTROLS = [
  { icon: Lock, title: "Your data stays yours", text: "Every organisation is isolated inside the database itself, not just in the screens." },
  { icon: Users, title: "Separation of duties", text: "Requests, orders and invoices are always approved by someone else. The database enforces it." },
  { icon: ScrollText, title: "Tamper-evident audit log", text: "Every important action is recorded permanently and cannot be edited or deleted." },
  { icon: ClipboardCheck, title: "Exact money", text: "Amounts are stored as exact decimals. Every balance is calculated from a ledger you can trace." },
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
            <span className="size-1.5 rounded-full bg-[#5ee0d6]" />Procurement and budget control for the Maldives
          </span>
          <h1 className="mt-6 text-[40px] sm:text-[60px] leading-[1.03] font-semibold tracking-[-0.035em]">Every Purchase.<br /><span className="text-gradient">Under Control.</span></h1>
          <p className="mt-6 text-[16.5px] sm:text-[18px] text-white/70 max-w-2xl mx-auto leading-relaxed">One platform from budget to payment: activity codes, purchase requests, approvals, quotations, orders, deliveries, invoices and reports, for councils, resorts and companies.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link className="btn btn-primary h-12 px-6 text-[15px]" href="/sign-up">Create your organisation <ArrowRight size={17} /></Link>
            <Link className="btn h-12 px-6 text-[15px] bg-white/10 text-white border-white/20 hover:bg-white/15" href="/sign-in">Sign in</Link>
          </div>
        </section>
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 mt-10">
          <div className="rounded-t-2xl border border-white/15 border-b-0 bg-white/[.06] p-2 pb-0 shadow-[0_-20px_80px_-20px_rgb(17_181_168/.35)]">
            <div className="flex items-center gap-1.5 px-2 pb-2"><span className="size-2.5 rounded-full bg-white/25" /><span className="size-2.5 rounded-full bg-white/25" /><span className="size-2.5 rounded-full bg-white/25" /></div>
            <Image src="/product-dashboard.png" alt="The OceanX Procure dashboard showing items awaiting action, the budget for the year and spending by month" width={2880} height={1640} priority className="rounded-t-lg w-full h-auto" />
          </div>
        </div>
      </div>

      {/* flow */}
      <section className="max-w-6xl mx-auto px-6 py-20">
        <div className="text-center max-w-2xl mx-auto">
          <p className="text-[12.5px] font-semibold uppercase tracking-[.14em] text-teal">How it works</p>
          <h2 className="mt-3 text-[32px] font-semibold tracking-[-0.025em]">From budget to payment, every step connected</h2>
          <p className="mt-3 text-ink-2 text-[15.5px]">Each step checks the one before it, so money is never committed, spent or paid without the right approval.</p>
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

      {/* editions */}
      <section className="bg-bg border-y border-line">
        <div className="max-w-6xl mx-auto px-6 py-20">
          <div className="text-center max-w-2xl mx-auto">
            <p className="text-[12.5px] font-semibold uppercase tracking-[.14em] text-teal">Two editions</p>
            <h2 className="mt-3 text-[32px] font-semibold tracking-[-0.025em]">Built for how you actually work</h2>
          </div>
          <div className="mt-12 grid md:grid-cols-2 gap-6">
            <div className="card p-8">
              <span className="size-12 rounded-xl bg-teal-soft text-teal grid place-items-center"><Landmark size={22} /></span>
              <h3 className="mt-5 text-[20px] font-semibold tracking-tight">Council Edition</h3>
              <p className="mt-2 text-ink-2">An internal companion to VIYA. Plan budgets, raise and approve requests, compare quotations and follow every purchase. Official POs and payment vouchers stay in VIYA; you record their numbers here.</p>
              <ul className="mt-5 space-y-2.5 text-[14px]">{["Activity-code budgets and approvals", "Quotation comparison with recorded reasons", "VIYA reference and stage tracking", "VIYA status and spending reports"].map((t) => <li key={t} className="flex gap-2.5"><CheckCircle2 size={17} className="text-teal shrink-0 mt-0.5" />{t}</li>)}</ul>
            </div>
            <div className="card p-8">
              <span className="size-12 rounded-xl bg-accent-soft text-accent grid place-items-center"><ShieldCheck size={22} /></span>
              <h3 className="mt-5 text-[20px] font-semibold tracking-tight">Business Edition</h3>
              <p className="mt-2 text-ink-2">The complete purchasing cycle for resorts, hotels and companies, from the first request to the last payment.</p>
              <ul className="mt-5 space-y-2.5 text-[14px]">{["Purchase orders with PDF and approval", "Goods receiving with partial deliveries", "Invoices with automatic three-way match", "Payments, outstanding balances and exports"].map((t) => <li key={t} className="flex gap-2.5"><CheckCircle2 size={17} className="text-accent shrink-0 mt-0.5" />{t}</li>)}</ul>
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
          <h2 className="relative text-[30px] sm:text-[36px] font-semibold tracking-[-0.025em]">Bring every purchase under control</h2>
          <p className="relative mt-3 text-white/70 max-w-xl mx-auto">Set up your organisation in a few minutes. Invite your team, add your budget and raise your first request today.</p>
          <Link className="relative btn mt-8 h-12 px-6 text-[15px] bg-white text-[#0a2746] border-white hover:bg-white/90" href="/sign-up">Create your organisation <ArrowRight size={17} /></Link>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-[12.5px] text-ink-3">
          <BrandLockup />
          <span>© OCEANX · Every Purchase. Under Control.</span>
        </div>
      </footer>
    </div>
  );
}
