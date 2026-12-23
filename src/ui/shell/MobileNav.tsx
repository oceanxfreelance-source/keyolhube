"use client";
// Bottom tab bar for phones (the side menu is hidden on small screens). The four most-used pages are
// tabs; everything else, and the person's own profile, is under "More".
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BarChart3, CalendarDays, Clock, Files, Home, LayoutGrid, Network, ScrollText, Settings, UserRound, Users, Wallet, X, type LucideIcon } from "lucide-react";
import { cx } from "../core";

type Item = { key: string; label: string; path: string };
const ICON: Record<string, LucideIcon> = { overview: Home, attendance: Clock, leave: CalendarDays, payroll: Wallet, employees: Users, departments: Network, reports: BarChart3, documents: Files, audit: ScrollText, settings: Settings, me: UserRound };
const SHORT: Record<string, string> = { overview: "Home", payroll: "Pay", documents: "Policies" };
const TABS = ["overview", "attendance", "leave", "payroll"];

export function MobileNav({ base, items, myProfile }: { base: string; items: Item[]; myProfile: string | null }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const matches = (p: string) => (p === "" ? path === base : path === `${base}${p}` || path.startsWith(`${base}${p}/`));
  const all: Item[] = [...items, ...(myProfile ? [{ key: "me", label: "My profile and letters", path: myProfile }] : [])];
  const current = all.filter((it) => matches(it.path)).sort((a, b) => b.path.length - a.path.length)[0]?.key;
  const tabs = TABS.map((k) => items.find((i) => i.key === k)).filter((i): i is Item => !!i);
  const rest = all.filter((i) => !TABS.includes(i.key));
  const moreActive = !!current && !TABS.includes(current);
  return (
    <>
      {open && (
        <div className="md:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="More">
          <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close" onClick={() => setOpen(false)} />
          <div className="absolute bottom-0 inset-x-0 bg-surface rounded-t-2xl border-t border-line pb-[calc(env(safe-area-inset-bottom)+5rem)] pt-2">
            <div className="flex items-center justify-between px-5 py-2"><span className="font-semibold">More</span>
              <button type="button" className="p-1.5 rounded-lg hover:bg-surface-2" aria-label="Close" onClick={() => setOpen(false)}><X size={18} /></button></div>
            <ul className="px-2">{rest.map((i) => { const Icon = ICON[i.key] ?? LayoutGrid; return (
              <li key={i.key}><Link href={`${base}${i.path}`} className={cx("flex items-center gap-3 px-3 h-12 rounded-lg text-[14.5px]", current === i.key ? "bg-accent-soft text-accent font-medium" : "hover:bg-surface-2")}>
                <Icon size={18} />{i.label}</Link></li>); })}</ul>
          </div>
        </div>
      )}
      <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-surface/95 backdrop-blur border-t border-line pb-[env(safe-area-inset-bottom)]">
        <div className="flex">
          {tabs.map((i) => { const Icon = ICON[i.key] ?? LayoutGrid; const on = current === i.key && !open; return (
            <Link key={i.key} href={`${base}${i.path}`} aria-current={on ? "page" : undefined} className={cx("flex-1 flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-medium", on ? "text-accent" : "text-ink-3")}>
              <Icon size={21} strokeWidth={on ? 2.2 : 1.8} />{SHORT[i.key] ?? i.label}</Link>); })}
          {rest.length > 0 && (
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={cx("flex-1 flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-medium", open || moreActive ? "text-accent" : "text-ink-3")}>
              <LayoutGrid size={21} />More</button>
          )}
        </div>
      </nav>
    </>
  );
}
