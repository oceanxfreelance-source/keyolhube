// Fixed asset register. Every change is recorded in the asset's append-only history and the audit log.
// Depreciation is straight-line and calculated on demand (see depreciation.ts).
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import type { AssetStatus, DisposalMethod } from "@/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, m, moneyInput, sub } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requirePermission, requireWrite } from "@/modules/access/guards";
import { depreciate, schedule } from "./depreciation";

export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = { in_use: "In use", in_storage: "In storage", under_repair: "Under repair", lost: "Missing", disposed: "Disposed" };
export const DISPOSAL_LABEL: Record<DisposalMethod, string> = { sold: "Sold", scrapped: "Scrapped", donated: "Donated", written_off: "Written off", transferred_out: "Transferred to another body" };
export const CONDITION_LABEL = { new: "New", good: "Good", fair: "Fair", poor: "Poor" } as const;
/** Suggested categories with typical useful lives (months). Organisations can type their own. */
export const ASSET_CATEGORIES: { name: string; life: number }[] = [
  { name: "Computers & IT equipment", life: 36 }, { name: "Office furniture", life: 84 }, { name: "Office equipment", life: 60 },
  { name: "Vehicles & vessels", life: 96 }, { name: "Plant & machinery", life: 120 }, { name: "Kitchen equipment", life: 84 },
  { name: "Buildings & structures", life: 480 }, { name: "Land", life: 0 },
];

const today = () => new Date().toISOString().slice(0, 10);
const iso = z.iso.date("Enter a valid date");
const optDate = z.union([z.literal(""), iso]).optional().transform((v) => v || null);
const optUuid = z.union([z.literal(""), uuid]).optional().transform((v) => v || null);

function guard(ctx: OrgContext, perm: string, write = false) {
  requireFeature(ctx, "fixed_assets");
  if (write) requireWrite(ctx, perm); else requirePermission(ctx, perm);
}

