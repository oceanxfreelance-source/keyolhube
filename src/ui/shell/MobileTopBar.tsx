"use client";
// Phone app bar (the website header is hidden below the md breakpoint). On the home screen it greets the
// person with their photo, name and job; on other screens it shows the screen's title. Everything that
// the website header holds (organisations, theme, help, profile, sign out) lives in the side drawer.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BarChart3, Bell, Building2, CalendarDays, Check, ChevronRight, CircleHelp, Clock, DoorOpen, FolderOpen, FileText, Files, HandCoins, Home, LayoutDashboard, LayoutGrid, LogOut, Menu, Moon, Network, ScrollText, Search, Settings, Sun, Users, Wallet, X, type LucideIcon } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Avatar, cx } from "../core";

type Item = { key: string; label: string; path: string };
type Org = { slug: string; name: string; typeLabel: string };
const ICON: Record<string, LucideIcon> = { myday: Home, overview: LayoutDashboard, attendance: Clock, leave: CalendarDays, letters: FileText, payroll: Wallet, payrequests: HandCoins, leaving: DoorOpen, files: FolderOpen, employees: Users, departments: Network, reports: BarChart3, documents: Files, audit: ScrollText, settings: Settings };
const TITLE: Record<string, string> = { payroll: "Payroll", myday: "Home", overview: "Overview" };

