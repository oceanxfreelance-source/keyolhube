// Sales: customers, products and services, quotes, tax invoices, credit notes and customer receipts.
// Companies, sole proprietorships and opted-in "other" organisations only; councils never see sales
// (also enforced in the database). Issued documents are frozen; corrections are credit notes or voids.
import { and, asc, desc, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import type { SalesKind, SalesStatus } from "@/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { cmp, m, moneyInput, quantityInput, sub } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requirePermission, requireWrite } from "@/modules/access/guards";
import { bucketFor, docTotals, lineTotals, type Bucket } from "./tax";

export const KIND_LABEL: Record<SalesKind, string> = { quote: "Quote", invoice: "Invoice", credit_note: "Credit note" };
export const SALES_STATUS_LABEL: Record<SalesStatus, string> = { draft: "Draft", sent: "Sent", accepted: "Accepted", declined: "Declined", invoiced: "Invoiced", issued: "Unpaid", partially_paid: "Part paid", paid: "Paid", void: "Void" };
export const METHOD_LABEL: Record<string, string> = { bank_transfer: "Bank transfer", cash: "Cash", cheque: "Cheque", card: "Card", other: "Other" };
const PREFIX: Record<SalesKind, string> = { quote: "QT", invoice: "SI", credit_note: "CN" };
const SEQ: Record<SalesKind, string> = { quote: "sales_quote", invoice: "sales_invoice", credit_note: "credit_note" };

function sales(ctx: OrgContext) {
  if (ctx.org.type === "council") throw new NotFoundError();
  requireFeature(ctx, "sales");
}
const view = (ctx: OrgContext) => { sales(ctx); requirePermission(ctx, "sales.view"); };
const write = (ctx: OrgContext, perm = "sales.manage") => { sales(ctx); requireWrite(ctx, perm); };

async function nextNumber(tx: Tx, key: string, prefix: string, year: number) {
  const n = Number(((await tx.execute(sql`select next_doc_number(${key}, ${year}) as n`)).rows[0] as { n: number }).n);
  return `${prefix}-${year}-${String(n).padStart(4, "0")}`;
}
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date").refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date");
const optDate = z.union([z.literal(""), isoDate]).optional().transform((v) => v || null);
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

// ------------------------------------------------------------------ tax settings
const taxRateSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{1,16}$/, "Letters, numbers or _ (up to 16)"),
  name: text(2, 80, "Name"),
  rate: z.string().trim().regex(/^\d{1,3}(\.\d{1,3})?$/, "Enter a percentage such as 8 or 17").refine((v) => m(v).lte(100), "At most 100"),
  kind: z.enum(["standard", "zero", "exempt"]),
  active: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()).optional().default(true),
});
const taxSettingsSchema = z.object({
  taxTin: optionalText(40),
  gstRegistered: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  invoiceFooter: optionalText(1000),
  defaultTaxRateId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
});

export const MALDIVES_TAX_RATES = [
  { code: "GST", name: "GST 8%", rate: "8.000", kind: "standard" as const, isDefault: true },
  { code: "TGST", name: "Tourism GST 17%", rate: "17.000", kind: "standard" as const, isDefault: false },
  { code: "ZERO", name: "Zero-rated", rate: "0.000", kind: "zero" as const, isDefault: false },
  { code: "EXEMPT", name: "Exempt", rate: "0.000", kind: "exempt" as const, isDefault: false },
];
/** New non-council organisations start with the current Maldives rates (editable). */
export async function seedTaxRates(tx: Tx, orgId: string) {
  await tx.insert(schema.taxRates).values(MALDIVES_TAX_RATES.map((r) => ({ orgId, ...r })));
}

export async function taxSettings(ctx: OrgContext) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [org] = await tx.select({ taxTin: schema.organisations.taxTin }).from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    const [st] = await tx.select({ gstRegistered: schema.organisationSettings.gstRegistered, invoiceFooter: schema.organisationSettings.invoiceFooter }).from(schema.organisationSettings);
    const rates = await tx.select().from(schema.taxRates).orderBy(desc(schema.taxRates.isDefault), desc(schema.taxRates.rate), asc(schema.taxRates.code));
    return { taxTin: org?.taxTin ?? null, gstRegistered: st?.gstRegistered ?? false, invoiceFooter: st?.invoiceFooter ?? null, rates };
  });
}

export async function saveTaxSettings(ctx: OrgContext, input: unknown) {
  sales(ctx); requireWrite(ctx, "settings.manage");
  const d = parse(taxSettingsSchema, input);
  if (d.gstRegistered && !d.taxTin) throw new ValidationError("Enter your TIN to register for GST.", { taxTin: "Required when GST registered" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [org] = await tx.select({ taxTin: schema.organisations.taxTin }).from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    const [st] = await tx.select().from(schema.organisationSettings);
    await tx.update(schema.organisations).set({ taxTin: d.taxTin }).where(eq(schema.organisations.id, ctx.org.id));
    await tx.update(schema.organisationSettings).set({ gstRegistered: d.gstRegistered, invoiceFooter: d.invoiceFooter, updatedAt: new Date() }).where(eq(schema.organisationSettings.orgId, ctx.org.id));
    if (d.defaultTaxRateId) {
      const [r] = await tx.select().from(schema.taxRates).where(eq(schema.taxRates.id, d.defaultTaxRateId));
      if (!r || !r.active) throw new ValidationError("Choose an active tax rate.", { defaultTaxRateId: "Not active" });
      await tx.update(schema.taxRates).set({ isDefault: false }).where(eq(schema.taxRates.isDefault, true));
      await tx.update(schema.taxRates).set({ isDefault: true }).where(eq(schema.taxRates.id, r.id));
    }
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "tax.settings_updated", subjectType: "organisation_settings", subjectId: ctx.org.id,
      before: { taxTin: org?.taxTin, gstRegistered: st?.gstRegistered }, after: { taxTin: d.taxTin, gstRegistered: d.gstRegistered, defaultTaxRateId: d.defaultTaxRateId }, ...ctx.request });
  });
}

