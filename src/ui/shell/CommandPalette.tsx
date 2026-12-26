"use client";
// Command bar: Ctrl/Cmd + K anywhere. Jump to a page, find an employee, or start a task.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CornerDownLeft, Search, User, Zap } from "lucide-react";

export type Command = { label: string; href: string; group: "Go to" | "Actions"; hint?: string; keywords?: string };
type Item = Command & { photo?: string | null };

export function CommandPalette({ base, slug, commands }: { base: string; slug: string; commands: Command[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<Item[]>([]);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const close = useCallback(() => { setOpen(false); setQ(""); setPeople([]); setActive(0); }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
      else if (e.key === "/" && !open && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) { e.preventDefault(); setOpen(true); }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey); window.addEventListener("open-command-palette", onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("open-command-palette", onOpen); };
  }, [open]);

  // Employee look-up, debounced.
  useEffect(() => {
    if (!open || q.trim().length < 2) { setPeople([]); return; }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/orgs/${slug}/quick-search?q=${encodeURIComponent(q.trim())}`, { signal: ctl.signal });
        const d = (await r.json()) as { employees?: { id: string; name: string; sub: string; photo: string | null }[] };
        setPeople((d.employees ?? []).map((e) => ({ label: e.name, hint: e.sub, href: `${base}/employees/${e.id}`, group: "Go to", photo: e.photo })));
      } catch { /* aborted */ }
    }, 160);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, open, slug, base]);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    const f = s ? commands.filter((c) => `${c.label} ${c.keywords ?? ""} ${c.hint ?? ""}`.toLowerCase().includes(s)) : commands;
    return f;
  }, [q, commands]);
  const sections = useMemo(() => {
    const out: { title: string; items: Item[] }[] = [];
    if (people.length) out.push({ title: "Employees", items: people });
    const acts = matches.filter((c) => c.group === "Actions"), pages = matches.filter((c) => c.group === "Go to");
    if (acts.length) out.push({ title: "Actions", items: acts });
    if (pages.length) out.push({ title: "Go to", items: pages });
    return out;
  }, [people, matches]);
  const flat = sections.flatMap((x) => x.items);
  useEffect(() => setActive(0), [q, people.length]);

  const go = (it?: Item) => {
    if (it) { router.push(it.href); close(); }
    else if (q.trim()) { router.push(`${base}/search?q=${encodeURIComponent(q.trim())}`); close(); }
  };
  if (!open) return null;
  let i = -1;
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh] bg-[#06162b]/45 backdrop-blur-[2px]" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-label="Command bar" className="w-full max-w-[620px] rounded-2xl bg-surface border border-line shadow-[0_24px_80px_-12px_rgba(6,22,43,0.45)] overflow-hidden animate-in">
        <div className="flex items-center gap-3 px-4 h-14 border-b border-line">
          <Search size={18} className="text-ink-3 shrink-0" />
          <input ref={input} autoFocus style={{ boxShadow: "none" }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search employees, pages and actions…" aria-label="Search"
            className="flex-1 bg-transparent outline-none focus-visible:shadow-none text-[15px] placeholder:text-ink-3"
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, flat.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); go(flat[active]); }
            }} />
          <kbd className="text-[11px] text-ink-3 border border-line rounded px-1.5 py-0.5">Esc</kbd>
        </div>
        <div className="max-h-[52vh] overflow-y-auto py-2" role="listbox">
          {sections.length === 0 && <div className="px-5 py-8 text-center text-[13px] text-ink-3">{q.trim().length >= 2 ? <>No matches. Press <b>Enter</b> to search everything.</> : "Type to search"}</div>}
          {sections.map((sec) => (
            <div key={sec.title} className="pb-1">
              <div className="px-5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">{sec.title}</div>
              {sec.items.map((it) => { i++; const idx = i, on = idx === active; return (
                <button key={it.href + it.label} role="option" aria-selected={on} onMouseEnter={() => setActive(idx)} onClick={() => go(it)}
                  className={`w-full flex items-center gap-3 px-5 py-2 text-left ${on ? "bg-accent-soft" : ""}`}>
                  <span className={`size-8 rounded-lg grid place-items-center shrink-0 overflow-hidden ${sec.title === "Actions" ? "bg-warning-soft text-warning" : sec.title === "Employees" ? "bg-surface-2 text-ink-2" : "bg-accent-soft text-accent"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {it.photo ? <img src={`/api/orgs/${slug}/files/${it.photo}`} alt="" className="size-8 object-cover" /> : sec.title === "Actions" ? <Zap size={15} /> : sec.title === "Employees" ? <User size={15} /> : <ArrowRight size={15} />}
                  </span>
                  <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-medium truncate">{it.label}</span>{it.hint && <span className="block text-[12px] text-ink-3 truncate">{it.hint}</span>}</span>
                  {on && <CornerDownLeft size={14} className="text-ink-3" />}
                </button>); })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 px-5 h-10 border-t border-line bg-surface-2 text-[11.5px] text-ink-3">
          <span><kbd className="font-sans">↑</kbd> <kbd className="font-sans">↓</kbd> to move</span><span><kbd className="font-sans">Enter</kbd> to open</span><span className="ml-auto">Ctrl K or / anywhere</span>
        </div>
      </div>
    </div>
  );
}