export function MobileTopBar({ base, items, me, unread, org, orgs, logoUrl, user, profileHref, platform, home }: {
  base: string; items: Item[]; unread: number; org: Org; orgs: Org[]; logoUrl: string | null; profileHref: string | null; platform: boolean;
  me: { name: string; job: string | null; photo: string | null } | null; user: { name: string; email: string; roles: string }; home: string;
}) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);
  useEffect(() => { const o = () => setOpen(true); window.addEventListener("open-drawer", o); return () => window.removeEventListener("open-drawer", o); }, []);
  useEffect(() => { document.body.style.overflow = open ? "hidden" : ""; }, [open]);
  const matches = (p: string) => (p === "" ? path === base : path === `${base}${p}` || path.startsWith(`${base}${p}/`));
  const current = items.filter((i) => matches(i.path)).sort((a, b) => b.path.length - a.path.length)[0];
  const isHome = path === `${base}${home}`;
  const title = path.startsWith(`${base}/employees/`) && profileHref && path === `${base}${profileHref}` ? "My profile" : path === `${base}/notifications` ? "Notifications" : current ? (TITLE[current.key] ?? current.label) : "OceanX HR";
  const toggleTheme = () => {
    const next = !dark; setDark(next);
    if (next) document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem("procure-theme", next ? "dark" : "light"); } catch {}
  };
  const photo = me?.photo ? `/api/orgs/${org.slug}/files/${me.photo}` : null;
  const initials = org.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  const iconBtn = "size-10 rounded-xl grid place-items-center bg-surface-2 text-ink-2 active:scale-95 transition-transform";
  return (
    <>
      <header className="md:hidden relative z-30 shrink-0 bg-surface border-b border-line pt-[env(safe-area-inset-top)]">
        <div className="h-16 flex items-center gap-3 px-4">
          <button type="button" className={iconBtn} aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={19} /></button>
          {isHome && me ? (
            <Link href={profileHref ? `${base}${profileHref}` : `${base}${home}`} className="flex-1 min-w-0 flex items-center gap-2.5">
              <Avatar name={me.name} size={38} src={photo} />
              <span className="min-w-0 leading-tight"><span className="block font-semibold text-[14.5px] truncate">{me.name}</span>
                {me.job && <span className="block text-[11.5px] text-ink-3 truncate uppercase tracking-wide">{me.job}</span>}</span>
            </Link>
          ) : <h1 className="flex-1 min-w-0 font-semibold text-[16.5px] truncate">{title}</h1>}
          <button type="button" className={iconBtn} aria-label="Search" onClick={() => window.dispatchEvent(new Event("open-command-palette"))}><Search size={18} /></button>
          <Link href={`${base}/notifications`} className={cx(iconBtn, "relative")} aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
            <Bell size={18} />{unread > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-bold grid place-items-center ring-2 ring-surface">{unread > 99 ? "99+" : unread}</span>}
          </Link>
        </div>
      </header>

      <div className={cx("md:hidden fixed inset-0 z-[60] transition-[visibility] duration-300", open ? "visible" : "invisible")} role="dialog" aria-modal="true" aria-label="Menu" aria-hidden={!open}>
        <button type="button" tabIndex={-1} className={cx("absolute inset-0 bg-[#06162b]/50 transition-opacity duration-300", open ? "opacity-100" : "opacity-0")} aria-label="Close menu" onClick={() => setOpen(false)} />
        <aside className={cx("absolute inset-y-0 left-0 w-[86%] max-w-[340px] bg-surface flex flex-col shadow-2xl transition-transform duration-300 ease-out pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]", open ? "translate-x-0" : "-translate-x-full")}>
          <div className="bg-ocean text-white px-5 pt-5 pb-5 relative overflow-hidden">
            <div aria-hidden className="pointer-events-none absolute inset-0 dot-grid opacity-30" />
            <div className="relative flex items-center justify-between">
              <span className="flex items-center gap-2.5 min-w-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logoUrl ? <img src={logoUrl} alt="" className="size-9 rounded-lg object-contain bg-white" /> : <span className="size-9 rounded-lg bg-white/15 grid place-items-center text-[12px] font-bold">{initials}</span>}
                <span className="min-w-0 leading-tight"><span className="block font-semibold text-[14px] truncate">{org.name}</span><span className="block text-[11px] text-white/60">{org.typeLabel}</span></span>
              </span>
              <button type="button" className="size-9 rounded-lg grid place-items-center bg-white/10" aria-label="Close menu" onClick={() => setOpen(false)}><X size={18} /></button>
            </div>
            <div className="relative mt-5 flex items-center gap-3">
              <span className="rounded-full ring-2 ring-white/30"><Avatar name={me?.name ?? user.name} size={46} src={photo} /></span>
              <span className="min-w-0 leading-tight"><span className="block font-semibold truncate">{me?.name ?? user.name}</span><span className="block text-[12px] text-white/65 truncate">{user.email}</span></span>
            </div>
          </div>
          <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="All pages">
            <ul className="space-y-0.5">
              {items.map((i) => { const Icon = ICON[i.key] ?? LayoutGrid, on = current?.key === i.key; return (
                <li key={i.key}><Link href={`${base}${i.path}`} aria-current={on ? "page" : undefined} className={cx("flex items-center gap-3 h-12 px-3 rounded-xl text-[14.5px]", on ? "bg-accent text-white font-medium shadow-sm" : "text-ink hover:bg-surface-2")}>
                  <Icon size={19} className={on ? "" : "text-ink-3"} />{i.label}</Link></li>); })}
              {profileHref && <li><Link href={`${base}${profileHref}`} className="flex items-center gap-3 h-12 px-3 rounded-xl text-[14.5px] hover:bg-surface-2"><FileText size={19} className="text-ink-3" />My profile and letters</Link></li>}
            </ul>
            {orgs.length > 1 && <>
              <div className="px-3 pt-5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-3">Switch organisation</div>
              <ul className="space-y-0.5">{orgs.map((o) => (
                <li key={o.slug}><Link href={`/o/${o.slug}`} className="flex items-center gap-3 h-11 px-3 rounded-xl text-[14px] hover:bg-surface-2"><Building2 size={18} className="text-ink-3" /><span className="flex-1 truncate">{o.name}</span>{o.slug === org.slug && <Check size={16} className="text-accent" />}</Link></li>))}</ul>
            </>}
          </nav>
          <div className="border-t border-line px-3 py-3 space-y-0.5">
            <button type="button" onClick={toggleTheme} className="w-full flex items-center gap-3 h-11 px-3 rounded-xl text-[14px] hover:bg-surface-2">{dark ? <Sun size={18} className="text-ink-3" /> : <Moon size={18} className="text-ink-3" />}<span className="flex-1 text-left">{dark ? "Light theme" : "Dark theme"}</span></button>
            <Link href="/help" className="flex items-center gap-3 h-11 px-3 rounded-xl text-[14px] hover:bg-surface-2"><CircleHelp size={18} className="text-ink-3" /><span className="flex-1">Help centre</span><ChevronRight size={16} className="text-ink-3" /></Link>
            {platform && <Link href="/platform" className="flex items-center gap-3 h-11 px-3 rounded-xl text-[14px] hover:bg-surface-2"><Settings size={18} className="text-ink-3" /><span className="flex-1">Platform administration</span></Link>}
            <button type="button" onClick={async () => { await authClient.signOut(); router.replace("/sign-in"); router.refresh(); }} className="w-full flex items-center gap-3 h-11 px-3 rounded-xl text-[14px] text-danger hover:bg-danger-soft"><LogOut size={18} /><span className="flex-1 text-left">Sign out</span></button>
            <p className="px-3 pt-2 text-[11px] text-ink-3">{user.roles}</p>
          </div>
        </aside>
      </div>
    </>
  );
}
