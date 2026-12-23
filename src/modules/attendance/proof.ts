// Proof that someone is at the office when they check in or out.
// - Office network: the public internet address of the request must be one HR registered while at the
//   office. IPv4 addresses must match exactly; IPv6 addresses match on their /64 network, because each
//   phone on the same office network gets its own IPv6 address within it.
// - QR code: a code shown on an office screen changes every 30 seconds (a signed time window), so a
//   photo sent home stops working within about a minute. A printed code is optional and weaker; HR
//   can renew it, which makes old copies useless.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const QR_WINDOW_SECONDS = 30;
const QR_GRACE_WINDOWS = 2; // a code is accepted for up to ~90 seconds after it appeared

function expand6(ip: string): string[] | null {
  const [head, tail] = ip.split("::");
  if (ip.split("::").length > 2) return null;
  const h = head ? head.split(":") : [], t = tail !== undefined && tail !== "" ? tail.split(":") : [];
  const fill = ip.includes("::") ? 8 - h.length - t.length : 0;
  const parts = [...h, ...Array(Math.max(fill, 0)).fill("0"), ...t];
  if (parts.length !== 8 || parts.some((p) => !/^[0-9a-f]{1,4}$/i.test(p))) return null;
  return parts.map((p) => p.toLowerCase().padStart(4, "0"));
}
const isV4 = (ip: string) => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip);

/** The form an office network is stored in: an IPv4 address, or an IPv6 /64 prefix ("2001:0db8:0001:0002::/64"). */
export function networkKey(ip: string | null | undefined): string | null {
  if (!ip) return null;
  let v = ip.trim().toLowerCase();
  if (v.startsWith("::ffff:") && isV4(v.slice(7))) v = v.slice(7);
  if (isV4(v)) return v;
  const p = expand6(v.replace(/\/64$/, "").replace(/::$/, "::0"));
  return p ? `${p.slice(0, 4).join(":")}::/64` : null;
}
export const onOfficeNetwork = (ip: string | null | undefined, networks: { ip: string }[]) => {
  const k = networkKey(ip);
  return !!k && networks.some((n) => n.ip === k);
};

export const newQrSecret = () => randomBytes(32).toString("base64url");
const sign = (secret: string, msg: string) => createHmac("sha256", secret).update(msg).digest("base64url").slice(0, 22);
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const qrWindow = (at = Date.now()) => Math.floor(at / 1000 / QR_WINDOW_SECONDS);

/** The code for an office screen, valid for the current 30-second window. */
export const rotatingCode = (orgId: string, secret: string, at = Date.now()) => { const w = qrWindow(at); return `r.${w}.${sign(secret, `${orgId}:r:${w}`)}`; };
/** The code for a printed poster; changes only when HR renews it. */
export const printedCode = (orgId: string, secret: string, version: number) => `p.${version}.${sign(secret, `${orgId}:p:${version}`)}`;

export type QrCheck = { ok: true; kind: "rotating" | "printed" } | { ok: false; reason: string };
export function verifyCode(code: string | null | undefined, orgId: string, secret: string | null, opts: { allowPrinted: boolean; printedVersion: number }, at = Date.now()): QrCheck {
  if (!code || !secret) return { ok: false, reason: "Scan the QR code at the office." };
  const [kind, n, sig] = code.split(".");
  const num = Number(n);
  if (!sig || !Number.isInteger(num)) return { ok: false, reason: "This QR code is not valid. Scan the code at the office again." };
  if (kind === "r") {
    const now = qrWindow(at);
    if (num > now + 1 || num < now - QR_GRACE_WINDOWS) return { ok: false, reason: "This QR code has expired. Scan the code on the office screen again." };
    return same(sig, sign(secret, `${orgId}:r:${num}`)) ? { ok: true, kind: "rotating" } : { ok: false, reason: "This QR code is not valid for this organisation." };
  }
  if (kind === "p") {
    if (!opts.allowPrinted) return { ok: false, reason: "Printed QR codes are switched off. Scan the code on the office screen." };
    if (num !== opts.printedVersion) return { ok: false, reason: "This printed QR code has been replaced. Scan the new one." };
    return same(sig, sign(secret, `${orgId}:p:${num}`)) ? { ok: true, kind: "printed" } : { ok: false, reason: "This QR code is not valid for this organisation." };
  }
  return { ok: false, reason: "This QR code is not valid." };
}

// ---------------------------------------------------------------- in-app scanning
// The QR code holds only "OXHR:<code>", not a web link, so the phone's own camera app cannot use it.
// When a person opens the scanner inside OceanX HR, the server issues a scan pass for that person,
// valid for a short time. A QR check-in is accepted only with a valid pass, so a forwarded code,
// a link or a screenshot sent to someone at home does not work.
export const QR_PREFIX = "OXHR:";
export const SCAN_PASS_SECONDS = 120;
export const scanPass = (orgId: string, userId: string, secret: string, at = Date.now()) => { const t = Math.floor(at / 1000); return `s.${t}.${sign(secret, `${orgId}:scan:${userId}:${t}`)}`; };
export function verifyScanPass(pass: string | null | undefined, orgId: string, userId: string, secret: string | null, at = Date.now()): boolean {
  if (!pass || !secret) return false;
  const m = /^s\.(\d{1,12})\.([A-Za-z0-9_-]{22})$/.exec(pass);
  if (!m) return false;
  const t = Number(m[1]), now = Math.floor(at / 1000);
  if (t > now + 5 || now - t > SCAN_PASS_SECONDS) return false;
  const want = Buffer.from(sign(secret, `${orgId}:scan:${userId}:${t}`)), got = Buffer.from(m[2]!);
  return want.length === got.length && timingSafeEqual(want, got);
}
/** Reads the code out of a scanned QR payload, or null if it is not an OceanX HR office code. */
export const codeFromQr = (text: string) => (text.startsWith(QR_PREFIX) ? text.slice(QR_PREFIX.length).trim() : null);