const assetSchema = z.object({
  name: text(2, 200, "Name"),
  category: text(2, 80, "Category"),
  description: optionalText(2000),
  serialNo: optionalText(120),
  departmentId: optUuid,
  location: optionalText(200),
  custodian: optionalText(160),
  supplierId: optUuid,
  requestNumber: optionalText(40),
  reference: optionalText(120),
  acquiredOn: iso,
  cost: moneyInput("Cost", { allowZero: true }),
  residualValue: z.union([z.literal(""), moneyInput("Residual value", { allowZero: true })]).optional().transform((v) => v || "0.00"),
  depreciationMethod: z.enum(["straight_line", "none"]).default("straight_line"),
  usefulLifeYears: z.union([z.literal(""), z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter years, e.g. 5 or 2.5")]).optional(),
  warrantyUntil: optDate,
  condition: z.enum(["new", "good", "fair", "poor"]).default("good"),
}).superRefine((v, c) => {
  if (m(v.residualValue).gt(m(v.cost))) c.addIssue({ code: "custom", path: ["residualValue"], message: "Residual value cannot be more than the cost" });
  if (v.depreciationMethod === "straight_line" && (!v.usefulLifeYears || Number(v.usefulLifeYears) <= 0)) c.addIssue({ code: "custom", path: ["usefulLifeYears"], message: "Enter the useful life in years (or choose no depreciation)" });
  if (v.acquiredOn > today()) c.addIssue({ code: "custom", path: ["acquiredOn"], message: "The acquisition date cannot be in the future" });
});

async function resolveRefs(tx: Tx, d: z.infer<typeof assetSchema>) {
  let requestId: string | null = null;
  if (d.requestNumber) {
    const [r] = await tx.select({ id: schema.purchaseRequests.id }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.number, d.requestNumber.toUpperCase()));
    if (!r) throw new ValidationError("No purchase request has that number.", { requestNumber: "Not found" });
    requestId = r.id;
  }
  if (d.departmentId && !(await tx.select({ id: schema.departments.id }).from(schema.departments).where(eq(schema.departments.id, d.departmentId))).length) throw new ValidationError("Unknown department.", { departmentId: "Not found" });
  if (d.supplierId && !(await tx.select({ id: schema.suppliers.id }).from(schema.suppliers).where(eq(schema.suppliers.id, d.supplierId))).length) throw new ValidationError("Unknown supplier.", { supplierId: "Not found" });
  const life = d.depreciationMethod === "none" ? null : Math.round(Number(d.usefulLifeYears) * 12);
  if (life !== null && (life < 1 || life > 1200)) throw new ValidationError("Useful life must be between 1 month and 100 years.", { usefulLifeYears: "Out of range" });
  const { requestNumber: _rn, usefulLifeYears: _ul, ...rest } = d;
  return { ...rest, requestId, usefulLifeMonths: life };
}

async function event(tx: Tx, ctx: OrgContext, assetId: string, eventType: typeof schema.assetEvents.$inferInsert["eventType"], details: Record<string, unknown>, note?: string | null, extra: { cost?: string | null; occurredOn?: string } = {}) {
  await tx.insert(schema.assetEvents).values({ orgId: ctx.org.id, assetId, eventType, details, note: note || null, cost: extra.cost ?? null, actorUserId: ctx.user.id, occurredOn: extra.occurredOn ?? today() });
}

async function docTag(tx: Tx) {
  const y = new Date().getFullYear();
  const n = Number(((await tx.execute(sql`select next_doc_number('asset', ${y}) as n`)).rows[0] as { n: number }).n);
  return `AST-${y}-${String(n).padStart(4, "0")}`;
}

export type AssetFilter = { q?: string; status?: string; category?: string; departmentId?: string };
export async function listAssets(ctx: OrgContext, f: AssetFilter = {}) {
  guard(ctx, "assets.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const c: SQL[] = [];
    if (f.q) c.push(or(ilike(schema.assets.name, `%${f.q}%`), ilike(schema.assets.tag, `%${f.q}%`), ilike(schema.assets.serialNo, `%${f.q}%`), ilike(schema.assets.custodian, `%${f.q}%`), ilike(schema.assets.location, `%${f.q}%`))!);
    if (f.status === "active") c.push(sql`${schema.assets.status} <> 'disposed'`);
    else if (f.status && f.status in ASSET_STATUS_LABEL) c.push(eq(schema.assets.status, f.status as AssetStatus));
    if (f.category) c.push(eq(schema.assets.category, f.category));
    if (f.departmentId && uuid.safeParse(f.departmentId).success) c.push(eq(schema.assets.departmentId, f.departmentId));
    const rows = await tx.select({ a: schema.assets, dept: schema.departments.name }).from(schema.assets)
      .leftJoin(schema.departments, eq(schema.departments.id, schema.assets.departmentId))
      .where(c.length ? and(...c) : undefined).orderBy(desc(schema.assets.acquiredOn), desc(schema.assets.tag));
    const categories = (await tx.selectDistinct({ c: schema.assets.category }).from(schema.assets).orderBy(asc(schema.assets.category))).map((r) => r.c);
    const asOf = today();
    const out = rows.map(({ a, dept }) => ({ ...a, department: dept, dep: depreciate(a, asOf) }));
    const live = out.filter((a) => a.status !== "disposed");
    return {
      rows: out, categories,
      totals: { count: live.length, cost: add(...live.map((a) => a.cost)), netBookValue: add(...live.map((a) => a.dep.netBookValue)), accumulated: add(...live.map((a) => a.dep.accumulated)),
        warrantySoon: live.filter((a) => a.warrantyUntil && a.warrantyUntil >= asOf && a.warrantyUntil <= addDays(asOf, 60)).length,
        repairs: live.filter((a) => a.status === "under_repair").length, missing: live.filter((a) => a.status === "lost").length },
    };
  });
}
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

export async function getAsset(ctx: OrgContext, id: string) {
  guard(ctx, "assets.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [a] = await tx.select().from(schema.assets).where(eq(schema.assets.id, parse(uuid, id)));
    if (!a) throw new NotFoundError("Asset not found.");
    const [dept] = a.departmentId ? await tx.select({ name: schema.departments.name, code: schema.departments.code }).from(schema.departments).where(eq(schema.departments.id, a.departmentId)) : [];
    const [supplier] = a.supplierId ? await tx.select({ id: schema.suppliers.id, name: schema.suppliers.name }).from(schema.suppliers).where(eq(schema.suppliers.id, a.supplierId)) : [];
    const [request] = a.requestId ? await tx.select({ id: schema.purchaseRequests.id, number: schema.purchaseRequests.number, title: schema.purchaseRequests.title }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, a.requestId)) : [];
    const events = await tx.select({ e: schema.assetEvents, actor: schema.users.name }).from(schema.assetEvents).innerJoin(schema.users, eq(schema.users.id, schema.assetEvents.actorUserId))
      .where(eq(schema.assetEvents.assetId, a.id)).orderBy(desc(schema.assetEvents.id));
    const dep = depreciate(a, today());
    const maintenanceCost = add(...events.filter((x) => x.e.eventType === "maintenance").map((x) => x.e.cost));
    return { asset: a, department: dept ?? null, supplier: supplier ?? null, request: request ?? null, events, dep, schedule: schedule(a), maintenanceCost };
  });
}