export async function saveTaxRate(ctx: OrgContext, id: string | null, input: unknown) {
  sales(ctx); requireWrite(ctx, "settings.manage");
  const d = parse(taxRateSchema, input);
  if (d.kind !== "standard" && !m(d.rate).eq(0)) throw new ValidationError("Zero-rated and exempt rates must be 0%.", { rate: "Must be 0" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const dup = await tx.select({ id: schema.taxRates.id }).from(schema.taxRates).where(eq(schema.taxRates.code, d.code));
    if (dup.some((x) => x.id !== id)) throw new ValidationError("Another rate already uses this code.", { code: "Already used" });
    const values = { code: d.code, name: d.name, rate: m(d.rate).toFixed(3), kind: d.kind, active: d.active };
    if (id) {
      const [cur] = await tx.select().from(schema.taxRates).where(eq(schema.taxRates.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError();
      if (cur.isDefault && !d.active) throw new ValidationError("Choose another default rate before switching this one off.");
      // Existing documents keep the rate they were issued with (each line stores its own copy).
      await tx.update(schema.taxRates).set({ ...values, updatedAt: new Date() }).where(eq(schema.taxRates.id, cur.id));
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "tax.rate_updated", subjectType: "tax_rate", subjectId: cur.id, before: { code: cur.code, rate: cur.rate, active: cur.active }, after: values, ...ctx.request });
      return cur.id;
    }
    const [r] = await tx.insert(schema.taxRates).values({ orgId: ctx.org.id, ...values, active: true }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "tax.rate_created", subjectType: "tax_rate", subjectId: r!.id, after: values, ...ctx.request });
    return r!.id;
  });
}

// ------------------------------------------------------------------ customers
const optEmail = z.union([z.literal(""), z.email("Enter a valid email")]).optional().transform((v) => v || null);
const customerSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,29}$/, "Use letters, numbers, - or _ (up to 30)"),
  name: text(2, 200, "Name"),
  legalName: optionalText(200), tin: optionalText(40), contactPerson: optionalText(120), email: optEmail, phone: optionalText(40), address: optionalText(500),
  paymentTermsDays: z.coerce.number({ error: "Enter a number of days" }).int().min(0, "0 or more").max(365, "At most 365"),
  creditLimit: z.union([z.literal(""), moneyInput("Credit limit", { allowZero: true })]).optional().transform((v) => v || null),
  notes: optionalText(2000),
});

/** Outstanding balance per customer (issued invoices minus receipts and credits). */
async function balances(tx: Tx) {
  const rows = await tx.execute(sql`select customer_id, coalesce(sum(total - paid_amount - credited_amount), 0)::text as outstanding,
      coalesce(sum(case when coalesce(due_date, issue_date) < current_date then total - paid_amount - credited_amount else 0 end), 0)::text as overdue
    from sales_docs where kind = 'invoice' and status in ('issued', 'partially_paid') group by customer_id`);
  return new Map((rows.rows as { customer_id: string; outstanding: string; overdue: string }[]).map((r) => [r.customer_id, r]));
}

export async function listCustomers(ctx: OrgContext, f: { q?: string; active?: boolean } = {}) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const c: SQL[] = [];
    if (f.q) c.push(or(ilike(schema.customers.name, `%${f.q}%`), ilike(schema.customers.code, `%${f.q}%`), ilike(schema.customers.email, `%${f.q}%`))!);
    if (f.active !== undefined) c.push(eq(schema.customers.active, f.active));
    const rows = await tx.select().from(schema.customers).where(c.length ? and(...c) : undefined).orderBy(asc(schema.customers.name));
    const b = await balances(tx);
    return rows.map((r) => ({ ...r, outstanding: b.get(r.id)?.outstanding ?? "0", overdue: b.get(r.id)?.overdue ?? "0" }));
  });
}

export async function saveCustomer(ctx: OrgContext, id: string | null, input: unknown) {
  write(ctx);
  const d = parse(customerSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const dup = await tx.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.code, d.code));
    if (dup.some((x) => x.id !== id)) throw new ValidationError("Another customer already uses this code.", { code: "Already used" });
    if (id) {
      const [cur] = await tx.select().from(schema.customers).where(eq(schema.customers.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError();
      await tx.update(schema.customers).set({ ...d, updatedAt: new Date() }).where(eq(schema.customers.id, cur.id));
      const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
      for (const k of Object.keys(d) as (keyof typeof d)[]) if ((cur[k] ?? null) !== d[k]) { before[k] = cur[k]; after[k] = d[k]; }
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "customer.updated", subjectType: "customer", subjectId: cur.id, before, after, ...ctx.request });
      return cur.id;
    }
    const [r] = await tx.insert(schema.customers).values({ ...d, orgId: ctx.org.id, createdBy: ctx.user.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "customer.created", subjectType: "customer", subjectId: r!.id, after: { code: d.code, name: d.name }, ...ctx.request });
    return r!.id;
  });
}

