"use client";
// Launch animation, once per app session: the mark rises in, its check draws, a wave sweeps across,
// the name appears, then everything fades into the app. Tap to skip. Pure CSS (see .splash in
// globals.css); the inline script hides it straight away if it already ran in this session, and it is
// skipped for people who ask for reduced motion.
import { useEffect, useState } from "react";

const KEY = "oxhr-splash";
export function Splash() {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    try { sessionStorage.setItem(KEY, "1"); } catch {}
    const t = setTimeout(() => setGone(true), 2100);
    return () => clearTimeout(t);
  }, []);
  if (gone) return null;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: `try{if(sessionStorage.getItem("${KEY}")||matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("no-splash")}catch(e){}` }} />
      <div className="splash" aria-hidden="true" onClick={() => setGone(true)}>
        <div className="splash-glow" />
        <div className="splash-center">
          <div className="splash-mark">
            <span className="splash-ring" />
            <svg viewBox="0 0 32 32" width="88" height="88">
              <defs><linearGradient id="splash-g" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse"><stop stopColor="#2f7bff" /><stop offset="1" stopColor="#11b5a8" /></linearGradient></defs>
              <rect width="32" height="32" rx="9" fill="url(#splash-g)" />
              <path className="splash-wave-line" d="M6 13.5c2.2-2.2 4.4-2.2 6.6 0s4.4 2.2 6.6 0 4.4-2.2 6.8 0" stroke="#fff" strokeOpacity=".6" strokeWidth="2" fill="none" strokeLinecap="round" />
              <path className="splash-check" d="M9.5 19.5l4.2 4.2 8.8-8.8" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="splash-name">OceanX <span>HR</span></div>
          <div className="splash-tag">Your People. In Good Hands.</div>
        </div>
        <svg className="splash-waves" viewBox="0 0 1440 220" preserveAspectRatio="none">
          <path d="M0 120 C 240 60 480 60 720 120 S 1200 180 1440 120 V220 H0Z" fill="#11b5a8" fillOpacity=".18" />
          <path d="M0 150 C 240 100 480 110 720 150 S 1200 200 1440 150 V220 H0Z" fill="#2f7bff" fillOpacity=".22" />
        </svg>
      </div>
    </>
  );
}
