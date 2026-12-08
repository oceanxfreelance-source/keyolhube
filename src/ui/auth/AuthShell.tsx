import Link from "next/link";
import type { ReactNode } from "react";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="min-h-dvh grid lg:grid-cols-[1fr_560px]">
      <div className="hidden lg:flex flex-col justify-between bg-nav text-nav-ink p-12">
        <Link href="/" className="flex items-center gap-2.5"><span className="size-8 rounded-md bg-accent grid place-items-center text-white font-bold">OX</span><span className="text-white font-semibold">OceanX Procure</span></Link>
        <div>
          <h2 className="text-white text-[30px] font-semibold tracking-tight leading-tight max-w-md">Every Purchase.<br />Under Control.</h2>
          <p className="mt-4 max-w-md text-[14.5px]">Budgets, activity codes, purchase requests, approvals and procurement in one secure platform for councils, resorts and companies.</p>
        </div>
        <div className="text-[12px] text-nav-ink/60">© OCEANX</div>
      </div>
      <div className="flex flex-col justify-center px-6 sm:px-14 py-12 bg-surface">
        <div className="w-full max-w-sm mx-auto">
          <div className="lg:hidden mb-8 flex items-center gap-2.5"><span className="size-8 rounded-md bg-accent grid place-items-center text-white font-bold">OX</span><span className="font-semibold">OceanX Procure</span></div>
          <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-ink-2 mt-1">{subtitle}</p>}
          <div className="mt-7">{children}</div>
          {footer && <div className="mt-6 text-[13px] text-ink-2">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