export async function setCustomerActive(ctx: OrgContext, id: string, active: boolean) {
  write(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [c] = await tx.select().from(schema.customers).where(eq(schema.customers.id, parse(uuid, id)));
    if (!c) throw new NotFoundError();
    await tx.update(schema.customers).set({ active, updatedAt: new Date() }).where(eq(schema.customers.id, c.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: active ? "customer.reactivated" : "customer.deactivated", subjectType: "customer", subjectId: c.id, ...ctx.request });
  });
}

export async function getCustomer(ctx: OrgContext, id: string) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [c] = await tx.select().from(schema.customers).where(eq(schema.customers.id, parse(uuid, id)));
    if (!c) throw new NotFoundError("Customer not found.");
    const docs = await tx.select().from(schema.salesDocs).where(eq(schema.salesDocs.customerId, c.id)).orderBy(desc(schema.salesDocs.issueDate), desc(schema.salesDocs.createdAt));
    const b = (await balances(tx)).get(c.id);
    return { customer: c, docs, outstanding: b?.outstanding ?? "0", overdue: b?.overdue ?? "0" };
  });
}

/** Customer statement: opening balance, then every invoice, credit note and receipt in the period. */
export async function customerStatement(ctx: OrgContext, id: string, range: { from: string; to: string }) {
  view(ctx);
  const from = parse(isoDate, range.from), to = parse(isoDate, range.to);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [c] = await tx.select().from(schema.customers).where(eq(schema.customers.id, parse(uuid, id)));
    if (!c) throw new NotFoundError("Customer not found.");
    const rows = (await tx.execute(sql`
      select d.issue_date::text as date, case d.kind when 'invoice' then 'Invoice' else 'Credit note' end as type, d.number as ref,
             coalesce(d.reference, '') as detail, case d.kind when 'invoice' then d.total else -d.total end as amount, d.due_date::text as due
        from sales_docs d where d.customer_id = ${c.id} and d.kind in ('invoice', 'credit_note') and d.status not in ('draft', 'void')
      union all
      select r.received_on::text, 'Receipt', r.number, coalesce(r.reference, ''), -r.amount, null
        from customer_receipts r where r.customer_id = ${c.id} and r.voided_at is null
      order by 1, 2 desc, 3`)).rows as { date: string; type: string; ref: string; detail: string; amount: string; due: string | null }[];
    let opening = m(0);
    const lines: { date: string; type: string; ref: string; detail: string; debit: string; credit: string; balance: string; due: string | null }[] = [];
    let bal = m(0);
    for (const r of rows) {
      if (r.date < from) { opening = opening.plus(m(r.amount)); continue; }
      if (r.date > to) continue;
      if (!lines.length) bal = opening;
      bal = bal.plus(m(r.amount));
      const a = m(r.amount);
      lines.push({ date: r.date, type: r.type, ref: r.ref, detail: r.detail, debit: a.gt(0) ? a.toFixed(2) : "", credit: a.lt(0) ? a.abs().toFixed(2) : "", balance: bal.toFixed(2), due: r.due });
    }
    if (!lines.length) bal = opening;
    return { customer: c, from, to, opening: opening.toFixed(2), closing: bal.toFixed(2), lines };
  });
}

// ------------------------------------------------------------------ products and services
const productSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,29}$/, "Use letters, numbers, - or _ (up to 30)"),
  name: text(2, 200, "Name"),
  description: optionalText(1000),
  kind: z.enum(["product", "service"], { error: "Choose product or service" }),
  unit: text(1, 20, "Unit"),
  unitPrice: moneyInput("Price", { allowZero: true }),
  taxRateId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
  active: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()).optional().default(true),
});
export async function listProducts(ctx: OrgContext, f: { q?: string; activeOnly?: boolean } = {}) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const c: SQL[] = [];
    if (f.q) c.push(or(ilike(schema.products.name, `%${f.q}%`), ilike(schema.products.code, `%${f.q}%`))!);
    if (f.activeOnly) c.push(eq(schema.products.active, true));
    return tx.select({ p: schema.products, tax: schema.taxRates.name }).from(schema.products).leftJoin(schema.taxRates, eq(schema.taxRates.id, schema.products.taxRateId))
      .where(c.length ? and(...c) : undefined).orderBy(asc(schema.products.name));
  });
}
export async function getProduct(ctx: OrgContext, id: string) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [p] = await tx.select().from(schema.products).where(eq(schema.products.id, parse(uuid, id)));
    if (!p) throw new NotFoundError("Product not found.");
    return p;
  });
}
export async function saveProduct(ctx: OrgContext, id: string | null, input: unknown) {
  write(ctx);
  const d = parse(productSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const dup = await tx.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.code, d.code));
    if (dup.some((x) => x.id !== id)) throw new ValidationError("Another item already uses this code.", { code: "Already used" });
    if (d.taxRateId && !(await tx.select({ id: schema.taxRates.id }).from(schema.taxRates).where(eq(schema.taxRates.id, d.taxRateId))).length) throw new ValidationError("Unknown tax rate.", { taxRateId: "Unknown" });
    if (id) {
      const [cur] = await tx.select().from(schema.products).where(eq(schema.products.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError();
      await tx.update(schema.products).set({ ...d, updatedAt: new Date() }).where(eq(schema.products.id, cur.id));
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "product.updated", subjectType: "product", subjectId: cur.id, before: { price: cur.unitPrice, active: cur.active }, after: { price: d.unitPrice, active: d.active }, ...ctx.request });
      return cur.id;
    }
    const [p] = await tx.insert(schema.products).values({ ...d, active: true, orgId: ctx.org.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "product.created", subjectType: "product", subjectId: p!.id, after: { code: d.code, name: d.name, price: d.unitPrice }, ...ctx.request });
    return p!.id;
  });
}

