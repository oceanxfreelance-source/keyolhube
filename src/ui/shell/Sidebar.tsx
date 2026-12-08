"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3, Building2, CheckSquare, ClipboardList, FileText, Files, FolderKanban, Hash, LayoutDashboard, Network,
  PackageCheck, PiggyBank, Receipt, Scale, ScrollText, Settings, Wallet, Workflow, type LucideIcon,
} from "lucide-react";
import { cx } from "../core";

const ICONS: Record<string, LucideIcon> = { BarChart3, Building2, CheckSquare, ClipboardList, FileText, Files, FolderKanban, Hash, LayoutDashboard, Network, PackageCheck, PiggyBank, Receipt, Scale, ScrollText, Settings, Wallet, Workflow };

export function Sidebar({ base, items, edition }: { base: string; items: { key: string; label: string; path: string; icon: string }[]; edition: string }) {
  const path = usePathname();
  return (
    <aside className="hidden md:flex w-[244px] shrink-0 flex-col bg-nav text-nav-ink">
      <div className="h-14 flex items-center gap-2.5 px-5 border-b border-white/5">
        <span className="size-7 rounded-md bg-accent grid place-items-center text-white font-bold text-[13px]">OX</span>
        <div className="leading-tight">
          <div className="text-white font-semibold text-[13.5px] tracking-tight">OceanX Procure</div>
          <div className="text-[10.5px] uppercase tracking-wider text-nav-ink/70">{edition}</div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5" aria-label="Main">
        {items.map((i) => {
          const href = `${base}${i.path}`;
          const active = i.path === "" ? path === base : path === href || path.startsWith(`${href}/`);
          const Icon = ICONS[i.icon] ?? LayoutDashboard;
          return (
            <Link key={i.key} href={href} aria-current={active ? "page" : undefined}
              className={cx("flex items-center gap-2.5 h-9 px-3 rounded-md text-[13px] font-medium transition-colors",
                active ? "bg-nav-active text-white" : "hover:bg-white/5 hover:text-white")}>
              <Icon size={16} strokeWidth={1.8} className={active ? "text-[#7fa7f5]" : ""} />{i.label}
            </Link>
          );
        })}
      </nav>
      <div className="px-5 py-3 text-[11px] text-nav-ink/60 border-t border-white/5">Every Purchase. Under Control.</div>
    </aside>
  );
}