export async function registerAsset(ctx: OrgContext, input: unknown) {
  guard(ctx, "assets.manage", true);
  const d = parse(assetSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const v = await resolveRefs(tx, d);
    const tag = await docTag(tx);
    const [a] = await tx.insert(schema.assets).values({ ...v, orgId: ctx.org.id, tag, status: "in_use", createdBy: ctx.user.id }).returning();
    await event(tx, ctx, a!.id, "registered", { tag, cost: v.cost, category: v.category });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "asset.registered", subjectType: "asset", subjectId: a!.id, after: { tag, name: v.name, cost: v.cost }, ...ctx.request });
    return a!.id;
  });
}

async function load(tx: Tx, id: string) {
  const [a] = await tx.select().from(schema.assets).where(eq(schema.assets.id, parse(uuid, id))).for("update");
  if (!a) throw new NotFoundError("Asset not found.");
  return a;
}

export async function updateAsset(ctx: OrgContext, id: string, input: unknown) {
  guard(ctx, "assets.manage", true);
  const d = parse(assetSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const cur = await load(tx, id);
    if (cur.status === "disposed") throw new ConflictError("A disposed asset cannot be edited.");
    const v = await resolveRefs(tx, d);
    const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
    for (const k of Object.keys(v) as (keyof typeof v)[]) if ((cur[k] ?? null) !== (v[k] ?? null)) { before[k] = cur[k]; after[k] = v[k]; }
    if (!Object.keys(after).length) return cur.id;
    await tx.update(schema.assets).set({ ...v, updatedAt: new Date() }).where(eq(schema.assets.id, cur.id));
    await event(tx, ctx, cur.id, "updated", { before, after });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "asset.updated", subjectType: "asset", subjectId: cur.id, before, after, ...ctx.request });
    return cur.id;
  });
}

const transferSchema = z.object({ departmentId: optUuid, location: optionalText(200), custodian: optionalText(160), note: optionalText(1000), occurredOn: z.union([z.literal(""), iso]).optional().transform((v) => v || today()) });
export async function transferAsset(ctx: OrgContext, id: string, input: unknown) {
  guard(ctx, "assets.manage", true);
  const d = parse(transferSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const cur = await load(tx, id);
    if (cur.status === "disposed") throw new ConflictError("A disposed asset cannot be moved.");
    if (d.departmentId && !(await tx.select({ id: schema.departments.id }).from(schema.departments).where(eq(schema.departments.id, d.departmentId))).length) throw new ValidationError("Unknown department.", { departmentId: "Not found" });
    const from = { departmentId: cur.departmentId, location: cur.location, custodian: cur.custodian };
    const to = { departmentId: d.departmentId, location: d.location, custodian: d.custodian };
    if (JSON.stringify(from) === JSON.stringify(to)) throw new ValidationError("Nothing changed: choose a new department, location or custodian.");
    const names = await deptNames(tx, [from.departmentId, to.departmentId]);
    await tx.update(schema.assets).set({ ...to, updatedAt: new Date() }).where(eq(schema.assets.id, cur.id));
    await event(tx, ctx, cur.id, "transferred", { from: { ...from, department: names.get(from.departmentId ?? "") ?? null }, to: { ...to, department: names.get(to.departmentId ?? "") ?? null } }, d.note, { occurredOn: d.occurredOn });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "asset.transferred", subjectType: "asset", subjectId: cur.id, before: from, after: to, comment: d.note, ...ctx.request });
  });
}
async function deptNames(tx: Tx, ids: (string | null)[]) {
  const list = ids.filter((x): x is string => !!x);
  const rows = list.length ? await tx.select({ id: schema.departments.id, name: schema.departments.name }).from(schema.departments).where(inArray(schema.departments.id, list)) : [];
  return new Map(rows.map((r) => [r.id, r.name]));
}

