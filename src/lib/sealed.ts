import "server-only";
// Encryption for sensitive fields at rest (employee bank details). AES-256-GCM.
// Key: DATA_ENCRYPTION_KEY (32 bytes, base64) if set; otherwise derived from BETTER_AUTH_SECRET with HKDF.
// Changing either secret makes previously stored values unreadable, so keep them stable.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

let cached: Buffer | null = null;
function key(): Buffer {
  if (cached) return cached;
  const explicit = process.env.DATA_ENCRYPTION_KEY;
  if (explicit) {
    const k = Buffer.from(explicit, "base64");
    if (k.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    return (cached = k);
  }
  const secret = process.env.BETTER_AUTH_SECRET ?? (process.env.NODE_ENV !== "production" ? "development-only-secret-not-for-production" : undefined);
  if (!secret) throw new Error("No encryption key configured");
  return (cached = Buffer.from(hkdfSync("sha256", secret, "oceanx-procure", "field-encryption-v1", 32)));
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${body.toString("base64url")}`;
}
export function unseal(sealed: string): string {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || body === undefined) throw new Error("Unrecognised encrypted value");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}
