// Consumable stock (cleaning supplies, stationery, guest amenities...). Every change is a movement:
// receipt (in, at a cost), issue (out, to a department or person) or adjustment (counted difference,
// with a reason). The database applies each movement to the item, keeps a weighted average cost,
// and refuses anything that would take stock below zero.
import { and, asc, desc, eq, gte, ilike, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, cmp, m, moneyInput, quantityInput } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requirePermission, requireWrite } from "@/modules/access/guards";

export const MOVEMENT_LABEL = { receipt: "Received", issue: "Issued", adjustment: "Adjustment" } as const;
const today = () => new Date().toISOString().slice(0, 10);
const iso = z.iso.date("Enter a valid date");
const pastDate = z.union([z.literal(""), iso]).optional().transform((v) => v || today()).refine((v) => v <= today(), "The date cannot be in the future");
const optUuid = z.union([z.literal(""), uuid]).optional().transform((v) => v || null);
const optQty = (label: string) => z.union([z.literal(""), quantityInput(label)]).optional().transform((v) => v || null);

function guard(ctx: OrgContext, perm: string, write = false) {
  requireFeature(ctx, "stock");
  if (write) requireWrite(ctx, perm); else requirePermission(ctx, perm);
}
/** Quantities are shown without trailing zeros (12.000 → 12). */
export const qtyText = (q: string | null | undefined) => (q == null ? "—" : m(q).toFixed(3).replace(/\.?0+$/, ""));
const isLow = (i: { onHand: string; reorderLevel: string; active: boolean }) => i.active && m(i.reorderLevel).gt(0) && cmp(i.onHand, i.reorderLevel) <= 0;

const itemSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,29}$/, "Use letters, numbers, - or _ (up to 30)"),
  name: text(2, 200, "Name"),
  category: optionalText(80),
  unit: text(1, 30, "Unit"),
  location: optionalText(200),
  reorderLevel: z.union([z.literal(""), z.string().trim().regex(/^\d{1,12}(\.\d{1,3})?$/, "Enter a number")]).optional().transform((v) => m(v || 0).toFixed(3)),
  reorderQty: optQty("Reorder quantity"),
});

export async function listStockItems(ctx: OrgContext, f: { q?: string; filter?: string; category?: string } = {}) {
  guard(ctx, "stock.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const c: SQL[] = [];
    if (f.q) c.push(or(ilike(schema.stockItems.name, `%${f.q}%`), ilike(schema.stockItems.code, `%${f.q}%`), ilike(schema.stockItems.category, `%${f.q}%`))!);
    if (f.filter !== "inactive") c.push(eq(schema.stockItems.active, true)); else c.push(eq(schema.stockItems.active, false));
    if (f.category) c.push(eq(schema.stockItems.category, f.category));
    const rows = (await tx.select().from(schema.stockItems).where(and(...c)).orderBy(asc(schema.stockItems.category), asc(schema.stockItems.name)))
      .map((i) => ({ ...i, value: m(i.onHand).times(m(i.avgCost)).toFixed(2), low: isLow(i) }));
    const out = f.filter === "low" ? rows.filter((r) => r.low) : rows;
    const categories = (await tx.selectDistinct({ c: schema.stockItems.category }).from(schema.stockItems).orderBy(asc(schema.stockItems.category))).map((r) => r.c).filter((x): x is string => !!x);
    const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const [used] = await tx.select({ v: sql<string>`coalesce(sum(${schema.stockMovements.value}), 0)::text` }).from(schema.stockMovements)
      .where(and(eq(schema.stockMovements.movementType, "issue"), gte(schema.stockMovements.occurredOn, since)));
    return { rows: out, categories, totals: { items: rows.length, value: add(...rows.map((r) => r.value)), low: rows.filter((r) => r.low).length, issuedLast30: m(used?.v ?? 0).toFixed(2) } };
  });
}

