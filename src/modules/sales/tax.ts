// Line and document totals for sales documents. Exact decimals only (big.js); every line is rounded
// to 2 decimals and the document totals are the sum of the rounded lines, as printed.
import { m } from "@/lib/money";

export type LineInput = { quantity: string; unitPrice: string; discountPct: string; taxRate: string };

export function lineTotals(l: LineInput) {
  const gross = m(l.quantity).times(m(l.unitPrice));
  const net = gross.minus(gross.times(m(l.discountPct)).div(100)).round(2);
  const tax = net.times(m(l.taxRate)).div(100).round(2);
  return { net: net.toFixed(2), tax: tax.toFixed(2) };
}

export function docTotals(lines: { net: string; tax: string }[]) {
  const subtotal = lines.reduce((s, l) => s.plus(m(l.net)), m(0));
  const taxTotal = lines.reduce((s, l) => s.plus(m(l.tax)), m(0));
  return { subtotal: subtotal.toFixed(2), taxTotal: taxTotal.toFixed(2), total: subtotal.plus(taxTotal).toFixed(2) };
}

/** Tax per rate, for the tax summary on invoices and the GST return figures. */
export function taxSummary(lines: { taxCode: string; taxRate: string; net: string; tax: string }[]) {
  const map = new Map<string, { taxCode: string; taxRate: string; net: string; tax: string }>();
  for (const l of lines) {
    const k = `${l.taxCode}|${m(l.taxRate).toFixed(3)}`;
    const cur = map.get(k);
    map.set(k, cur ? { ...cur, net: m(cur.net).plus(m(l.net)).toFixed(2), tax: m(cur.tax).plus(m(l.tax)).toFixed(2) } : { taxCode: l.taxCode, taxRate: m(l.taxRate).toFixed(3), net: m(l.net).toFixed(2), tax: m(l.tax).toFixed(2) });
  }
  return [...map.values()].sort((a, b) => m(b.taxRate).cmp(m(a.taxRate)));
}

/** Days overdue → ageing bucket. */
export type Bucket = "current" | "d1_30" | "d31_60" | "d61_90" | "d90_plus";
export function bucketFor(dueDate: string | null, issueDate: string, asOf: string): Bucket {
  const due = dueDate ?? issueDate;
  const days = Math.floor((Date.parse(asOf) - Date.parse(due)) / 86_400_000);
  if (days <= 0) return "current";
  if (days <= 30) return "d1_30";
  if (days <= 60) return "d31_60";
  if (days <= 90) return "d61_90";
  return "d90_plus";
}
export const BUCKET_LABEL: Record<Bucket, string> = { current: "Not yet due", d1_30: "1–30 days", d31_60: "31–60 days", d61_90: "61–90 days", d90_plus: "Over 90 days" };
