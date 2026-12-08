// Shared presentational components (server-safe). See docs/DESIGN_SYSTEM.md.
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export function cx(...c: (string | false | null | undefined)[]) { return c.filter(Boolean).join(" "); }

export function PageHeader({ title, description, crumbs = [], actions }: { title: string; description?: string; crumbs?: { label: string; href?: string }[]; actions?: ReactNode }) {
  return (
    <div className="mb-6">
      {crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[12.5px] text-ink-3 mb-2">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {c.href ? <Link href={c.href} className="hover:text-ink">{c.label}</Link> : <span>{c.label}</span>}
              {i < crumbs.length - 1 && <ChevronRight size={13} />}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">{title}</h1>
          {description && <p className="text-ink-2 mt-1 max-w-3xl">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Card({ title, description, actions, children, className, pad = true }: { title?: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx("card", className)}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-line">
          <div>
            {title && <h2 className="text-[14.5px] font-semibold">{title}</h2>}
            {description && <p className="text-[12.5px] text-ink-3 mt-0.5">{description}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={pad ? "p-5" : ""}>{children}</div>
    </section>
  );
}

const TONES = {
  neutral: "bg-surface-2 text-ink-2 border-line",
  blue: "bg-info-soft text-info border-transparent",
  green: "bg-success-soft text-success border-transparent",
  amber: "bg-warning-soft text-warning border-transparent",
  red: "bg-danger-soft text-danger border-transparent",
  navy: "bg-transparent text-ink border-line-strong",
} as const;
export type Tone = keyof typeof TONES;
export function Badge({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return <span title={title} className={cx("inline-flex items-center gap-1 h-[22px] px-2 rounded-[5px] border text-[11.5px] font-semibold whitespace-nowrap", TONES[tone])}>{children}</span>;
}

/** One mapping from status to colour across the product. */
const STATUS_TONE: Record<string, Tone> = {
  active: "green", approved: "green", paid: "green", trial: "blue", invited: "blue", submitted: "blue",
  suspended: "red", rejected: "red", overdue: "red", cancelled: "neutral", expired: "neutral", draft: "neutral", past_due: "amber", pending: "amber",
  awaiting_approval: "amber", changes_requested: "amber", in_procurement: "blue", sent_to_procurement: "blue", completed: "green", open: "green", closed: "neutral",
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{label ?? status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())}</Badge>;
}

export function StatCard({ label, value, hint, href }: { label: string; value: ReactNode; hint?: string; href?: string }) {
  const body = (
    <div className="card p-4 h-full transition-colors hover:border-line-strong">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">{label}</div>
      <div className="text-[26px] font-semibold num mt-1 text-ink">{value}</div>
      {hint && <div className="text-[12.5px] text-ink-3 mt-0.5">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-12 px-6">
      {icon && <div className="size-11 rounded-full bg-surface-2 text-ink-3 grid place-items-center mb-3">{icon}</div>}
      <div className="font-semibold">{title}</div>
      {children && <div className="text-ink-2 text-[13px] mt-1 max-w-md">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <p className="text-[12px] text-danger mt-1" role="alert">{error}</p> : hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export function Notice({ tone = "blue", title, children }: { tone?: "blue" | "amber" | "red" | "green"; title?: string; children: ReactNode }) {
  const t = { blue: "bg-info-soft text-info", amber: "bg-warning-soft text-warning", red: "bg-danger-soft text-danger", green: "bg-success-soft text-success" }[tone];
  return (
    <div className={cx("rounded-md px-4 py-3 text-[13px]", t)} role={tone === "red" ? "alert" : "status"}>
      {title && <div className="font-semibold mb-0.5">{title}</div>}
      <div className="text-ink-2 [&_strong]:text-ink">{children}</div>
    </div>
  );
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return <span className="inline-grid place-items-center rounded-full bg-accent-soft text-accent font-semibold shrink-0" style={{ width: size, height: size, fontSize: size * 0.4 }}>{initials || "?"}</span>;
}

export function formatDateTime(d: Date | string, tz: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(d));
}
export function formatDate(d: Date | string, tz: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short", year: "numeric" }).format(new Date(d));
}

/** Budget usage bar: committed + spent against allocation, amber near the limit, red over it. */
export function UsageBar({ used, total, committed }: { used: number; total: number; committed?: number }) {
  const pctUsed = total > 0 ? (used / total) * 100 : used > 0 ? 100 : 0;
  const pctCommitted = total > 0 && committed ? (committed / total) * 100 : 0;
  const tone = pctUsed > 100 ? "bg-danger" : pctUsed >= 85 ? "bg-warning" : "bg-accent";
  return (
    <div className="w-full" title={`${pctUsed.toFixed(1)}% used`}>
      <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden flex">
        <div className={cx("h-full", tone)} style={{ width: `${Math.min(100, pctUsed - pctCommitted)}%` }} />
        {pctCommitted > 0 && <div className={cx("h-full opacity-45", tone)} style={{ width: `${Math.min(100 - Math.min(100, pctUsed - pctCommitted), pctCommitted)}%` }} />}
      </div>
      <div className="text-[11px] text-ink-3 mt-0.5 num">{pctUsed.toFixed(1)}%</div>
    </div>
  );
}

export function Money({ v, c, className }: { v: string | null | undefined; c?: string; className?: string }) {
  const n = Number(v ?? 0);
  const s = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));
  return <span className={cx("num whitespace-nowrap", n < 0 && "text-danger", className)}>{n < 0 ? "−" : ""}{c ? <span className="text-ink-3 text-[0.85em] mr-1">{c}</span> : null}{s}</span>;
}
