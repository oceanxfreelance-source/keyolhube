import { z } from "zod";
import { ValidationError } from "./errors";

/** Parse input with a Zod schema; on failure throw a ValidationError with per-field messages. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const k = issue.path.join(".") || "_";
    fields[k] ??= issue.message;
  }
  throw new ValidationError(Object.values(fields)[0] ?? "Please check the form.", fields);
}

/** FormData to a plain object (repeated keys become arrays). */
export function formToObject(fd: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v !== "string") continue;
    const cur = out[k];
    out[k] = cur === undefined ? v : Array.isArray(cur) ? [...cur, v] : [cur, v];
  }
  return out;
}

export const text = (min: number, max: number, label: string) =>
  z.string().trim().min(min, `${label} is required`).max(max, `${label} is too long`);
export const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
export const currencyCode = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code such as MVR or USD");
export const countryCode = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use a 2-letter country code such as MV");
export const timeZone = z.string().refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } }, "Unknown time zone");
export const uuid = z.uuid("Invalid id");
