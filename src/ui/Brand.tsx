// OceanX Procure brand mark: a wave over a checkmark, on an ocean gradient.
import { useId } from "react";

export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse"><stop stopColor="#2f7bff" /><stop offset="1" stopColor="#11b5a8" /></linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#g${id})`} />
      <path d="M6 13.5c2.2-2.2 4.4-2.2 6.6 0s4.4 2.2 6.6 0 4.4-2.2 6.8 0" stroke="#fff" strokeOpacity=".55" strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d="M9.5 19.5l4.2 4.2 8.8-8.8" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BrandLockup({ light = false, sub }: { light?: boolean; sub?: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark size={32} />
      <span className="leading-tight">
        <span className={`block font-semibold tracking-tight text-[15px] ${light ? "text-white" : "text-ink"}`}>OceanX <span className={light ? "text-[#7fd9d1]" : "text-teal"}>Procure</span></span>
        {sub && <span className={`block text-[10.5px] uppercase tracking-[.12em] ${light ? "text-white/55" : "text-ink-3"}`}>{sub}</span>}
      </span>
    </span>
  );
}
