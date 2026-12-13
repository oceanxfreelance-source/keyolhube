// Straight-line depreciation, calculated on demand from the asset record (nothing is stored, so
// there is nothing to drift). A month counts once it has fully passed since the acquisition date.
import { m } from "@/lib/money";

export type DepreciationInput = { cost: string; residualValue: string; depreciationMethod: "straight_line" | "none"; usefulLifeMonths: number | null; acquiredOn: string; disposedOn?: string | null };
export type Depreciation = { monthly: string; accumulated: string; netBookValue: string; monthsElapsed: number; lifeMonths: number | null; fullyDepreciatedOn: string | null; fullyDepreciated: boolean };

/** Whole months between two ISO dates (a month counts when its day-of-month has been reached). */
export function wholeMonths(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number) as [number, number, number];
  const [y2, m2, d2] = to.split("-").map(Number) as [number, number, number];
  const n = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  return Math.max(0, n);
}

export function addMonths(iso: string, months: number): string {
  const [y, mo, d] = iso.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, mo - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

export function depreciate(a: DepreciationInput, asOf: string): Depreciation {
  const cost = m(a.cost);
  if (a.depreciationMethod === "none" || !a.usefulLifeMonths) {
    return { monthly: "0.00", accumulated: "0.00", netBookValue: cost.toFixed(2), monthsElapsed: 0, lifeMonths: null, fullyDepreciatedOn: null, fullyDepreciated: false };
  }
  const life = a.usefulLifeMonths;
  const end = a.disposedOn && a.disposedOn < asOf ? a.disposedOn : asOf;
  const months = Math.min(life, end < a.acquiredOn ? 0 : wholeMonths(a.acquiredOn, end));
  const base = cost.minus(m(a.residualValue));
  const accumulated = months >= life ? base : base.times(months).div(life).round(2, 1);
  return {
    monthly: base.div(life).toFixed(2),
    accumulated: accumulated.toFixed(2),
    netBookValue: cost.minus(accumulated).toFixed(2),
    monthsElapsed: months,
    lifeMonths: life,
    fullyDepreciatedOn: addMonths(a.acquiredOn, life),
    fullyDepreciated: months >= life,
  };
}

/** Net book value at the end of each year of the asset's life (for the schedule on the asset page). */
export function schedule(a: DepreciationInput): { year: number; charge: string; closing: string }[] {
  if (a.depreciationMethod === "none" || !a.usefulLifeMonths) return [];
  const out: { year: number; charge: string; closing: string }[] = [];
  const startYear = Number(a.acquiredOn.slice(0, 4));
  const endYear = Number(addMonths(a.acquiredOn, a.usefulLifeMonths).slice(0, 4));
  let prev = m(a.cost);
  for (let y = startYear; y <= endYear && out.length < 60; y++) {
    const nbv = m(depreciate(a, `${y + 1}-01-01`).netBookValue);
    out.push({ year: y, charge: prev.minus(nbv).toFixed(2), closing: nbv.toFixed(2) });
    prev = nbv;
  }
  return out;
}
