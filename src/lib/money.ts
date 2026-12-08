// Exact decimal money arithmetic. Amounts travel as strings ("1234.50") and are computed with big.js;
// JavaScript floating-point numbers are never used for money.
import Big from "big.js";
import { z } from "zod";

Big.DP = 10;
Big.RM = Big.roundHalfUp;

export type Money = string;
export const m = (v: string | number | Big | null | undefined) => new Big(v == null || v === "" ? 0 : v);
export const add = (...vs: (string | Big | null | undefined)[]) => vs.reduce<Big>((a, v) => a.plus(m(v)), new Big(0)).toFixed(2);
export const sub = (a: string | Big, b: string | Big) => m(a).minus(m(b)).toFixed(2);
export const mul = (a: string | Big, b: string | Big) => m(a).times(m(b)).toFixed(2);
export const neg = (a: string | Big) => m(a).times(-1).toFixed(2);
export const cmp = (a: string | Big, b: string | Big) => m(a).cmp(m(b));
export const isZero = (a: string | Big) => m(a).eq(0);
export const min = (a: string, b: string) => (cmp(a, b) <= 0 ? m(a).toFixed(2) : m(b).toFixed(2));
export const max = (a: string, b: string) => (cmp(a, b) >= 0 ? m(a).toFixed(2) : m(b).toFixed(2));
export const pct = (part: string, whole: string) => (m(whole).eq(0) ? 0 : Number(m(part).div(m(whole)).times(100).toFixed(1)));

/** Format for display, e.g. "MVR 12,450.00". */
export function fmt(amount: string | Big | null | undefined, currency?: string) {
  const s = m(amount).toFixed(2);
  const [i, d] = s.replace("-", "").split(".");
  const grouped = i!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${s.startsWith("-") ? "−" : ""}${currency ? `${currency} ` : ""}${grouped}.${d}`;
}

/** A money input: digits with up to 2 decimals (commas allowed), returned normalised to 2 decimals. */
export const moneyInput = (label = "Amount", opts: { allowNegative?: boolean; allowZero?: boolean } = {}) =>
  z.string().trim().transform((v) => v.replace(/,/g, "")).refine((v) => (opts.allowNegative ? /^-?\d{1,15}(\.\d{1,2})?$/ : /^\d{1,15}(\.\d{1,2})?$/).test(v), { message: `${label}: enter a number with up to 2 decimals`, abort: true })
    .refine((v) => opts.allowZero || !m(v).eq(0), { message: `${label} cannot be zero`, abort: true }).transform((v) => m(v).toFixed(2));
export const quantityInput = (label = "Quantity") =>
  z.string().trim().transform((v) => v.replace(/,/g, "")).refine((v) => /^\d{1,12}(\.\d{1,3})?$/.test(v) && !m(v).eq(0), { message: `${label}: enter a positive number (up to 3 decimals)`, abort: true }).transform((v) => m(v).toFixed(3));
