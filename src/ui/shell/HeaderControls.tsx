"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FileText, Bell, Check, ChevronDown, CircleHelp, LogOut, Moon, Plus, Search, Sun, UserRound } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Avatar, cx } from "../core";

function useOutside(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [onClose]);
  return ref;
}

export function OrgSwitcher({ current, orgs, logoUrl }: { current: { slug: string; name: string; typeLabel: string }; orgs: { slug: string; name: string; typeLabel: string }[]; logoUrl: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(() => setOpen(false));
  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-2.5 h-10 pl-1.5 pr-2.5 rounded-md hover:bg-surface-2" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logoUrl ? <img src={logoUrl} alt="" className="size-7 rounded object-contain bg-white border border-line" /> : <span className="size-7 rounded-md bg-accent text-white grid place-items-center text-[11px] font-bold">{current.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("")}</span>}
        <span className="text-left leading-tight hidden sm:block">
          <span className="block font-semibold text-[13.5px] max-w-[220px] truncate">{current.name}</span>
          <span className="block text-[11px] text-ink-3">{current.typeLabel}</span>
        </span>
        <ChevronDown size={14} className="text-ink-3" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-11 z-30 w-72 card shadow-lg py-1.5">
          <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Your organisations</div>
          {orgs.map((o) => (
            <Link role="menuitem" key={o.slug} href={`/o/${o.slug}`} className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-surface-2" onClick={() => setOpen(false)}>
              <span className="min-w-0"><span className="block truncate font-medium">{o.name}</span><span className="block text-[11.5px] text-ink-3">{o.typeLabel}</span></span>
              {o.slug === current.slug && <Check size={15} className="text-accent shrink-0" />}
            </Link>
          ))}
          <div className="border-t border-line mt-1.5 pt-1.5">
            <Link role="menuitem" href="/start/new" className="flex items-center gap-2 px-3 py-2 hover:bg-surface-2 text-[13px]"><Plus size={15} /> Create organisation</Link>
          </div>
        </div>
      )}
    </div>
  );
}

export function SearchBox() {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event("open-command-palette"))} aria-label="Search and commands"
      className="relative max-sm:size-9 max-sm:ml-auto sm:w-full max-w-md h-9 rounded-lg bg-surface-2 hover:bg-surface border border-transparent hover:border-line text-left sm:pl-9 sm:pr-3 text-[13.5px] text-ink-3 transition-colors flex items-center max-sm:justify-center">
      <Search size={15} className="sm:absolute sm:left-3 sm:top-1/2 sm:-translate-y-1/2 text-ink-3" />
      <span className="truncate max-sm:hidden">Search employees, pages, actions…</span>
      <kbd className="ml-auto hidden sm:inline-flex items-center gap-0.5 text-[11px] font-medium text-ink-3 border border-line bg-surface rounded px-1.5 py-0.5">{mac ? "⌘" : "Ctrl"} K</kbd>
    </button>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);
  const toggle = () => {
    const next = !dark; setDark(next);
    if (next) document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem("procure-theme", next ? "dark" : "light"); } catch {}
  };
  return <button className="btn btn-ghost px-2" onClick={toggle} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} title={dark ? "Light theme" : "Dark theme"}>{dark ? <Sun size={17} /> : <Moon size={17} />}</button>;
}

export function NotificationsButton({ base, unread }: { base: string; unread: number }) {
  return (
    <Link href={`${base}/notifications`} className="btn btn-ghost px-2 relative" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
      <Bell size={17} />
      {unread > 0 && <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-danger text-white text-[10px] font-bold grid place-items-center">{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );
}
export function HelpButton() {
  return <Link href="/help" className="btn btn-ghost px-2" aria-label="Help centre" title="Help centre"><CircleHelp size={17} /></Link>;
}

export function UserMenu({ name, email, roles, platform, profileHref }: { name: string; email: string; roles: string; platform: boolean; profileHref?: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(() => setOpen(false));
  const router = useRouter();
  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-2 h-9 px-1.5 rounded-md hover:bg-surface-2" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="Account menu">
        <Avatar name={name} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-11 z-30 w-64 card shadow-lg py-1.5">
          <div className="px-3 py-2 border-b border-line mb-1">
            <div className="font-semibold truncate">{name}</div>
            <div className="text-[12px] text-ink-3 truncate">{email}</div>
            {roles && <div className="text-[11.5px] text-ink-2 mt-1">{roles}</div>}
          </div>
          {profileHref && <Link role="menuitem" href={profileHref} onClick={() => setOpen(false)} className="flex items-center gap-2 px-3 py-2 hover:bg-surface-2"><FileText size={15} /> My profile and letters</Link>}
          <Link role="menuitem" href="/start" className="flex items-center gap-2 px-3 py-2 hover:bg-surface-2"><UserRound size={15} /> All organisations</Link>
          {platform && <Link role="menuitem" href="/platform" className="flex items-center gap-2 px-3 py-2 hover:bg-surface-2"><span className="size-[15px] grid place-items-center text-[10px] font-bold text-accent">OX</span> Platform administration</Link>}
          <button role="menuitem" className={cx("w-full flex items-center gap-2 px-3 py-2 hover:bg-surface-2 text-left text-danger")}
            onClick={async () => { await authClient.signOut(); router.replace("/sign-in"); router.refresh(); }}><LogOut size={15} /> Sign out</button>
        </div>
      )}
    </div>
  );
}
