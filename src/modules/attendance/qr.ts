import "server-only";
import { headers } from "next/headers";
import QRCode from "qrcode";

/** The public origin of this site, for links inside QR codes. */
export async function siteOrigin() {
  const env = process.env.BETTER_AUTH_URL;
  if (env && !env.includes("localhost")) return env.replace(/\/$/, "");
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}
export const scanUrl = (origin: string, slug: string, code: string) => `${origin}/o/${encodeURIComponent(slug)}/attendance/scan?k=${encodeURIComponent(code)}`;
export const qrSvg = (text: string) => QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#0b1b2e", light: "#ffffff" } });
