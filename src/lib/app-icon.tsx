import { ImageResponse } from "next/og";

/** The app icon (the brand mark on the ocean background) as a PNG of the given size. */
export function appIcon(size: number) {
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", background: "linear-gradient(135deg, #2f7bff, #11b5a8)" }}>
        <svg width={size * 0.78} height={size * 0.78} viewBox="0 0 32 32">
          <path d="M6 13.5c2.2-2.2 4.4-2.2 6.6 0s4.4 2.2 6.6 0 4.4-2.2 6.8 0" stroke="#fff" strokeOpacity="0.6" strokeWidth="2" fill="none" strokeLinecap="round" />
          <path d="M9.5 19.5l4.2 4.2 8.8-8.8" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=86400" } },
  );
}
