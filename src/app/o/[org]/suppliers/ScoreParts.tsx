import { Star } from "lucide-react";
import type { Grade, Measure } from "@/modules/suppliers/score";
import { cx } from "@/ui/core";

const GRADE: Record<Grade, { cls: string; label: string; bar: string }> = {
  A: { cls: "bg-success-soft text-success border-success/30", label: "Excellent", bar: "bg-success" },
  B: { cls: "bg-accent-soft text-accent border-accent/30", label: "Good", bar: "bg-accent" },
  C: { cls: "bg-warning-soft text-warning border-warning/30", label: "Needs attention", bar: "bg-warning" },
  D: { cls: "bg-danger-soft text-danger border-danger/30", label: "Poor", bar: "bg-danger" },
};
export const gradeLabel = (g: Grade) => GRADE[g].label;

export function GradeBadge({ grade, score, size = "sm" }: { grade: Grade | null; score: number | null; size?: "sm" | "lg" }) {
  if (!grade || score == null) return <span className="text-[12px] text-ink-3" title="Fewer than 3 recorded deliveries, invoices, quotes or ratings">Not enough data</span>;
  return (
    <span className="inline-flex items-center gap-2" title={`${score} out of 100 · ${GRADE[grade].label}`}>
      <span className={cx("grid place-items-center rounded-lg border font-bold", GRADE[grade].cls, size === "lg" ? "size-14 text-[26px]" : "size-7 text-[13px]")}>{grade}</span>
      <span className={cx("num font-semibold", size === "lg" ? "text-[30px] tracking-tight" : "text-[13.5px]")}>{score}<span className="text-ink-3 font-normal text-[0.6em]">/100</span></span>
    </span>
  );
}

export function Pct({ rate, sample }: { rate: number | null; sample?: number }) {
  if (rate == null) return <span className="text-ink-3">—</span>;
  const v = Math.round(rate * 100);
  return <span className={cx("num", v >= 85 ? "text-success" : v >= 70 ? "" : v >= 55 ? "text-warning" : "text-danger")} title={sample != null ? `Based on ${sample}` : undefined}>{v}%</span>;
}

export function Stars({ value, size = 13 }: { value: number | null; size?: number }) {
  if (value == null) return <span className="text-ink-3">—</span>;
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value.toFixed(1)} out of 5 stars`} title={`${value.toFixed(1)} / 5`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={size} className={i <= Math.round(value) ? "fill-warning text-warning" : "text-line-strong"} aria-hidden="true" />)}
    </span>
  );
}

const SAMPLE_WORD: Record<string, string> = { onTime: "orders due", quality: "lines delivered", invoices: "invoices", price: "compared quotes", response: "quote requests", ratings: "ratings" };
export function MeasureBars({ measures, help }: { measures: Measure[]; help: Record<string, string> }) {
  return (
    <ul className="space-y-3.5">
      {measures.map((m) => {
        const v = m.rate == null ? null : Math.round(m.rate * 100);
        const bar = v == null ? "" : v >= 85 ? "bg-success" : v >= 70 ? "bg-accent" : v >= 55 ? "bg-warning" : "bg-danger";
        return (
          <li key={m.key}>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="font-medium" title={help[m.key]}>{m.label} <span className="text-ink-3 font-normal text-[11.5px]">· weight {m.weight}</span></span>
              <span className="num font-semibold">{v == null ? <span className="text-ink-3 font-normal">No data</span> : `${v}%`}</span>
            </div>
            <div className="mt-1.5 h-2 rounded-full bg-line overflow-hidden" aria-hidden="true">{v != null && <div className={cx("h-full rounded-full", bar)} style={{ width: `${Math.max(2, v)}%` }} />}</div>
            <div className="mt-1 text-[11.5px] text-ink-3">{help[m.key]}{m.sample ? ` · ${m.sample} ${SAMPLE_WORD[m.key]}` : ""}</div>
          </li>
        );
      })}
    </ul>
  );
}
