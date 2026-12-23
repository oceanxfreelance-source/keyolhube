"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Armchair, Award, BarChart3, CalendarDays, Users, Boxes, Building2, CheckSquare, ClipboardList, FileText, Files, FolderKanban, Hash, LayoutDashboard, Network,
  PackageCheck, PiggyBank, Receipt, Scale, ScrollText, Settings, Wallet, Workflow, type LucideIcon,
} from "lucide-react";
import { BrandLockup } from "../Brand";
import { cx } from "../core";

const ICONS: Record<string, LucideIcon> = { Armchair, Award, BarChart3, CalendarDays, Users, Boxes, Building2, CheckSquare, ClipboardList, FileText, Files, FolderKanban, Hash, LayoutDashboard, Network, PackageCheck, PiggyBank, Receipt, Scale, ScrollText, Settings, Wallet, Workflow };
// Sections for the menu; items not listed fall into the last group.
const GROUPS: { label: string | null; keys: string[] }[] = [
  { label: null, keys: ["overview", "approvals"] },
  { label: "People", keys: ["employees", "leave"] },
  { label: "Purchasing", keys: ["requests", "procurement", "suppliers", "supplier-performance", "purchase-orders", "receiving"] },
  { label: "Inventory", keys: ["assets", "stock"] },
  { label: "Finance", keys: ["invoices", "payments", "budgets", "reports"] },
  { label: "Setup", keys: ["activity-codes", "departments", "projects"] },
  { label: "Governance", keys: ["documents", "audit", "settings"] },
];

export function Sidebar({ base, items, edition }: { base: string; items: { key: string; label: string; path: string; icon: string }[]; edition: string }) {
  const path = usePathname();
  const known = new Set(GROUPS.flatMap((g) => g.keys));
  // The longest matching path wins, so /suppliers/performance does not also light up /suppliers.
  const matches = (p: string) => (p === "" ? path === base : path === `${base}${p}` || path.startsWith(`${base}${p}/`));
  const current = items.filter((it) => matches(it.path)).sort((a, b) => b.path.length - a.path.length)[0]?.key;
  const groups = GROUPS.map((g, i) => ({ label: g.label, items: items.filter((it) => g.keys.includes(it.key) || (i === GROUPS.length - 1 && !known.has(it.key))) })).filter((g) => g.items.length);
  return (
    <aside className="hidden md:flex w-[252px] shrink-0 flex-col bg-nav-gradient text-nav-ink relative overflow-hidden">
      <div aria-hidden="true" className="absolute -top-24 -right-24 size-64 rounded-full bg-[#11b5a8]/10 blur-3xl pointer-events-none" />
      <div className="h-16 flex items-center px-5 border-b border-white/[.06] relative">
        <BrandLockup light sub={edition} />
      </div>
      <nav className="flex-1 overflow-y-auto py-3 px-3 relative" aria-label="Main">
        {groups.map((g) => (
          <div key={g.label ?? "top"} className="mb-3">
            {g.label && <div className="px-3 pt-2 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[.14em] text-white/35">{g.label}</div>}
            <div className="space-y-0.5">
              {g.items.map((i) => {
                const href = `${base}${i.path}`;
                const active = i.key === current;
                const Icon = ICONS[i.icon] ?? LayoutDashboard;
                return (
                  <Link key={i.key} href={href} aria-current={active ? "page" : undefined}
                    className={cx("group relative flex items-center gap-3 h-9 px-3 rounded-lg text-[13.25px] font-medium transition-colors",
                      active ? "bg-nav-active text-white" : "hover:bg-white/[.05] hover:text-white")}>
                    {active && <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-gradient-to-b from-[#5b9bff] to-[#2fd1c4]" />}
                    <Icon size={16.5} strokeWidth={1.8} className={active ? "text-[#7fd9d1]" : "text-white/45 group-hover:text-white/80"} />{i.label}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="px-5 py-3.5 text-[11px] text-white/40 border-t border-white/[.06] relative">Every Purchase. <span className="text-[#7fd9d1]/80">Under Control.</span></div>
    </aside>
  );
}
