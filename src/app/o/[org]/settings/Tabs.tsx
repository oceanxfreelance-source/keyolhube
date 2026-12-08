"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/ui/core";

export function SettingsTabs({ base, tabs }: { base: string; tabs: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <div className="flex gap-1 border-b border-line mb-6 overflow-x-auto" role="tablist">
      {tabs.map((t) => {
        const href = `${base}${t.href}`, active = path === href;
        return <Link key={t.href} href={href} role="tab" aria-selected={active} className={cx("px-3.5 h-10 inline-flex items-center text-[13.5px] font-medium border-b-2 -mb-px whitespace-nowrap", active ? "border-accent text-ink" : "border-transparent text-ink-2 hover:text-ink")}>{t.label}</Link>;
      })}
    </div>
  );
}
