// Small, dependency-free charts. One series each (so no legend), accessible names, hover titles, and the
// numbers are always also shown as text or in the table beside the chart.
import { fmt } from "@/lib/money";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Monthly columns (e.g. spend per month). Values are decimal strings. */
export function MonthColumns({ data, currency, label }: { data: { month: string; value: string }[]; currency: string; label: string }) {
  const max = Math.max(1, ...data.map((d) => Number(d.value)));
  const W = 600, H = 170, top = 14, bottom = 22, gap = 6, bw = (W - gap * (data.length - 1)) / data.length;
  const total = data.reduce((s, d) => s + Number(d.value), 0);
  if (total === 0) return <p className="text-[13px] text-ink-3">Nothing spent in the last 12 months yet.</p>;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${label}: ${data.map((d) => `${d.month} ${fmt(d.value)}`).join(", ")}`}>
        <line x1={0} x2={W} y1={H - bottom} y2={H - bottom} className="stroke-line" strokeWidth={1} />
        {data.map((d, i) => {
          const v = Number(d.value), h = v === 0 ? 0 : Math.max(2, ((H - top - bottom) * v) / max), x = i * (bw + gap), y = H - bottom - h, r = Math.min(4, bw / 2, h);
          const [yy, mm] = d.month.split("-");
          return (
            <g key={d.month} className="group">
              <title>{`${MON[Number(mm) - 1]} ${yy}: ${currency} ${fmt(d.value)}`}</title>
              <rect x={x} y={top} width={bw} height={H - top - bottom} fill="transparent" />
              {h > 0 && <path d={`M${x},${H - bottom} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${H - bottom} Z`} className="fill-accent group-hover:fill-accent-hover" />}
              <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="fill-ink-3" fontSize={10}>{MON[Number(mm) - 1]}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="text-[12px] text-ink-3 mt-1">{currency} {fmt(String(total.toFixed(2)))} in the last 12 months. Hover a month for its amount.</figcaption>
    </figure>
  );
}

/** Horizontal bars with the label and value as text: readable without colour. */
export function BarList({ rows, currency, count }: { rows: { label: string; value: string }[]; currency: string; count?: boolean }) {
  const show = (v: string) => (count ? String(Number(v)) : fmt(v));
  const max = Math.max(1, ...rows.map((r) => Number(r.value)));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="text-[13px]" title={`${r.label}: ${count ? show(r.value) : `${currency} ${fmt(r.value)}`}`}>
          <div className="flex justify-between gap-3 mb-1"><span className="truncate">{r.label}</span><span className="num text-ink-2 whitespace-nowrap">{show(r.value)}</span></div>
          <div className="h-2 rounded bg-surface-2"><div className="h-2 rounded bg-accent" style={{ width: `${Math.max(Number(r.value) > 0 ? 1 : 0, (Number(r.value) / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** Allocation split into spent / committed / available, as one bar with a text key. */
export function BudgetBar({ allocation, committed, spent, currency }: { allocation: string; committed: string; spent: string; currency: string }) {
  const a = Math.max(Number(allocation), 0.01), s = Math.max(0, Number(spent)), c = Math.max(0, Number(committed));
  const ps = Math.min(100, (s / a) * 100), pc = Math.min(100 - ps, (c / a) * 100);
  const over = s + c > Number(allocation);
  return (
    <div>
      <div className="flex h-3 rounded overflow-hidden bg-surface-2 gap-[2px]" role="img" aria-label={`Spent ${fmt(spent)}, committed ${fmt(committed)} of ${currency} ${fmt(allocation)}`}>
        {ps > 0 && <div className="bg-accent" style={{ width: `${ps}%` }} />}
        {pc > 0 && <div className="bg-info opacity-60" style={{ width: `${pc}%` }} />}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[12px] text-ink-2">
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-accent mr-1 align-middle" />Spent {fmt(spent)}</span>
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-info opacity-60 mr-1 align-middle" />Committed {fmt(committed)}</span>
        <span className={over ? "text-danger font-medium" : ""}>{over ? "Over-committed" : "Available"} {fmt(String((Number(allocation) - s - c).toFixed(2)))}</span>
      </div>
    </div>
  );
}
