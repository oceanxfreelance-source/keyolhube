// Supplier register. Bank details are encrypted at rest and only decrypted for people with suppliers.bank_details.
import { and, asc, eq, ilike, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant } from "@/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { seal, unseal } from "@/lib/sealed";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requirePermission, requireWrite } from "@/modules/access/guards";

const optEmail = z.union([z.literal(""), z.email("Enter a valid email")]).optional().transform((v) => v || null);
export const supplierSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,29}$/, "Use letters, numbers, - or _ (up to 30)"),
  name: text(2, 200, "Name"),
  legalName: optionalText(200), registrationNo: optionalText(80), taxNo: optionalText(80), category: optionalText(80),
  contactPerson: optionalText(120), email: optEmail, phone: optionalText(40), address: optionalText(500),
  country: z.union([z.literal(""), z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "2-letter code")]).optional().transform((v) => v || null),
  paymentTerms: optionalText(120), notes: optionalText(2000),
});
const bankSchema = z.object({ bankName: text(2, 120, "Bank name"), accountName: text(2, 160, "Account name"), accountNumber: z.string().trim().regex(/^[A-Za-z0-9 -]{4,40}$/, "Enter a valid account number"), swift: optionalText(20) });
export type BankDetails = z.infer<typeof bankSchema>;

type Row = typeof schema.suppliers.$inferSelect;
/** Never return ciphertext; the hint (last 4 digits) is enough for most people. */
function strip(r: Row) { const { bankDetailsEnc, ...rest } = r; return { ...rest, hasBankDetails: !!bankDetailsEnc }; }

export async function listSuppliers(ctx: OrgContext, f: { q?: string; status?: string } = {}) {
  requireFeature(ctx, "suppliers"); requirePermission(ctx, "suppliers.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const c: SQL[] = [];
    if (f.q) c.push(or(ilike(schema.suppliers.name, `%${f.q}%`), ilike(schema.suppliers.code, `%${f.q}%`), ilike(schema.suppliers.category, `%${f.q}%`))!);
    if (f.status) c.push(eq(schema.suppliers.status, f.status as Row["status"]));
    return (await tx.select().from(schema.suppliers).where(c.length ? and(...c) : undefined).orderBy(asc(schema.suppliers.name))).map(strip);
  });
}

export async function getSupplier(ctx: OrgContext, id: string) {
  requireFeature(ctx, "suppliers"); requirePermission(ctx, "suppliers.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [s] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, parse(uuid, id)));
    if (!s) throw new NotFoundError("Supplier not found.");
    const quotes = await tx.select({ q: schema.quotations, rfq: schema.rfqs.number, rfqId: schema.rfqs.id }).from(schema.quotations).innerJoin(schema.rfqs, eq(schema.rfqs.id, schema.quotations.rfqId))
      .where(eq(schema.quotations.supplierId, s.id)).orderBy(asc(schema.quotations.quoteDate));
    return { supplier: strip(s), quotes };
  });
}

/** Decrypt bank details. Only for suppliers.bank_details, and every view is audited. */
export async function revealBankDetails(ctx: OrgContext, id: string): Promise<BankDetails | null> {
  requirePermission(ctx, "suppliers.bank_details");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [s] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, parse(uuid, id)));
    if (!s) throw new NotFoundError();
    if (!s.bankDetailsEnc) return null;
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "supplier.bank_details_viewed", subjectType: "supplier", subjectId: s.id, ...ctx.request });
    return JSON.parse(unseal(s.bankDetailsEnc)) as BankDetails;
  });
}

export async function saveSupplier(ctx: OrgContext, id: string | null, input: unknown) {
  requireFeature(ctx, "suppliers"); requireWrite(ctx, "suppliers.manage");
  const d = parse(supplierSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const dup = await tx.select({ id: schema.suppliers.id }).from(schema.suppliers).where(eq(schema.suppliers.code, d.code));
    if (dup.some((x) => x.id !== id)) throw new ValidationError("Another supplier already uses this code.", { code: "Already used" });
    if (id) {
      const [cur] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError();
      await tx.update(schema.suppliers).set({ ...d, updatedAt: new Date() }).where(eq(schema.suppliers.id, cur.id));
      const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
      for (const k of Object.keys(d) as (keyof typeof d)[]) if ((cur[k] ?? null) !== d[k]) { before[k] = cur[k]; after[k] = d[k]; }
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "supplier.updated", subjectType: "supplier", subjectId: cur.id, before, after, ...ctx.request });
      return cur.id;
    }
    const [s] = await tx.insert(schema.suppliers).values({ ...d, orgId: ctx.org.id, createdBy: ctx.user.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "supplier.created", subjectType: "supplier", subjectId: s!.id, after: { code: d.code, name: d.name }, ...ctx.request });
    return s!.id;
  });
}

export async function setBankDetails(ctx: OrgContext, id: string, input: unknown) {
  requireWrite(ctx, "suppliers.bank_details");
  const d = parse(bankSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [s] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, parse(uuid, id)));
    if (!s) throw new NotFoundError();
    const digits = d.accountNumber.replace(/\W/g, "");
    await tx.update(schema.suppliers).set({ bankDetailsEnc: seal(JSON.stringify(d)), bankAccountHint: `••••${digits.slice(-4)}`, updatedAt: new Date() }).where(eq(schema.suppliers.id, s.id));
    // The audit trail records that details changed, never the numbers themselves.
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "supplier.bank_details_changed", subjectType: "supplier", subjectId: s.id, before: { account: s.bankAccountHint }, after: { bank: d.bankName, account: `••••${digits.slice(-4)}` }, ...ctx.request });
  });
}

export async function setSupplierStatus(ctx: OrgContext, id: string, status: Row["status"], reason: string) {
  requireWrite(ctx, "suppliers.manage");
  if (status !== "active" && reason.trim().length < 3) throw new ValidationError("Give a reason.", { reason: "Required" });
  if (!["active", "inactive", "blocked"].includes(status)) throw new ForbiddenError();
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [s] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, parse(uuid, id)));
    if (!s) throw new NotFoundError();
    await tx.update(schema.suppliers).set({ status, statusReason: status === "active" ? null : reason.trim(), updatedAt: new Date() }).where(eq(schema.suppliers.id, s.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "supplier.status_changed", subjectType: "supplier", subjectId: s.id, before: { status: s.status }, after: { status }, comment: reason || null, ...ctx.request });
  });
}
