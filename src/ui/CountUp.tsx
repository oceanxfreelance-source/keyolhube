"use client";
// A number that counts up from zero when it first appears. Renders the final value on the server and
// for reduced motion, so it is always correct without JavaScript.
import { useEffect, useRef, useState } from "react";

export function CountUp({ value, decimals, duration = 1100, prefix = "", suffix = "", group = true, className }: { value: number; decimals?: number; duration?: number; prefix?: string; suffix?: string; group?: boolean; className?: string }) {
  const dp = decimals ?? Math.min(2, (String(value).split(".")[1] ?? "").length);
  const fmt = (v: number) => prefix + (group ? v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }) : v.toFixed(dp)) + suffix;
  const [shown, setShown] = useState(() => fmt(value));
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!Number.isFinite(value) || matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(fmt(value)); return; }
    let raf = 0, start = 0;
    const tick = (t: number) => { if (!start) start = t; const p = Math.min(1, (t - start) / duration), e = 1 - Math.pow(1 - p, 4); setShown(fmt(value * e)); if (p < 1) raf = requestAnimationFrame(tick); };
    setShown(fmt(0)); raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <span ref={ref} className={className} aria-label={fmt(value)}><span aria-hidden>{shown}</span></span>;
}
