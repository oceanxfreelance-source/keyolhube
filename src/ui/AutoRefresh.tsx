"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-render the server page at the start of every period (used by the office QR screen). */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const tick = () => { const ms = seconds * 1000; t = setTimeout(() => { router.refresh(); tick(); }, ms - (Date.now() % ms) + 300); };
    tick();
    return () => clearTimeout(t);
  }, [router, seconds]);
  return null;
}