// ------------------------------------------------------------------ quotes, invoices, credit notes
const lineSchema = z.object({
  productId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
  description: text(1, 500, "Description"),
  quantity: quantityInput(),
  unit: z.string().trim().max(20).optional().transform((v) => v || "each"),
  unitPrice: moneyInput("Unit price", { allowZero: true }),
  discountPct: z.union([z.literal(""), z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Discount: a percentage")]).optional()
    .transform((v) => (v ? m(v).toFixed(2) : "0.00")).refine((v) => m(v).lte(100), "Discount: at most 100%"),
  taxRateId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
});
const docSchema = z.object({
  customerId: uuid,
  issueDate: isoDate,
  dueDate: optDate,
  validUntil: optDate,
  reference: optionalText(80),
  notes: optionalText(2000),
  internalNotes: optionalText(2000),
  lines: z.array(lineSchema, { error: "Add at least one line" }).min(1, "Add at least one line").max(200),
});
export type SalesLineValue = { productId: string; description: string; quantity: string; unit: string; unitPrice: string; discountPct: string; taxRateId: string };
export type SalesDocValue = { customerId: string; issueDate: string; dueDate: string; validUntil: string; reference: string; notes: string; internalNotes: string; lines: SalesLineValue[] };

async function buildLines(tx: Tx, ctx: OrgContext, lines: z.infer<typeof lineSchema>[]) {
  const ids = [...new Set(lines.map((l) => l.taxRateId).filter((x): x is string => !!x))];
  const rates = ids.length ? await tx.select().from(schema.taxRates).where(inArray(schema.taxRates.id, ids)) : [];
  const [st] = await tx.select({ gst: schema.organisationSettings.gstRegistered }).from(schema.organisationSettings);
  const pids = [...new Set(lines.map((l) => l.productId).filter((x): x is string => !!x))];
  if (pids.length && (await tx.select({ id: schema.products.id }).from(schema.products).where(inArray(schema.products.id, pids))).length !== pids.length) throw new ValidationError("A line refers to an unknown product.");
  return lines.map((l, i) => {
    const r = l.taxRateId ? rates.find((x) => x.id === l.taxRateId) : null;
    if (l.taxRateId && !r) throw new ValidationError(`Line ${i + 1}: unknown tax rate.`);
    if (r && !r.active) throw new ValidationError(`Line ${i + 1}: the tax rate ${r.name} is switched off.`);
    if (r && m(r.rate).gt(0) && !st?.gst) throw new ValidationError(`Line ${i + 1}: you can only charge ${r.name} once you are GST registered (Settings → Tax).`);
    const taxRate = r ? r.rate : "0";
    const t = lineTotals({ quantity: l.quantity, unitPrice: l.unitPrice, discountPct: l.discountPct, taxRate });
    return { orgId: ctx.org.id, lineNo: i + 1, productId: l.productId, description: l.description, quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice, discountPct: l.discountPct, taxRateId: r?.id ?? null, taxCode: r?.code ?? "NONE", taxRate: m(taxRate).toFixed(3), ...t };
  });
}

async function loadCustomer(tx: Tx, id: string) {
  const [c] = await tx.select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!c) throw new ValidationError("Choose a customer.", { customerId: "Required" });
  return c;
}

export async function createDoc(ctx: OrgContext, kind: "quote" | "invoice", input: unknown) {
  write(ctx);
  const d = parse(docSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const c = await loadCustomer(tx, d.customerId);
    if (!c.active) throw new ValidationError("This customer is inactive.", { customerId: "Inactive" });
    const lines = await buildLines(tx, ctx, d.lines);
    const t = docTotals(lines);
    const number = kind === "quote" ? await nextNumber(tx, SEQ.quote, PREFIX.quote, Number(d.issueDate.slice(0, 4))) : null;
    const [doc] = await tx.insert(schema.salesDocs).values({
      orgId: ctx.org.id, kind, number, customerId: c.id, issueDate: d.issueDate,
      dueDate: kind === "invoice" ? d.dueDate ?? addDays(d.issueDate, c.paymentTermsDays) : null,
      validUntil: kind === "quote" ? d.validUntil ?? addDays(d.issueDate, 30) : null,
      currency: ctx.org.baseCurrency, subtotal: t.subtotal, taxTotal: t.taxTotal, paidAmount: "0", creditedAmount: "0",
      reference: d.reference, notes: d.notes, internalNotes: d.internalNotes, createdBy: ctx.user.id,
    }).returning();
    await tx.insert(schema.salesDocLines).values(lines.map((l) => ({ ...l, docId: doc!.id })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `${kind}.created`, subjectType: `sales_${kind}`, subjectId: doc!.id, after: { number, customer: c.code, total: t.total }, ...ctx.request });
    return doc!.id;
  });
}

