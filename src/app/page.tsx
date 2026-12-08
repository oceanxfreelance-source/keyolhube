import Link from "next/link";
import { redirect } from "next/navigation";
import { BarChart3, CheckCircle2, FileText, Landmark, PiggyBank, ShieldCheck, Workflow } from "lucide-react";
import { getSessionUser } from "@/modules/access/context";

const FEATURES = [
  { icon: PiggyBank, title: "Activity-based budgets", text: "Allocations, revisions, transfers and commitments tracked as a ledger, so every balance can be explained." },
  { icon: FileText, title: "Purchase requests", text: "Multi-item requests checked against the right activity code and budget before they are submitted." },
  { icon: Workflow, title: "Configurable approvals", text: "Your own rules by amount, department, activity code and category, with delegation and escalation." },
  { icon: BarChart3, title: "Procurement to payment", text: "Suppliers, quotations, comparisons, orders, receiving, invoices and payments, with full history." },
];

export default async function Home() {
  if (await getSessionUser()) redirect("/start");
  return (
    <div className="min-h-dvh bg-surface">
      <header className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2.5"><span className="size-8 rounded-md bg-accent grid place-items-center text-white font-bold">OX</span><span className="font-semibold">OceanX Procure</span></div>
        <nav className="flex items-center gap-2"><Link className="btn btn-ghost" href="/sign-in">Sign in</Link><Link className="btn btn-primary" href="/sign-up">Get started</Link></nav>
      </header>
      <section className="max-w-6xl mx-auto px-6 pt-16 pb-20 grid lg:grid-cols-2 gap-12 items-center">
        <div>
          <p className="text-[12.5px] font-semibold uppercase tracking-wider text-accent">Procurement and budget control</p>
          <h1 className="text-[44px] leading-[1.08] font-semibold tracking-tight mt-3">Every Purchase.<br />Under Control.</h1>
          <p className="text-[16px] text-ink-2 mt-5 max-w-lg">One platform that connects budgets, activity codes, purchase requests, approvals, suppliers, quotations, orders, receiving, invoices and payment tracking.</p>
          <div className="mt-8 flex gap-3"><Link className="btn btn-primary h-11 px-5" href="/sign-up">Create your organisation</Link><Link className="btn h-11 px-5" href="/sign-in">Sign in</Link></div>
        </div>
        <div className="card p-6 bg-bg">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="card p-5"><Landmark className="text-accent" size={22} /><div className="font-semibold mt-3">Council Edition</div><p className="text-[13px] text-ink-2 mt-1">An internal companion to VIYA: requests, budgets, approvals and tracking. Official POs and payment vouchers stay in VIYA.</p></div>
            <div className="card p-5"><ShieldCheck className="text-accent" size={22} /><div className="font-semibold mt-3">Business Edition</div><p className="text-[13px] text-ink-2 mt-1">The complete procurement lifecycle for resorts, hotels and companies, from budget to payment.</p></div>
          </div>
          <ul className="mt-5 space-y-2 text-[13px] text-ink-2">
            {["Each organisation's data kept strictly separate", "Every sensitive action in a tamper-evident audit log", "Built for Maldivian organisations, ready for international use"].map((t) => <li key={t} className="flex gap-2"><CheckCircle2 size={16} className="text-success shrink-0 mt-0.5" />{t}</li>)}
          </ul>
        </div>
      </section>
      <section className="border-t border-line bg-bg">
        <div className="max-w-6xl mx-auto px-6 py-16 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {FEATURES.map((f) => <div key={f.title}><f.icon size={20} className="text-accent" /><div className="font-semibold mt-3">{f.title}</div><p className="text-[13px] text-ink-2 mt-1">{f.text}</p></div>)}
        </div>
      </section>
      <footer className="max-w-6xl mx-auto px-6 py-8 text-[12px] text-ink-3">© OCEANX · OceanX Procure</footer>
    </div>
  );
}
