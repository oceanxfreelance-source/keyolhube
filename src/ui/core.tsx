// Shared presentational components (server-safe). See docs/DESIGN_SYSTEM.md.
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";

export function cx(...c: (string | false | null | undefined)[]) { return c.filter(Boolean).join(" "); }

export function PageHeader({ title, description, crumbs = [], actions }: { title: string; description?: string; crumbs?: { label: string; href?: string }[]; actions?: ReactNode }) {
  return (
    // On phones the app bar already names a top-level screen, so its title, breadcrumb and description are hidden there.
    <div className={cx("mb-7 animate-in", crumbs.length <= 2 && "max-md:mb-4 max-md:[&:not(:has(.ph-actions>*))]:hidden")}>
      {crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="max-md:hidden flex items-center gap-1 text-[12.5px] text-ink-3 mb-2">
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
          <h1 className={cx("text-[25px] max-md:text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink", crumbs.length <= 2 && "max-md:hidden")}>{title}</h1>
          {description && <p className="max-md:hidden text-ink-2 mt-1.5 max-w-3xl text-[14px]">{description}</p>}
        </div>
        {actions && <div className="ph-actions flex items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** Section heading used on the phone-style screens: accent bar, title, optional count and link. */
export function SectionHead({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 mb-2.5 px-0.5">
      <span aria-hidden className="h-4 w-[3px] rounded-full bg-accent" />
      <h2 className="text-[15px] font-semibold tracking-[-0.01em] flex-1">{title}</h2>
      {count != null && <span className="min-w-6 h-6 px-2 rounded-full bg-accent-soft text-accent text-[12px] font-semibold grid place-items-center num">{count}</span>}
      {action}
    </div>
  );
}

export function Card({ title, description, actions, children, className, pad = true }: { title?: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx("card", className)}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4 pb-3.5 border-b border-line">
          <div>
            {title && <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>}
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
  blue: "bg-info-soft text-info border-[color-mix(in_srgb,var(--info)_18%,transparent)]",
  green: "bg-success-soft text-success border-[color-mix(in_srgb,var(--success)_18%,transparent)]",
  amber: "bg-warning-soft text-warning border-[color-mix(in_srgb,var(--warning)_20%,transparent)]",
  red: "bg-danger-soft text-danger border-[color-mix(in_srgb,var(--danger)_18%,transparent)]",
  navy: "bg-surface text-ink border-line-strong",
} as const;
const DOT: Record<string, string> = { neutral: "bg-ink-3", blue: "bg-info", green: "bg-success", amber: "bg-warning", red: "bg-danger", navy: "bg-accent" };
export type Tone = keyof typeof TONES;
/** Capitalises the first letter so raw status words read as labels. */
const sentence = (s: string) => s.replace(/_/g, " ").replace(/^\p{Ll}/u, (c) => c.toUpperCase());

export function Badge({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return <span title={title} className={cx("inline-flex items-center gap-1.5 h-[23px] px-2.5 rounded-full border text-[11.5px] font-semibold whitespace-nowrap", TONES[tone])}><span className={cx("size-1.5 rounded-full shrink-0", DOT[tone])} aria-hidden="true" />{typeof children === "string" ? sentence(children) : children}</span>;
}

/** One mapping from status to colour across the product. */
const STATUS_TONE: Record<string, Tone> = {
  active: "green", approved: "green", paid: "green", trial: "blue", invited: "blue", submitted: "blue",
  suspended: "red", rejected: "red", overdue: "red", cancelled: "neutral", expired: "neutral", draft: "neutral", past_due: "amber", pending: "amber",
  awaiting_approval: "amber", changes_requested: "amber", in_procurement: "blue", sent_to_procurement: "blue", completed: "green", open: "green", closed: "neutral",
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{label ?? status.replace(/_/g, " ")}</Badge>;
}

const STAT_TONE = { blue: "bg-accent-soft text-accent", teal: "bg-teal-soft text-teal", violet: "bg-violet-soft text-violet", amber: "bg-warning-soft text-warning", green: "bg-success-soft text-success", red: "bg-danger-soft text-danger" } as const;
export function StatCard({ label, value, hint, href, icon: Icon, tone = "blue" }: { label: string; value: ReactNode; hint?: string; href?: string; icon?: LucideIcon; tone?: keyof typeof STAT_TONE }) {
  const body = (
    <div className={cx("card p-5 h-full rise", href && "card-hover press")}>
      <div className="flex items-start justify-between gap-3">
        <div className="text-[12.5px] font-medium text-ink-2">{label}</div>
        {Icon && <span className={cx("size-9 rounded-[10px] grid place-items-center shrink-0", STAT_TONE[tone])}><Icon size={18} strokeWidth={2} /></span>}
      </div>
      <div className="text-[clamp(20px,1.75vw,28px)] leading-tight font-semibold tracking-[-0.02em] num mt-2 text-ink [overflow-wrap:anywhere]">{value}</div>
      {hint && <div className="text-[12.5px] text-ink-3 mt-2">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block h-full">{body}</Link> : body;
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-12 px-6">
      {icon && <div className="size-12 rounded-2xl bg-gradient-to-br from-accent-soft to-teal-soft text-accent grid place-items-center mb-3.5 ring-1 ring-line">{icon}</div>}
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
    <div className={cx("rounded-[10px] px-4 py-3 text-[13px] border border-current/15", t)} role={tone === "red" ? "alert" : "status"}>
      {title && <div className="font-semibold mb-0.5">{title}</div>}
      <div className="text-ink-2 [&_strong]:text-ink">{children}</div>
    </div>
  );
}

export function Avatar({ name, size = 28, src }: { name: string; size?: number; src?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img src={src} alt="" width={size} height={size} className="rounded-full object-cover shrink-0 bg-surface-2" style={{ width: size, height: size }} />;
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