async function lockDoc(tx: Tx, id: string) {
  const [d] = await tx.select().from(schema.salesDocs).where(eq(schema.salesDocs.id, parse(uuid, id))).for("update");
  if (!d) throw new NotFoundError("Document not found.");
  return d;
}

export async function updateDoc(ctx: OrgContext, id: string, input: unknown) {
  write(ctx);
  const d = parse(docSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const doc = await lockDoc(tx, id);
    if (doc.status !== "draft") throw new ConflictError("Only drafts can be changed.");
    const c = doc.kind === "credit_note" ? await loadCustomer(tx, doc.customerId) : await loadCustomer(tx, d.customerId);
    const lines = await buildLines(tx, ctx, d.lines);
    const t = docTotals(lines);
    await tx.delete(schema.salesDocLines).where(eq(schema.salesDocLines.docId, doc.id));
    await tx.insert(schema.salesDocLines).values(lines.map((l) => ({ ...l, docId: doc.id })));
    await tx.update(schema.salesDocs).set({
      customerId: c.id, issueDate: d.issueDate,
      dueDate: doc.kind === "invoice" ? d.dueDate ?? addDays(d.issueDate, c.paymentTermsDays) : null,
      validUntil: doc.kind === "quote" ? d.validUntil ?? addDays(d.issueDate, 30) : null,
      subtotal: t.subtotal, taxTotal: t.taxTotal, reference: d.reference, notes: d.notes, internalNotes: d.internalNotes, updatedAt: new Date(),
    }).where(eq(schema.salesDocs.id, doc.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `${doc.kind}.updated`, subjectType: `sales_${doc.kind}`, subjectId: doc.id, before: { total: m(doc.subtotal).plus(m(doc.taxTotal)).toFixed(2) }, after: { total: t.total }, ...ctx.request });
  });
}

export async function deleteDraft(ctx: OrgContext, id: string) {
  write(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const doc = await lockDoc(tx, id);
    if (doc.status !== "draft") throw new ConflictError("Only drafts can be deleted.");
    await tx.delete(schema.salesDocs).where(eq(schema.salesDocs.id, doc.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `${doc.kind}.draft_deleted`, subjectType: `sales_${doc.kind}`, subjectId: doc.id, before: { number: doc.number }, ...ctx.request });
    return doc.kind;
  });
}

/** Quote follow-up: sent → accepted / declined. */
export async function setQuoteStatus(ctx: OrgContext, id: string, to: "sent" | "accepted" | "declined") {
  write(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const q = await lockDoc(tx, id);
    if (q.kind !== "quote") throw new NotFoundError();
    const allowed: Record<string, string[]> = { sent: ["draft"], accepted: ["draft", "sent", "declined"], declined: ["draft", "sent", "accepted"] };
    if (!allowed[to]!.includes(q.status)) throw new ConflictError(`A ${SALES_STATUS_LABEL[q.status].toLowerCase()} quote cannot be marked ${to}.`);
    await tx.update(schema.salesDocs).set({ status: to, issuedBy: q.issuedBy ?? ctx.user.id, issuedAt: q.issuedAt ?? new Date(), updatedAt: new Date() }).where(eq(schema.salesDocs.id, q.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `quote.${to}`, subjectType: "sales_quote", subjectId: q.id, before: { status: q.status }, after: { status: to }, ...ctx.request });
  });
}

/** Turn a quote into a draft invoice with the same lines. */
export async function convertQuote(ctx: OrgContext, id: string, issueDate: string) {
  write(ctx);
  const day = parse(isoDate, issueDate);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const q = await lockDoc(tx, id);
    if (q.kind !== "quote") throw new NotFoundError();
    if (["invoiced", "declined"].includes(q.status)) throw new ConflictError(q.status === "invoiced" ? "This quote has already been invoiced." : "A declined quote cannot be invoiced.");
    const c = await loadCustomer(tx, q.customerId);
    const lines = await tx.select().from(schema.salesDocLines).where(eq(schema.salesDocLines.docId, q.id)).orderBy(asc(schema.salesDocLines.lineNo));
    const [inv] = await tx.insert(schema.salesDocs).values({
      orgId: ctx.org.id, kind: "invoice", customerId: q.customerId, issueDate: day, dueDate: addDays(day, c.paymentTermsDays), currency: q.currency,
      subtotal: q.subtotal, taxTotal: q.taxTotal, paidAmount: "0", creditedAmount: "0", sourceId: q.id, reference: q.reference, notes: q.notes, createdBy: ctx.user.id,
    }).returning();
    await tx.insert(schema.salesDocLines).values(lines.map(({ id: _id, docId: _d, ...l }) => ({ ...l, docId: inv!.id })));
    await tx.update(schema.salesDocs).set({ status: "invoiced", updatedAt: new Date() }).where(eq(schema.salesDocs.id, q.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "quote.invoiced", subjectType: "sales_quote", subjectId: q.id, after: { invoiceDraft: inv!.id }, ...ctx.request });
    return inv!.id;
  });
}

