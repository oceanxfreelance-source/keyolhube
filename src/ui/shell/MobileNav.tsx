"use client";
// Bottom tab bar for phones (the side menu is hidden on small screens). The four most-used pages are
// tabs; everything else, and the person's own profile, is under "More".
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BarChart3, CalendarDays, CalendarRange, Clock, FileText, Files, History, Home, LayoutDashboard, LayoutGrid, Network, Plane, QrCode, ScrollText, Settings, UserRound, Users, Wallet, X, Zap, type LucideIcon } from "lucide-react";
import { cx } from "../core";

type Item = { key: string; label: string; path: string };
const ICON: Record<string, LucideIcon> = { myday: Home, company: LayoutDashboard, overview: Home, attendance: Clock, leave: CalendarDays, payroll: Wallet, employees: Users, departments: Network, reports: BarChart3, documents: Files, audit: ScrollText, settings: Settings, me: UserRound };
const SHORT: Record<string, string> = { myday: "Home", overview: "Home", payroll: "Pay", documents: "Policies" };
export type QuickAction = { label: string; path: string; icon: "checkin" | "leave" | "fix" | "pay" | "letter" | "shifts" };
const QICON: Record<QuickAction["icon"], [LucideIcon, string]> = { checkin: [QrCode, "bg-accent-soft text-accent"], leave: [Plane, "bg-[#efeaff] text-[#5b3fd6]"], fix: [History, "bg-warning-soft text-warning"], pay: [Wallet, "bg-success-soft text-success"], letter: [FileText, "bg-info-soft text-info"], shifts: [CalendarRange, "bg-surface-2 text-ink-2"] };

export function MobileNav({ base, items: navItems, myProfile, quick = [] }: { base: string; items: Item[]; myProfile: string | null; quick?: QuickAction[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [fab, setFab] = useState(false);
  useEffect(() => { setOpen(false); setFab(false); }, [path]);
  // Staff with an employee record get "My day" as Home; the company overview moves under More.
  const items: Item[] = myProfile ? [{ key: "myday", label: "My day", path: "/me" }, ...navItems.filter((i) => i.key !== "myday").map((i) => (i.key === "overview" ? { ...i, key: "company", label: "Company overview" } : i))] : navItems;
  const TABS = myProfile ? ["myday", "attendance", "leave", "payroll"] : ["overview", "attendance", "leave", "payroll"];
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
      {fab && (
        <div className="md:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Quick actions">
          <button type="button" className="absolute inset-0 bg-[#06162b]/50" aria-label="Close" onClick={() => setFab(false)} />
          <div className="absolute bottom-0 inset-x-0 bg-surface rounded-t-3xl pb-[calc(env(safe-area-inset-bottom)+5.5rem)] pt-3 animate-in">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line-strong" />
            <div className="px-5 pb-3 font-semibold text-[15px]">Quick actions</div>
            <div className="grid grid-cols-3 gap-3 px-4">{quick.map((q) => { const [Icon, tone] = QICON[q.icon]; return (
              <Link key={q.label} href={`${base}${q.path}`} className="flex flex-col items-center gap-2 rounded-2xl border border-line py-4 px-2 text-center hover:bg-surface-2">
                <span className={cx("size-11 rounded-2xl grid place-items-center", tone)}><Icon size={20} /></span><span className="text-[12.5px] font-medium leading-tight">{q.label}</span></Link>); })}</div>
          </div>
        </div>
      )}
      <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-surface/95 backdrop-blur border-t border-line pb-[env(safe-area-inset-bottom)]">
        <div className="flex">
          {tabs.map((i, n) => { const Icon = ICON[i.key] ?? LayoutGrid; const on = current === i.key && !open && !fab;
            return [<Link key={i.key} href={`${base}${i.path}`} aria-current={on ? "page" : undefined} className={cx("flex-1 flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-medium", on ? "text-accent" : "text-ink-3")}>
              <Icon size={21} strokeWidth={on ? 2.2 : 1.8} />{SHORT[i.key] ?? i.label}</Link>, n === 1 && quick.length > 0 ? (
              <div key="fab" className="flex-1 flex justify-center"><button type="button" onClick={() => { setOpen(false); setFab((f) => !f); }} aria-expanded={fab} aria-label="Quick actions"
                className={cx("-mt-5 size-14 rounded-2xl grid place-items-center text-white shadow-[0_10px_24px_-6px_rgba(37,99,235,0.6)] bg-gradient-to-br from-[#2563eb] to-[#0ea5e9] active:scale-95 transition-transform")}>{fab ? <X size={24} /> : <Zap size={23} />}</button></div>
            ) : null]; })}
          {rest.length > 0 && (
            <button type="button" onClick={() => { setFab(false); setOpen((o) => !o); }} aria-expanded={open} className={cx("flex-1 flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-medium", open || moreActive ? "text-accent" : "text-ink-3")}>
              <LayoutGrid size={21} />More</button>
          )}
        </div>
      </nav>
    </>
  );
}