export async function getStockItem(ctx: OrgContext, id: string) {
  guard(ctx, "stock.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [i] = await tx.select().from(schema.stockItems).where(eq(schema.stockItems.id, parse(uuid, id)));
    if (!i) throw new NotFoundError("Stock item not found.");
    const moves = await tx.select({ mv: schema.stockMovements, by: schema.users.name, dept: schema.departments.name, supplier: schema.suppliers.name }).from(schema.stockMovements)
      .innerJoin(schema.users, eq(schema.users.id, schema.stockMovements.recordedBy))
      .leftJoin(schema.departments, eq(schema.departments.id, schema.stockMovements.departmentId))
      .leftJoin(schema.suppliers, eq(schema.suppliers.id, schema.stockMovements.supplierId))
      .where(eq(schema.stockMovements.itemId, i.id)).orderBy(desc(schema.stockMovements.id)).limit(200);
    const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    const byDept = (await tx.select({ dept: sql<string>`coalesce(${schema.departments.name}, 'Not assigned')`, q: sql<string>`sum(${schema.stockMovements.quantity})::text`, v: sql<string>`sum(${schema.stockMovements.value})::text` })
      .from(schema.stockMovements).leftJoin(schema.departments, eq(schema.departments.id, schema.stockMovements.departmentId))
      .where(and(eq(schema.stockMovements.itemId, i.id), eq(schema.stockMovements.movementType, "issue"), gte(schema.stockMovements.occurredOn, since)))
      .groupBy(schema.departments.name).orderBy(sql`sum(${schema.stockMovements.value}) desc`));
    return { item: { ...i, value: m(i.onHand).times(m(i.avgCost)).toFixed(2), low: isLow(i) }, movements: moves, byDept };
  });
}

export async function saveStockItem(ctx: OrgContext, id: string | null, input: unknown) {
  guard(ctx, "stock.manage", true);
  const d = parse(itemSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const dup = await tx.select({ id: schema.stockItems.id }).from(schema.stockItems).where(eq(schema.stockItems.code, d.code));
    if (dup.some((x) => x.id !== id)) throw new ValidationError("Another stock item already uses this code.", { code: "Already used" });
    if (id) {
      const [cur] = await tx.select().from(schema.stockItems).where(eq(schema.stockItems.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError();
      await tx.update(schema.stockItems).set({ ...d, updatedAt: new Date() }).where(eq(schema.stockItems.id, cur.id));
      const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
      for (const k of Object.keys(d) as (keyof typeof d)[]) if ((cur[k] ?? null) !== d[k]) { before[k] = cur[k]; after[k] = d[k]; }
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "stock_item.updated", subjectType: "stock_item", subjectId: cur.id, before, after, ...ctx.request });
      return cur.id;
    }
    const [s] = await tx.insert(schema.stockItems).values({ ...d, orgId: ctx.org.id, createdBy: ctx.user.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "stock_item.created", subjectType: "stock_item", subjectId: s!.id, after: { code: d.code, name: d.name }, ...ctx.request });
    return s!.id;
  });
}

export async function setStockItemActive(ctx: OrgContext, id: string, active: boolean) {
  guard(ctx, "stock.manage", true);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [cur] = await tx.select().from(schema.stockItems).where(eq(schema.stockItems.id, parse(uuid, id)));
    if (!cur) throw new NotFoundError();
    if (cur.active === active) return;
    await tx.update(schema.stockItems).set({ active, updatedAt: new Date() }).where(eq(schema.stockItems.id, cur.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: active ? "stock_item.reactivated" : "stock_item.deactivated", subjectType: "stock_item", subjectId: cur.id, ...ctx.request });
  });
}