/** Draft credit note against an issued invoice, pre-filled with the invoice lines. */
export async function draftCreditNote(ctx: OrgContext, invoiceId: string) {
  write(ctx, "sales.issue");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const inv = await lockDoc(tx, invoiceId);
    if (inv.kind !== "invoice" || !["issued", "partially_paid", "paid"].includes(inv.status)) throw new ConflictError("Credit notes are raised against issued invoices.");
    const lines = await tx.select().from(schema.salesDocLines).where(eq(schema.salesDocLines.docId, inv.id)).orderBy(asc(schema.salesDocLines.lineNo));
    const [cn] = await tx.insert(schema.salesDocs).values({
      orgId: ctx.org.id, kind: "credit_note", customerId: inv.customerId, issueDate: new Date().toISOString().slice(0, 10), currency: inv.currency,
      subtotal: inv.subtotal, taxTotal: inv.taxTotal, paidAmount: "0", creditedAmount: "0", sourceId: inv.id, reference: inv.number, createdBy: ctx.user.id,
    }).returning();
    await tx.insert(schema.salesDocLines).values(lines.map(({ id: _id, docId: _d, ...l }) => ({ ...l, docId: cn!.id })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "credit_note.created", subjectType: "sales_credit_note", subjectId: cn!.id, after: { invoice: inv.number }, ...ctx.request });
    return cn!.id;
  });
}

/** Issue an invoice or credit note: it gets its permanent number and can no longer change. */
export async function issueDoc(ctx: OrgContext, id: string) {
  write(ctx, "sales.issue");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const d = await lockDoc(tx, id);
    if (d.kind === "quote") throw new ConflictError("Quotes are marked as sent, not issued.");
    if (d.status !== "draft") throw new ConflictError("Already issued.");
    const total = m(d.subtotal).plus(m(d.taxTotal));
    if (total.eq(0)) throw new ValidationError("The total cannot be zero.");
    const lines = await tx.select().from(schema.salesDocLines).where(eq(schema.salesDocLines.docId, d.id));
    if (!lines.length) throw new ValidationError("Add at least one line.");
    if (lines.some((l) => m(l.taxRate).gt(0))) {
      const [st] = await tx.select({ gst: schema.organisationSettings.gstRegistered }).from(schema.organisationSettings);
      if (!st?.gst) throw new ValidationError("This document charges GST but the business is not GST registered (Settings → Tax).");
    }
    if (d.kind === "credit_note") {
      const inv = await lockDoc(tx, d.sourceId!);
      const open = m(inv.subtotal).plus(m(inv.taxTotal)).minus(m(inv.paidAmount)).minus(m(inv.creditedAmount));
      if (!["issued", "partially_paid"].includes(inv.status) || total.gt(open))
        throw new ValidationError(`A credit note cannot be more than the invoice's unpaid balance (${inv.currency} ${open.toFixed(2)}). Refund paid amounts outside OceanX and void the receipt first.`);
      await tx.update(schema.salesDocs).set({ creditedAmount: m(inv.creditedAmount).plus(total).toFixed(2), updatedAt: new Date() }).where(eq(schema.salesDocs.id, inv.id));
    }
    const number = await nextNumber(tx, SEQ[d.kind], PREFIX[d.kind], Number(d.issueDate.slice(0, 4)));
    await tx.update(schema.salesDocs).set({ number, status: "issued", issuedBy: ctx.user.id, issuedAt: new Date(), updatedAt: new Date() }).where(eq(schema.salesDocs.id, d.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `${d.kind}.issued`, subjectType: `sales_${d.kind}`, subjectId: d.id, after: { number, total: total.toFixed(2), taxTotal: d.taxTotal }, ...ctx.request });
    return number;
  });
}

export async function voidDoc(ctx: OrgContext, id: string, reason: string) {
  write(ctx, "sales.issue");
  if (reason.trim().length < 5) throw new ValidationError("Give a reason (at least 5 characters).", { reason: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const d = await lockDoc(tx, id);
    if (d.kind === "quote" || !["issued", "partially_paid", "paid"].includes(d.status)) throw new ConflictError("Only issued invoices and credit notes can be voided.");
    if (d.kind === "invoice" && (m(d.paidAmount).gt(0) || m(d.creditedAmount).gt(0))) throw new ConflictError("This invoice has receipts or credit notes. Void those first, or issue a credit note instead.");
    if (d.kind === "credit_note") {
      const inv = await lockDoc(tx, d.sourceId!);
      await tx.update(schema.salesDocs).set({ creditedAmount: m(inv.creditedAmount).minus(m(d.subtotal).plus(m(d.taxTotal))).toFixed(2), updatedAt: new Date() }).where(eq(schema.salesDocs.id, inv.id));
    }
    await tx.update(schema.salesDocs).set({ status: "void", voidReason: reason.trim(), voidedBy: ctx.user.id, voidedAt: new Date(), updatedAt: new Date() }).where(eq(schema.salesDocs.id, d.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `${d.kind}.voided`, subjectType: `sales_${d.kind}`, subjectId: d.id, before: { status: d.status }, comment: reason.trim(), ...ctx.request });
  });
}