const statusSchema = z.object({ status: z.enum(["in_use", "in_storage", "under_repair", "lost"]), note: optionalText(1000) });
export async function setAssetStatus(ctx: OrgContext, id: string, input: unknown) {
  guard(ctx, "assets.manage", true);
  const d = parse(statusSchema, input);
  if ((d.status === "lost" || d.status === "under_repair") && (!d.note || d.note.length < 3)) throw new ValidationError("Please add a short note explaining this.", { note: "Required" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const cur = await load(tx, id);
    if (cur.status === "disposed") throw new ConflictError("A disposed asset cannot change status.");
    if (cur.status === d.status) throw new ValidationError("The asset already has this status.");
    await tx.update(schema.assets).set({ status: d.status, updatedAt: new Date() }).where(eq(schema.assets.id, cur.id));
    await event(tx, ctx, cur.id, "status_changed", { from: cur.status, to: d.status }, d.note);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "asset.status_changed", subjectType: "asset", subjectId: cur.id, before: { status: cur.status }, after: { status: d.status }, comment: d.note, ...ctx.request });
  });
}

const logSchema = z.object({ kind: z.enum(["maintenance", "note"]), occurredOn: iso, cost: z.union([z.literal(""), moneyInput("Cost", { allowZero: true })]).optional().transform((v) => v || null), note: text(3, 2000, "Details") });
export async function logAssetEvent(ctx: OrgContext, id: string, input: unknown) {
  guard(ctx, "assets.manage", true);
  const d = parse(logSchema, input);
  if (d.occurredOn > today()) throw new ValidationError("The date cannot be in the future.", { occurredOn: "In the future" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const cur = await load(tx, id);
    await event(tx, ctx, cur.id, d.kind, {}, d.note, { cost: d.kind === "maintenance" ? d.cost : null, occurredOn: d.occurredOn });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: `asset.${d.kind}`, subjectType: "asset", subjectId: cur.id, after: { cost: d.cost, occurredOn: d.occurredOn }, comment: d.note, ...ctx.request });
  });
}

const disposeSchema = z.object({
  disposedOn: iso,
  method: z.enum(["sold", "scrapped", "donated", "written_off", "transferred_out"], "Choose how the asset left"),
  proceeds: z.union([z.literal(""), moneyInput("Proceeds", { allowZero: true })]).optional().transform((v) => v || null),
  reason: text(10, 2000, "Reason"),
  confirm: z.literal("on", "Tick the box to confirm. Disposal cannot be undone."),
});
export async function disposeAsset(ctx: OrgContext, id: string, input: unknown) {
  guard(ctx, "assets.dispose", true);
  const d = parse(disposeSchema, input);
  if (d.disposedOn > today()) throw new ValidationError("The disposal date cannot be in the future.", { disposedOn: "In the future" });
  if (d.method !== "sold" && d.proceeds && !m(d.proceeds).eq(0)) throw new ValidationError("Only a sale has proceeds.", { proceeds: "Leave empty unless sold" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const cur = await load(tx, id);
    if (cur.status === "disposed") throw new ConflictError("This asset has already been disposed of.");
    if (d.disposedOn < cur.acquiredOn) throw new ValidationError("The disposal date is before the asset was acquired.", { disposedOn: "Too early" });
    const nbv = depreciate({ ...cur, disposedOn: d.disposedOn }, d.disposedOn).netBookValue;
    const proceeds = d.proceeds ?? "0.00";
    const gainLoss = sub(proceeds, nbv);
    await tx.update(schema.assets).set({ status: "disposed", disposedOn: d.disposedOn, disposalMethod: d.method, disposalProceeds: d.proceeds, disposalReason: d.reason, updatedAt: new Date() }).where(eq(schema.assets.id, cur.id));
    await event(tx, ctx, cur.id, "disposed", { method: d.method, proceeds, netBookValue: nbv, gainLoss, previousStatus: cur.status }, d.reason, { occurredOn: d.disposedOn });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "asset.disposed", subjectType: "asset", subjectId: cur.id, before: { status: cur.status, netBookValue: nbv }, after: { status: "disposed", method: d.method, proceeds, gainLoss }, comment: d.reason, ...ctx.request });
    return { netBookValue: nbv, gainLoss };
  });
}

/** Form options shared by the asset pages. */
export async function assetFormOptions(ctx: OrgContext) {
  guard(ctx, "assets.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => ({
    departments: await tx.select({ id: schema.departments.id, code: schema.departments.code, name: schema.departments.name }).from(schema.departments).orderBy(asc(schema.departments.name)),
    suppliers: ctx.features.has("suppliers") ? await tx.select({ id: schema.suppliers.id, name: schema.suppliers.name }).from(schema.suppliers).where(eq(schema.suppliers.status, "active")).orderBy(asc(schema.suppliers.name)) : [],
  }));
}