async function lockItem(tx: Tx, id: string) {
  const [i] = await tx.select().from(schema.stockItems).where(eq(schema.stockItems.id, parse(uuid, id))).for("update");
  if (!i) throw new NotFoundError("Stock item not found.");
  return i;
}
async function checkRefs(tx: Tx, d: { departmentId?: string | null; supplierId?: string | null }) {
  if (d.departmentId && !(await tx.select({ id: schema.departments.id }).from(schema.departments).where(eq(schema.departments.id, d.departmentId))).length) throw new ValidationError("Unknown department.", { departmentId: "Not found" });
  if (d.supplierId && !(await tx.select({ id: schema.suppliers.id }).from(schema.suppliers).where(eq(schema.suppliers.id, d.supplierId))).length) throw new ValidationError("Unknown supplier.", { supplierId: "Not found" });
}
async function record(tx: Tx, ctx: OrgContext, itemId: string, v: Omit<typeof schema.stockMovements.$inferInsert, "orgId" | "itemId" | "recordedBy">) {
  const [mv] = await tx.insert(schema.stockMovements).values({ ...v, orgId: ctx.org.id, itemId, recordedBy: ctx.user.id }).returning();
  await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `stock.${v.movementType}`, subjectType: "stock_item", subjectId: itemId,
    after: { quantity: mv!.quantity, unitCost: mv!.unitCost, value: mv!.value, balanceAfter: mv!.balanceAfter }, comment: v.note ?? null, ...ctx.request });
  return mv!;
}

const receiptSchema = z.object({ quantity: quantityInput("Quantity"), unitCost: moneyInput("Unit cost", { allowZero: true }), supplierId: optUuid, reference: optionalText(120), occurredOn: pastDate, note: optionalText(1000) });
export async function receiveStock(ctx: OrgContext, itemId: string, input: unknown) {
  guard(ctx, "stock.manage", true);
  const d = parse(receiptSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const i = await lockItem(tx, itemId);
    if (!i.active) throw new ConflictError("This item is inactive. Reactivate it before receiving stock.");
    await checkRefs(tx, d);
    return record(tx, ctx, i.id, { movementType: "receipt", quantity: d.quantity, unitCost: d.unitCost, supplierId: d.supplierId, reference: d.reference, occurredOn: d.occurredOn, note: d.note });
  });
}

const issueSchema = z.object({ quantity: quantityInput("Quantity"), departmentId: optUuid, issuedTo: optionalText(160), reference: optionalText(120), occurredOn: pastDate, note: optionalText(1000) })
  .refine((v) => v.departmentId || v.issuedTo, { message: "Choose a department or enter who received it", path: ["departmentId"] });
export async function issueStock(ctx: OrgContext, itemId: string, input: unknown) {
  guard(ctx, "stock.issue", true);
  const d = parse(issueSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const i = await lockItem(tx, itemId);
    if (!i.active) throw new ConflictError("This item is inactive.");
    if (cmp(d.quantity, i.onHand) > 0) throw new ValidationError(`Not enough stock: only ${qtyText(i.onHand)} ${i.unit} on hand.`, { quantity: "More than on hand" });
    await checkRefs(tx, d);
    return record(tx, ctx, i.id, { movementType: "issue", quantity: d.quantity, departmentId: d.departmentId, issuedTo: d.issuedTo, reference: d.reference, occurredOn: d.occurredOn, note: d.note });
  });
}

const adjustSchema = z.object({ direction: z.enum(["add", "remove"]), quantity: quantityInput("Quantity"), reason: text(3, 1000, "Reason"), occurredOn: pastDate });
export async function adjustStock(ctx: OrgContext, itemId: string, input: unknown) {
  guard(ctx, "stock.manage", true);
  const d = parse(adjustSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const i = await lockItem(tx, itemId);
    if (d.direction === "remove" && cmp(d.quantity, i.onHand) > 0) throw new ValidationError(`Only ${qtyText(i.onHand)} ${i.unit} on hand.`, { quantity: "More than on hand" });
    const q = d.direction === "add" ? d.quantity : m(d.quantity).times(-1).toFixed(3);
    return record(tx, ctx, i.id, { movementType: "adjustment", quantity: q, note: d.reason, occurredOn: d.occurredOn });
  });
}

export async function stockFormOptions(ctx: OrgContext) {
  guard(ctx, "stock.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => ({
    departments: await tx.select({ id: schema.departments.id, code: schema.departments.code, name: schema.departments.name }).from(schema.departments).orderBy(asc(schema.departments.name)),
    suppliers: ctx.features.has("suppliers") ? await tx.select({ id: schema.suppliers.id, name: schema.suppliers.name }).from(schema.suppliers).where(eq(schema.suppliers.status, "active")).orderBy(asc(schema.suppliers.name)) : [],
  }));
}