export async function listDocs(ctx: OrgContext, f: { kind: SalesKind; status?: string; q?: string; overdue?: boolean }) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const c: SQL[] = [eq(schema.salesDocs.kind, f.kind)];
    if (f.status === "open") c.push(inArray(schema.salesDocs.status, ["issued", "partially_paid"]));
    else if (f.status) c.push(eq(schema.salesDocs.status, f.status as SalesStatus));
    if (f.overdue) c.push(inArray(schema.salesDocs.status, ["issued", "partially_paid"]), sql`coalesce(${schema.salesDocs.dueDate}, ${schema.salesDocs.issueDate}) < current_date`);
    if (f.q) c.push(or(ilike(schema.salesDocs.number, `%${f.q}%`), ilike(schema.customers.name, `%${f.q}%`), ilike(schema.salesDocs.reference, `%${f.q}%`))!);
    const rows = await tx.select({ d: schema.salesDocs, customer: schema.customers.name }).from(schema.salesDocs).innerJoin(schema.customers, eq(schema.customers.id, schema.salesDocs.customerId))
      .where(and(...c)).orderBy(desc(schema.salesDocs.issueDate), desc(schema.salesDocs.createdAt)).limit(500);
    const totals = (await tx.execute(sql`select
        coalesce(sum(case when status in ('issued','partially_paid') then total - paid_amount - credited_amount end), 0)::text as outstanding,
        coalesce(sum(case when status in ('issued','partially_paid') and coalesce(due_date, issue_date) < current_date then total - paid_amount - credited_amount end), 0)::text as overdue,
        coalesce(sum(case when status not in ('draft','void') and issue_date >= date_trunc('month', current_date) then total end), 0)::text as this_month,
        count(*) filter (where status = 'draft')::int as drafts
      from sales_docs where kind = ${f.kind}`)).rows[0] as { outstanding: string; overdue: string; this_month: string; drafts: number };
    return { rows, totals };
  });
}

export async function getDoc(ctx: OrgContext, id: string) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [d] = await tx.select().from(schema.salesDocs).where(eq(schema.salesDocs.id, parse(uuid, id)));
    if (!d) throw new NotFoundError("Document not found.");
    const lines = await tx.select().from(schema.salesDocLines).where(eq(schema.salesDocLines.docId, d.id)).orderBy(asc(schema.salesDocLines.lineNo));
    const [customer] = await tx.select().from(schema.customers).where(eq(schema.customers.id, d.customerId));
    const receipts = d.kind === "invoice" ? await tx.select().from(schema.customerReceipts).where(eq(schema.customerReceipts.invoiceId, d.id)).orderBy(asc(schema.customerReceipts.receivedOn)) : [];
    const related = await tx.select({ id: schema.salesDocs.id, kind: schema.salesDocs.kind, number: schema.salesDocs.number, status: schema.salesDocs.status, total: schema.salesDocs.total })
      .from(schema.salesDocs).where(and(or(eq(schema.salesDocs.sourceId, d.id), d.sourceId ? eq(schema.salesDocs.id, d.sourceId) : sql`false`)!, ne(schema.salesDocs.id, d.id)));
    const userIds = [d.createdBy, d.issuedBy, d.voidedBy].filter((x): x is string => !!x);
    const people = userIds.length ? await tx.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, userIds)) : [];
    const name = (u: string | null) => people.find((p) => p.id === u)?.name ?? null;
    const outstanding = sub(d.total!, m(d.paidAmount).plus(m(d.creditedAmount)).toFixed(2));
    return { doc: d, lines, customer: customer!, receipts, related, outstanding, createdBy: name(d.createdBy), issuedBy: name(d.issuedBy), voidedBy: name(d.voidedBy) };
  });
}

/** Options for the sales document form. */
export async function salesFormOptions(ctx: OrgContext) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const customers = await tx.select({ id: schema.customers.id, code: schema.customers.code, name: schema.customers.name, terms: schema.customers.paymentTermsDays }).from(schema.customers).where(eq(schema.customers.active, true)).orderBy(asc(schema.customers.name));
    const products = await tx.select().from(schema.products).where(eq(schema.products.active, true)).orderBy(asc(schema.products.name));
    const rates = await tx.select().from(schema.taxRates).where(eq(schema.taxRates.active, true)).orderBy(desc(schema.taxRates.isDefault), desc(schema.taxRates.rate));
    const [st] = await tx.select({ gst: schema.organisationSettings.gstRegistered }).from(schema.organisationSettings);
    return { customers, products, rates, gstRegistered: !!st?.gst };
  });
}

