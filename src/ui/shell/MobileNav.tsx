"use client";
// Bottom tab bar for phones (the side menu is hidden on small screens). The four most-used pages are
// tabs; everything else, and the person's own profile, is under "More".
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BarChart3, CalendarDays, CalendarRange, Clock, DoorOpen, FolderOpen, FileText, Files, HandCoins, History, Home, LayoutDashboard, LayoutGrid, Network, Plane, QrCode, ScrollText, Settings, UserRound, Users, Wallet, X, Zap, type LucideIcon } from "lucide-react";
import { cx } from "../core";

type Item = { key: string; label: string; path: string };
const ICON: Record<string, LucideIcon> = { myday: Home, company: LayoutDashboard, overview: Home, attendance: Clock, leave: CalendarDays, letters: FileText, payroll: Wallet, payrequests: HandCoins, leaving: DoorOpen, files: FolderOpen, employees: Users, departments: Network, reports: BarChart3, documents: Files, audit: ScrollText, settings: Settings, me: UserRound };
const SHORT: Record<string, string> = { myday: "Home", overview: "Home", payroll: "Pay", documents: "Policies" };
export type QuickAction = { label: string; path: string; icon: "checkin" | "leave" | "fix" | "pay" | "letter" | "shifts" | "money"; sheet?: "leave" | "fix" };
const QICON: Record<QuickAction["icon"], [LucideIcon, string]> = { checkin: [QrCode, "bg-accent-soft text-accent"], leave: [Plane, "bg-[#efeaff] text-[#5b3fd6]"], fix: [History, "bg-warning-soft text-warning"], pay: [Wallet, "bg-success-soft text-success"], letter: [FileText, "bg-info-soft text-info"], shifts: [CalendarRange, "bg-surface-2 text-ink-2"], money: [HandCoins, "bg-[#e6f6f3] text-[#0f766e]"] };

export function MobileNav({ base, items: navItems, myProfile, quick = [] }: { base: string; items: Item[]; myProfile: string | null; quick?: QuickAction[] }) {
  const path = usePathname();
  const [fab, setFab] = useState(false);
  useEffect(() => { setFab(false); }, [path]);
  // Staff with an employee record get "My day" as Home; the company overview moves under More.
  const items: Item[] = myProfile ? [{ key: "myday", label: "My day", path: "/me" }, ...navItems.filter((i) => i.key !== "myday").map((i) => (i.key === "overview" ? { ...i, key: "company", label: "Company overview" } : i))] : navItems;
  const TABS = myProfile ? ["myday", "attendance", "leave", "payroll"] : ["overview", "attendance", "leave", "payroll"];
  const matches = (p: string) => (p === "" ? path === base : path === `${base}${p}` || path.startsWith(`${base}${p}/`));
  const all: Item[] = [...items, ...(myProfile ? [{ key: "me", label: "My profile and letters", path: myProfile }] : [])];
  const current = all.filter((it) => matches(it.path)).sort((a, b) => b.path.length - a.path.length)[0]?.key;
  const tabs = TABS.map((k) => items.find((i) => i.key === k)).filter((i): i is Item => !!i);
  const rest = all.filter((i) => !TABS.includes(i.key));
  const moreActive = !!current && !TABS.includes(current);
  const lastOn = myProfile ? current === "me" : false;
  const tabCls = "flex-1 flex flex-col items-center justify-center gap-1 h-[66px] text-[11px] font-medium";
  const Pill = ({ on, Icon }: { on: boolean; Icon: LucideIcon }) => (
    <span className={cx("h-8 w-14 rounded-full grid place-items-center transition-all duration-300", on ? "bg-accent-soft text-accent pop" : "text-ink-3")}><Icon size={20} strokeWidth={on ? 2.3 : 1.8} /></span>);
  return (
    <>
      {fab && (
        <div className="md:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Quick actions">
          <button type="button" className="backdrop-in absolute inset-0 bg-[#06162b]/50" aria-label="Close" onClick={() => setFab(false)} />
          <div className="absolute bottom-0 inset-x-0 bg-surface rounded-t-3xl pb-[calc(env(safe-area-inset-bottom)+5.75rem)] pt-3 sheet-panel">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line-strong" />
            <div className="px-5 pb-3 font-semibold text-[15px]">Quick actions</div>
            <div className="grid grid-cols-3 gap-3 px-4">{quick.map((q, qi) => { const [Icon, tone] = QICON[q.icon]; const cls = "pop press h-[104px] flex flex-col items-center justify-center gap-2 rounded-2xl border border-line px-2 text-center hover:bg-surface-2";
              const inner = <><span className={cx("size-11 rounded-2xl grid place-items-center", tone)}><Icon size={20} /></span><span className="text-[12.5px] font-medium leading-tight">{q.label}</span></>;
              const st = { "--i": qi + 1 } as React.CSSProperties;
              return q.sheet ? <button key={q.label} type="button" style={st} className={cls} onClick={() => { setFab(false); window.dispatchEvent(new Event(q.sheet === "leave" ? "quick-leave" : "quick-fix")); }}>{inner}</button>
                : <Link key={q.label} href={`${base}${q.path}`} style={st} className={cls}>{inner}</Link>; })}</div>
          </div>
        </div>
      )}
      <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-surface border-t border-line shadow-[0_-6px_20px_-12px_rgba(10,39,70,0.25)] pb-[env(safe-area-inset-bottom)]">
        <div className="flex px-1">
          {tabs.map((i, n) => { const Icon = ICON[i.key] ?? LayoutGrid; const on = current === i.key && !fab;
            return [<Link key={i.key} href={`${base}${i.path}`} aria-current={on ? "page" : undefined} className={cx(tabCls, on ? "text-accent" : "text-ink-3")}>
              <Pill on={on} Icon={Icon} />{SHORT[i.key] ?? i.label}</Link>, n === 1 && quick.length > 0 ? (
              <div key="fab" className="flex-1 flex justify-center"><button type="button" onClick={() => setFab((f) => !f)} aria-expanded={fab} aria-label="Quick actions"
                className="press -mt-6 size-[58px] rounded-[20px] grid place-items-center text-white ring-4 ring-surface shadow-[0_10px_24px_-6px_rgba(37,99,235,0.6)] bg-gradient-to-br from-[#2563eb] to-[#0ea5e9] active:scale-95 transition-transform">{fab ? <X size={24} /> : <Zap size={23} />}</button></div>
            ) : null]; })}
          {myProfile ? (
            <Link href={`${base}${myProfile}`} aria-current={lastOn ? "page" : undefined} className={cx(tabCls, lastOn ? "text-accent" : "text-ink-3")}><Pill on={lastOn} Icon={UserRound} />Profile</Link>
          ) : rest.length > 0 && (
            <button type="button" onClick={() => window.dispatchEvent(new Event("open-drawer"))} className={cx(tabCls, moreActive ? "text-accent" : "text-ink-3")}><Pill on={moreActive} Icon={LayoutGrid} />Menu</button>
          )}
        </div>
      </nav>
    </>
  );
}
