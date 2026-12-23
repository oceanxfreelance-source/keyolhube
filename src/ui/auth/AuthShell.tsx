import Link from "next/link";
import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { BrandLockup } from "../Brand";

const POINTS = ["Leave, payroll and pension built for Maldivian law", "Work permit and passport expiry alerts", "Every change in a tamper-evident audit log"];

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="min-h-dvh grid lg:grid-cols-[1fr_560px]">
      <div className="hidden lg:flex flex-col justify-between bg-ocean text-white/75 p-12 relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-60" />
        <Link href="/" className="relative"><BrandLockup light /></Link>
        <div className="relative">
          <h2 className="text-white text-[40px] font-semibold tracking-[-0.025em] leading-[1.08] max-w-md">Your People.<br /><span className="text-gradient">In Good Hands.</span></h2>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed">Employees, leave, attendance and payroll in one secure HR platform for resorts, companies and councils in the Maldives.</p>
          <ul className="mt-8 space-y-3">{POINTS.map((p) => <li key={p} className="flex items-center gap-3 text-[14px]"><CheckCircle2 size={18} className="text-[#5ee0d6] shrink-0" />{p}</li>)}</ul>
        </div>
        <svg aria-hidden="true" viewBox="0 0 800 120" className="pointer-events-none absolute bottom-0 left-0 w-full opacity-25" preserveAspectRatio="none"><path d="M0 60 C 150 10, 250 110, 400 60 S 650 10, 800 60 V120 H0Z" fill="#11b5a8" /><path d="M0 80 C 160 40, 260 120, 420 80 S 660 40, 800 80 V120 H0Z" fill="#2f7bff" opacity=".6" /></svg>
        <div className="text-[12px] text-white/45 relative">© OCEANX</div>
      </div>
      <div className="flex flex-col justify-center px-6 sm:px-14 py-12 bg-surface">
        <div className="w-full max-w-sm mx-auto animate-in">
          <div className="lg:hidden mb-10"><BrandLockup /></div>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{title}</h1>
          {subtitle && <p className="text-ink-2 mt-1.5">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-6 text-[13px] text-ink-2">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