// ------------------------------------------------------------------ receipts
const receiptSchema = z.object({
  amount: moneyInput("Amount"),
  receivedOn: isoDate,
  method: z.enum(["bank_transfer", "cash", "cheque", "card", "other"], { error: "Choose a method" }),
  reference: optionalText(120),
  notes: optionalText(1000),
});
export async function recordReceipt(ctx: OrgContext, invoiceId: string, input: unknown) {
  write(ctx, "sales.receipts");
  const d = parse(receiptSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const inv = await lockDoc(tx, invoiceId);
    if (inv.kind !== "invoice" || !["issued", "partially_paid"].includes(inv.status)) throw new ConflictError("Receipts can only be recorded against unpaid issued invoices.");
    const open = m(inv.subtotal).plus(m(inv.taxTotal)).minus(m(inv.paidAmount)).minus(m(inv.creditedAmount)).toFixed(2);
    if (cmp(d.amount, open) > 0) throw new ValidationError(`Only ${inv.currency} ${open} is outstanding on this invoice.`, { amount: "More than outstanding" });
    if (d.receivedOn < inv.issueDate) throw new ValidationError("The receipt date cannot be before the invoice date.", { receivedOn: "Too early" });
    const number = await nextNumber(tx, "customer_receipt", "RC", Number(d.receivedOn.slice(0, 4)));
    const [r] = await tx.insert(schema.customerReceipts).values({ orgId: ctx.org.id, number, customerId: inv.customerId, invoiceId: inv.id, ...d, recordedBy: ctx.user.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "receipt.recorded", subjectType: "sales_invoice", subjectId: inv.id, after: { number, amount: d.amount, method: d.method, reference: d.reference, outstandingAfter: sub(open, d.amount) }, ...ctx.request });
    return r!.id;
  });
}
export async function voidReceipt(ctx: OrgContext, receiptId: string, reason: string) {
  write(ctx, "sales.receipts");
  if (reason.trim().length < 5) throw new ValidationError("Give a reason (at least 5 characters).", { reason: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.customerReceipts).where(eq(schema.customerReceipts.id, parse(uuid, receiptId))).for("update");
    if (!r) throw new NotFoundError();
    if (r.voidedAt) throw new ConflictError("Already voided.");
    await lockDoc(tx, r.invoiceId);
    await tx.update(schema.customerReceipts).set({ voidedAt: new Date(), voidedBy: ctx.user.id, voidReason: reason.trim() }).where(eq(schema.customerReceipts.id, r.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "receipt.voided", subjectType: "sales_invoice", subjectId: r.invoiceId, before: { number: r.number, amount: r.amount }, comment: reason.trim(), ...ctx.request });
  });
}

export async function listReceipts(ctx: OrgContext, f: { from?: string; to?: string } = {}) {
  view(ctx);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const c: SQL[] = [];
    if (f.from) c.push(sql`${schema.customerReceipts.receivedOn} >= ${f.from}`);
    if (f.to) c.push(sql`${schema.customerReceipts.receivedOn} <= ${f.to}`);
    return tx.select({ r: schema.customerReceipts, customer: schema.customers.name, invoice: schema.salesDocs.number }).from(schema.customerReceipts)
      .innerJoin(schema.customers, eq(schema.customers.id, schema.customerReceipts.customerId)).innerJoin(schema.salesDocs, eq(schema.salesDocs.id, schema.customerReceipts.invoiceId))
      .where(c.length ? and(...c) : undefined).orderBy(desc(schema.customerReceipts.receivedOn), desc(schema.customerReceipts.createdAt)).limit(500);
  });
}

// ------------------------------------------------------------------ ageing and dashboard
export async function agedReceivables(ctx: OrgContext, asOf: string) {
  view(ctx);
  const day = parse(isoDate, asOf);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const rows = await tx.select({ d: schema.salesDocs, customer: schema.customers.name, code: schema.customers.code }).from(schema.salesDocs)
      .innerJoin(schema.customers, eq(schema.customers.id, schema.salesDocs.customerId))
      .where(and(eq(schema.salesDocs.kind, "invoice"), inArray(schema.salesDocs.status, ["issued", "partially_paid"]), sql`${schema.salesDocs.issueDate} <= ${day}`));
    const by = new Map<string, { customer: string; code: string } & Record<Bucket | "total", string>>();
    const zero = { current: "0.00", d1_30: "0.00", d31_60: "0.00", d61_90: "0.00", d90_plus: "0.00", total: "0.00" };
    for (const r of rows) {
      const open = m(r.d.total!).minus(m(r.d.paidAmount)).minus(m(r.d.creditedAmount));
      const b = bucketFor(r.d.dueDate, r.d.issueDate, day);
      const cur = by.get(r.d.customerId) ?? { customer: r.customer, code: r.code, ...zero };
      cur[b] = m(cur[b]).plus(open).toFixed(2); cur.total = m(cur.total).plus(open).toFixed(2);
      by.set(r.d.customerId, cur);
    }
    return [...by.values()].sort((a, b) => m(b.total).cmp(m(a.total)));
  });
}

export async function receivablesSummary(ctx: OrgContext) {
  if (ctx.org.type === "council" || !ctx.features.has("sales") || !ctx.permissions.has("sales.view")) return null;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const r = (await tx.execute(sql`select coalesce(sum(total - paid_amount - credited_amount), 0)::text as outstanding,
        coalesce(sum(case when coalesce(due_date, issue_date) < current_date then total - paid_amount - credited_amount end), 0)::text as overdue,
        count(*) filter (where coalesce(due_date, issue_date) < current_date)::int as overdue_count
      from sales_docs where kind = 'invoice' and status in ('issued', 'partially_paid')`)).rows[0] as { outstanding: string; overdue: string; overdue_count: number };
    return r;
  });
}

/** Guard used by pages: hide sales from councils entirely. */
export function salesVisible(ctx: OrgContext) {
  return ctx.org.type !== "council" && ctx.features.has("sales") && ctx.permissions.has("sales.view");
}
