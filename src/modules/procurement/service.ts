// Procurement: RFQs, quotations, side-by-side comparison and a recorded, reasoned supplier selection.
// The system highlights facts (lowest price, expired, over the approved amount) but never picks a supplier.
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import type { CouncilStage, OfficialRefType } from "@/db/schema";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, cmp, m, moneyInput, quantityInput } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { listAttachments } from "@/modules/attachments/service";
import { recogniseOnRequest } from "@/modules/budgets/spend";
import { notifyMembers } from "@/modules/notifications/notify";

const isoDate = z.iso.date("Enter a valid date");
const optDate = z.union([z.literal(""), isoDate]).optional().transform((v) => v || null);
const today = () => new Date().toISOString().slice(0, 10);

async function docNumber(tx: Tx, type: string, prefix: string) {
  const y = new Date().getFullYear();
  const n = Number(((await tx.execute(sql`select next_doc_number(${type}, ${y}) as n`)).rows[0] as { n: number }).n);
  return `${prefix}-${y}-${String(n).padStart(4, "0")}`;
}
async function event(tx: Tx, ctx: OrgContext, requestId: string, from: string, to: string, action: string, comment?: string | null) {
  await tx.insert(schema.requestEvents).values({ orgId: ctx.org.id, requestId, fromStatus: from, toStatus: to, action, actorUserId: ctx.user.id, comment: comment ?? null });
}
async function stage(tx: Tx, ctx: OrgContext, requestId: string, s: CouncilStage, note?: string | null) {
  if (ctx.org.type !== "council") return;
  await tx.update(schema.purchaseRequests).set({ councilStage: s, updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, requestId));
  await tx.insert(schema.councilStageEvents).values({ orgId: ctx.org.id, requestId, stage: s, note: note ?? null, actorUserId: ctx.user.id });
}

// ---------------------------------------------------------------- queue
export async function procurementQueue(ctx: OrgContext) {
  requireWrite(ctx, "procurement.process");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const reqs = await tx.select({ r: schema.purchaseRequests, requester: schema.users.name, dept: schema.departments.name }).from(schema.purchaseRequests)
      .innerJoin(schema.users, eq(schema.users.id, schema.purchaseRequests.requestedBy)).leftJoin(schema.departments, eq(schema.departments.id, schema.purchaseRequests.departmentId))
      .where(inArray(schema.purchaseRequests.status, ["approved", "in_procurement"])).orderBy(asc(schema.purchaseRequests.approvedAt));
    const rfqs = await tx.select().from(schema.rfqs).orderBy(desc(schema.rfqs.createdAt)).limit(200);
    const counts = await tx.execute(sql`select rfq_id, count(*)::int as n from quotations where status <> 'withdrawn' group by rfq_id`);
    const n = new Map((counts.rows as { rfq_id: string; n: number }[]).map((x) => [x.rfq_id, x.n]));
    return { requests: reqs, rfqs: rfqs.map((r) => ({ ...r, quotes: n.get(r.id) ?? 0 })) };
  });
}

// ---------------------------------------------------------------- RFQs
const rfqSchema = z.object({ title: text(3, 200, "Title"), description: optionalText(4000), dueDate: optDate, supplierIds: z.array(uuid).default([]) });

export async function createRfq(ctx: OrgContext, requestId: string, input: unknown) {
  requireFeature(ctx, "rfq"); requireWrite(ctx, "procurement.process");
  const d = parse(rfqSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, requestId))).for("update");
    if (!r) throw new NotFoundError();
    if (!["approved", "in_procurement"].includes(r.status)) throw new ConflictError("Only approved requests can go out for quotation.");
    const open = await tx.select({ id: schema.rfqs.id }).from(schema.rfqs).where(and(eq(schema.rfqs.requestId, r.id), inArray(schema.rfqs.status, ["open", "evaluating", "awarded"])));
    if (open.length) throw new ConflictError("This request already has an active RFQ.");
    if (d.supplierIds.length) {
      const ok = await tx.select({ id: schema.suppliers.id, status: schema.suppliers.status }).from(schema.suppliers).where(inArray(schema.suppliers.id, d.supplierIds));
      if (ok.length !== d.supplierIds.length || ok.some((s) => s.status !== "active")) throw new ValidationError("Only active suppliers can be invited.");
    }
    const number = await docNumber(tx, "rfq", "RFQ");
    const [rfq] = await tx.insert(schema.rfqs).values({ orgId: ctx.org.id, number, requestId: r.id, title: d.title, description: d.description, dueDate: d.dueDate, createdBy: ctx.user.id }).returning();
    if (d.supplierIds.length) await tx.insert(schema.rfqSuppliers).values(d.supplierIds.map((s) => ({ orgId: ctx.org.id, rfqId: rfq!.id, supplierId: s })));
    if (r.status === "approved") {
      await tx.update(schema.purchaseRequests).set({ status: "in_procurement", updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
      await event(tx, ctx, r.id, "approved", "in_procurement", "in_procurement", `${number} created`);
    }
    await stage(tx, ctx, r.id, "collecting_quotations", number);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "rfq.created", subjectType: "rfq", subjectId: rfq!.id, after: { number, request: r.number, suppliers: d.supplierIds.length }, ...ctx.request });
    return rfq!.id;
  });
}

export async function inviteSuppliers(ctx: OrgContext, rfqId: string, supplierIds: string[]) {
  requireWrite(ctx, "procurement.process");
  const ids = parse(z.array(uuid).min(1, "Choose at least one supplier"), supplierIds);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [rfq] = await tx.select().from(schema.rfqs).where(eq(schema.rfqs.id, parse(uuid, rfqId)));
    if (!rfq) throw new NotFoundError();
    if (!["open", "evaluating"].includes(rfq.status)) throw new ConflictError("This RFQ is closed.");
    const ok = await tx.select({ id: schema.suppliers.id, status: schema.suppliers.status }).from(schema.suppliers).where(inArray(schema.suppliers.id, ids));
    if (ok.length !== ids.length || ok.some((s) => s.status !== "active")) throw new ValidationError("Only active suppliers can be invited.");
    await tx.insert(schema.rfqSuppliers).values(ids.map((s) => ({ orgId: ctx.org.id, rfqId: rfq.id, supplierId: s }))).onConflictDoNothing();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "rfq.suppliers_invited", subjectType: "rfq", subjectId: rfq.id, after: { suppliers: ids }, ...ctx.request });
  });
}

const quoteItem = z.object({ requestItemId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null), description: text(1, 500, "Description"), quantity: quantityInput(), unit: z.string().trim().max(30).optional().transform((v) => v || "each"), unitPrice: moneyInput("Unit price", { allowZero: true }) });
const quoteSchema = z.object({
  supplierId: uuid, reference: optionalText(80), quoteDate: isoDate, validUntil: optDate,
  deliveryDays: z.union([z.literal(""), z.coerce.number().int().min(0).max(3650)]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  paymentTerms: optionalText(120), warranty: optionalText(120), notes: optionalText(2000),
  taxAmount: z.union([z.literal(""), moneyInput("Tax", { allowZero: true })]).optional().transform((v) => v || "0.00"),
  meetsRequirements: z.boolean().default(true),
  items: z.array(quoteItem).min(1, "Add at least one line").max(100),
}).refine((v) => !v.validUntil || v.validUntil >= v.quoteDate, { message: "Validity must end on or after the quote date", path: ["validUntil"] });

export async function addQuotation(ctx: OrgContext, rfqId: string, input: unknown) {
  requireFeature(ctx, "quotations"); requireWrite(ctx, "procurement.process");
  const d = parse(quoteSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [rfq] = await tx.select().from(schema.rfqs).where(eq(schema.rfqs.id, parse(uuid, rfqId))).for("update");
    if (!rfq) throw new NotFoundError();
    if (!["open", "evaluating"].includes(rfq.status)) throw new ConflictError("This RFQ is closed to new quotations.");
    const [sup] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, d.supplierId));
    if (!sup) throw new NotFoundError("Supplier not found.");
    if (sup.status === "blocked") throw new ConflictError("This supplier is blocked and cannot quote.");
    const dup = await tx.select({ id: schema.quotations.id }).from(schema.quotations).where(and(eq(schema.quotations.rfqId, rfq.id), eq(schema.quotations.supplierId, sup.id)));
    if (dup.length) throw new ConflictError("This supplier already has a quotation on this RFQ. Withdraw it first to replace it.");
    const reqItems = new Set((await tx.select({ id: schema.purchaseRequestItems.id }).from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, rfq.requestId))).map((x) => x.id));
    if (d.items.some((i) => i.requestItemId && !reqItems.has(i.requestItemId))) throw new ValidationError("A line refers to an item that is not on this request.");
    const subtotal = add(...d.items.map((i) => m(i.quantity).times(m(i.unitPrice)).round(2).toFixed(2)));
    const { items, ...fields } = d;
    const [q] = await tx.insert(schema.quotations).values({ ...fields, orgId: ctx.org.id, rfqId: rfq.id, currency: ctx.org.baseCurrency, subtotal, createdBy: ctx.user.id }).returning();
    await tx.insert(schema.quotationItems).values(items.map((i, n) => ({ orgId: ctx.org.id, quotationId: q!.id, lineNo: n + 1, requestItemId: i.requestItemId, description: i.description, quantity: i.quantity, unit: i.unit, unitPrice: i.unitPrice })));
    await tx.insert(schema.rfqSuppliers).values({ orgId: ctx.org.id, rfqId: rfq.id, supplierId: sup.id }).onConflictDoNothing();
    if (rfq.status === "open") await tx.update(schema.rfqs).set({ status: "evaluating", updatedAt: new Date() }).where(eq(schema.rfqs.id, rfq.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "quotation.recorded", subjectType: "rfq", subjectId: rfq.id, after: { supplier: sup.name, subtotal, tax: d.taxAmount, lines: items.length }, ...ctx.request });
    return q!.id;
  });
}

export async function withdrawQuotation(ctx: OrgContext, quotationId: string, reason: string) {
  requireWrite(ctx, "procurement.process");
  if (reason.trim().length < 3) throw new ValidationError("Give a reason.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [q] = await tx.select().from(schema.quotations).where(eq(schema.quotations.id, parse(uuid, quotationId)));
    if (!q) throw new NotFoundError();
    if (q.status === "selected") throw new ConflictError("The selected quotation cannot be withdrawn. Cancel the RFQ instead.");
    await tx.delete(schema.quotations).where(eq(schema.quotations.id, q.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "quotation.withdrawn", subjectType: "rfq", subjectId: q.rfqId, before: { supplierId: q.supplierId, subtotal: q.subtotal }, comment: reason, ...ctx.request });
  });
}

/** Everything needed to compare quotations side by side, with factual flags (never a recommendation). */
export async function getRfq(ctx: OrgContext, id: string) {
  requireFeature(ctx, "rfq");
  if (!["procurement.process", "quotations.decide", "requests.view_all"].some((p) => ctx.permissions.has(p))) throw new ForbiddenError();
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [rfq] = await tx.select().from(schema.rfqs).where(eq(schema.rfqs.id, parse(uuid, id)));
    if (!rfq) throw new NotFoundError("RFQ not found.");
    const [request] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, rfq.requestId));
    const requestItems = await tx.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, rfq.requestId)).orderBy(asc(schema.purchaseRequestItems.lineNo));
    const invited = await tx.select({ s: schema.suppliers }).from(schema.rfqSuppliers).innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.rfqSuppliers.supplierId)).where(eq(schema.rfqSuppliers.rfqId, rfq.id)).orderBy(asc(schema.suppliers.name));
    const quotes = await tx.select({ q: schema.quotations, supplier: schema.suppliers.name, supplierStatus: schema.suppliers.status }).from(schema.quotations)
      .innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.quotations.supplierId)).where(eq(schema.quotations.rfqId, rfq.id)).orderBy(asc(schema.quotations.createdAt));
    const qItems = quotes.length ? await tx.select().from(schema.quotationItems).where(inArray(schema.quotationItems.quotationId, quotes.map((x) => x.q.id))).orderBy(asc(schema.quotationItems.lineNo)) : [];
    const eligible = quotes.filter((x) => x.q.meetsRequirements && x.supplierStatus === "active" && (!x.q.validUntil || x.q.validUntil >= today()));
    const lowest = eligible.reduce<string | null>((lo, x) => (lo === null || cmp(x.q.total!, lo) < 0 ? x.q.total! : lo), null);
    const approved = request!.committedAmount !== "0.00" ? request!.committedAmount : request!.estimatedTotal;
    const comparison = quotes.map((x) => ({
      ...x, items: qItems.filter((i) => i.quotationId === x.q.id),
      flags: {
        lowest: lowest !== null && x.q.total === lowest && eligible.includes(x),
        expired: !!x.q.validUntil && x.q.validUntil < today(),
        overApproved: cmp(x.q.total!, approved) > 0,
        notCompliant: !x.q.meetsRequirements,
        supplierBlocked: x.supplierStatus === "blocked",
      },
    }));
    const [decider] = rfq.decidedBy ? await tx.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, rfq.decidedBy)) : [];
    const attachments = await listAttachments(tx, "rfq", rfq.id);
    return { rfq, request: request!, requestItems, invited: invited.map((x) => x.s), comparison, approvedAmount: m(approved).toFixed(2), decider: decider?.name ?? null, attachments };
  });
}

const selectSchema = z.object({ quotationId: uuid, reason: z.string().trim().min(10, "Explain the decision (at least 10 characters)").max(4000) });

export async function selectQuotation(ctx: OrgContext, rfqId: string, input: unknown) {
  requireFeature(ctx, "quotations"); requireWrite(ctx, "quotations.decide");
  const d = parse(selectSchema, input);
  const info = await getRfq(ctx, rfqId);
  const chosen = info.comparison.find((x) => x.q.id === d.quotationId);
  if (!chosen) throw new NotFoundError("Quotation not found on this RFQ.");
  if (info.rfq.status !== "evaluating") throw new ConflictError(info.rfq.status === "awarded" ? "A supplier has already been selected." : "This RFQ is not being evaluated.");
  if (chosen.flags.supplierBlocked) throw new ConflictError("This supplier is blocked.");
  if (chosen.flags.expired) throw new ConflictError("This quotation has expired. Ask the supplier to confirm or re-quote.");
  const notLowest = !chosen.flags.lowest;
  if (notLowest && d.reason.length < 30) throw new ValidationError("This is not the lowest compliant quotation. Give a fuller justification (at least 30 characters).", { reason: "Fuller justification needed" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    await tx.update(schema.quotations).set({ status: "not_selected" }).where(and(eq(schema.quotations.rfqId, info.rfq.id), eq(schema.quotations.status, "received")));
    await tx.update(schema.quotations).set({ status: "selected" }).where(eq(schema.quotations.id, chosen.q.id));
    await tx.update(schema.rfqs).set({ status: "awarded", selectedQuotationId: chosen.q.id, decisionReason: d.reason, decisionNotLowest: notLowest, decidedBy: ctx.user.id, decidedAt: new Date(), updatedAt: new Date() }).where(eq(schema.rfqs.id, info.rfq.id));
    await event(tx, ctx, info.request.id, info.request.status, info.request.status, "supplier_selected", `${chosen.supplier} · ${chosen.q.currency} ${chosen.q.total}`);
    await stage(tx, ctx, info.request.id, "quotation_selected", chosen.supplier);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "quotation.selected", subjectType: "rfq", subjectId: info.rfq.id,
      after: { supplier: chosen.supplier, total: chosen.q.total, lowest: chosen.flags.lowest, overApproved: chosen.flags.overApproved, quotations: info.comparison.length }, comment: d.reason, ...ctx.request });
    await notifyMembers(tx, ctx.org.id, [info.request.requesterMemberId], { type: "supplier_selected", title: `Supplier selected: ${info.request.number}`, body: chosen.supplier, link: `/o/${ctx.org.slug}/requests/${info.request.id}` });
  });
}

export async function cancelRfq(ctx: OrgContext, rfqId: string, reason: string) {
  requireWrite(ctx, "procurement.process");
  if (reason.trim().length < 3) throw new ValidationError("Give a reason.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [rfq] = await tx.select().from(schema.rfqs).where(eq(schema.rfqs.id, parse(uuid, rfqId)));
    if (!rfq) throw new NotFoundError();
    if (rfq.status === "cancelled") throw new ConflictError("Already cancelled.");
    const po = await tx.execute(sql`select 1 from information_schema.tables where table_name = 'purchase_orders'`);
    if (po.rows.length) {
      const used = await tx.execute(sql`select 1 from purchase_orders where rfq_id = ${rfq.id} and status <> 'cancelled' limit 1`);
      if (used.rows.length) throw new ConflictError("A purchase order exists for this RFQ. Cancel it first.");
    }
    await tx.update(schema.rfqs).set({ status: "cancelled", updatedAt: new Date() }).where(eq(schema.rfqs.id, rfq.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "rfq.cancelled", subjectType: "rfq", subjectId: rfq.id, before: { status: rfq.status }, comment: reason, ...ctx.request });
  });
}

/** The selected quotation for a request, if any (used by purchase orders and the request page). */
export async function selectedFor(tx: Tx, requestId: string) {
  const [x] = await tx.select({ rfq: schema.rfqs, q: schema.quotations, supplier: schema.suppliers }).from(schema.rfqs)
    .innerJoin(schema.quotations, eq(schema.quotations.id, schema.rfqs.selectedQuotationId)).innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.quotations.supplierId))
    .where(and(eq(schema.rfqs.requestId, requestId), eq(schema.rfqs.status, "awarded")));
  return x ?? null;
}

// ---------------------------------------------------------------- Council Edition (VIYA companion)
export const REF_LABEL: Record<OfficialRefType, string> = { viya_pr: "VIYA purchase requisition", viya_po: "VIYA purchase order", viya_grn: "VIYA goods received note", viya_pv: "VIYA payment voucher (PV)", viya_payment: "Payment made in VIYA", other: "Other reference" };
export const STAGE_LABEL: Record<CouncilStage, string> = { collecting_quotations: "Collecting quotations", quotation_selected: "Quotation selected", sent_to_viya: "Entered in VIYA", viya_po_issued: "VIYA PO issued", goods_received: "Goods received", sent_for_payment: "PV sent for payment", paid_in_viya: "Paid in VIYA" };
const FINANCE_STAGES: CouncilStage[] = ["sent_for_payment", "paid_in_viya"];
const refSchema = z.object({
  refType: z.enum(["viya_pr", "viya_po", "viya_grn", "viya_pv", "viya_payment", "other"]), refNo: text(1, 80, "Reference number"), refDate: optDate,
  amount: z.union([z.literal(""), moneyInput("Amount")]).optional().transform((v) => v || null), notes: optionalText(1000),
}).refine((v) => v.refType !== "viya_payment" || !!v.amount, { message: "Enter the amount paid in VIYA", path: ["amount"] });

function councilOnly(ctx: OrgContext) {
  if (ctx.org.type !== "council") throw new NotFoundError();
  requireFeature(ctx, "viya_references");
}

export async function addReference(ctx: OrgContext, requestId: string, input: unknown) {
  councilOnly(ctx);
  const d = parse(refSchema, input);
  const finance = d.refType === "viya_pv" || d.refType === "viya_payment";
  requireWrite(ctx, finance ? "council.finance" : "council.references");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, requestId)));
    if (!r) throw new NotFoundError();
    if (!["approved", "in_procurement", "completed"].includes(r.status)) throw new ConflictError("References can be recorded once the request is approved.");
    const dup = await tx.select({ id: schema.officialReferences.id }).from(schema.officialReferences).where(and(eq(schema.officialReferences.refType, d.refType), eq(schema.officialReferences.refNo, d.refNo)));
    if (dup.length) throw new ValidationError("This reference number is already recorded.", { refNo: "Already recorded" });
    const [ref] = await tx.insert(schema.officialReferences).values({ ...d, orgId: ctx.org.id, requestId: r.id, recordedBy: ctx.user.id }).returning();
    if (d.refType === "viya_payment" && d.amount) {
      // Money moved in VIYA: recognise it as spent and paid against this request's budget line.
      await recogniseOnRequest(tx, ctx, r.id, d.amount, { type: "viya_payment", id: ref!.id, memo: `${r.number} paid in VIYA (${d.refNo})` }, { paid: true });
    }
    const autoStage: Partial<Record<OfficialRefType, CouncilStage>> = { viya_pr: "sent_to_viya", viya_po: "viya_po_issued", viya_grn: "goods_received", viya_pv: "sent_for_payment", viya_payment: "paid_in_viya" };
    const s = autoStage[d.refType];
    if (s) await stage(tx, ctx, r.id, s, `${REF_LABEL[d.refType]} ${d.refNo}`);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "council.reference_recorded", subjectType: "purchase_request", subjectId: r.id, after: { type: d.refType, ref: d.refNo, amount: d.amount }, ...ctx.request });
    return ref!.id;
  });
}

export async function removeReference(ctx: OrgContext, refId: string, reason: string) {
  councilOnly(ctx); requireWrite(ctx, "council.references");
  if (reason.trim().length < 3) throw new ValidationError("Give a reason.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [ref] = await tx.select().from(schema.officialReferences).where(eq(schema.officialReferences.id, parse(uuid, refId)));
    if (!ref) throw new NotFoundError();
    if (ref.refType === "viya_payment") throw new ConflictError("Payment records cannot be removed because they are in the budget ledger. Record a correction with your finance team.");
    await tx.delete(schema.officialReferences).where(eq(schema.officialReferences.id, ref.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "council.reference_removed", subjectType: "purchase_request", subjectId: ref.requestId, before: { type: ref.refType, ref: ref.refNo }, comment: reason, ...ctx.request });
  });
}

export async function setCouncilStage(ctx: OrgContext, requestId: string, s: CouncilStage, note: string) {
  councilOnly(ctx);
  if (!(s in STAGE_LABEL)) throw new ValidationError("Unknown stage.");
  requireWrite(ctx, FINANCE_STAGES.includes(s) ? "council.finance" : "council.references");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, requestId)));
    if (!r) throw new NotFoundError();
    if (!["approved", "in_procurement", "completed"].includes(r.status)) throw new ConflictError("Tracking starts once the request is approved.");
    await stage(tx, ctx, r.id, s, note || null);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "council.stage_changed", subjectType: "purchase_request", subjectId: r.id, before: { stage: r.councilStage }, after: { stage: s }, comment: note || null, ...ctx.request });
  });
}

export async function councilTracking(ctx: OrgContext, requestId: string) {
  if (ctx.org.type !== "council" || !ctx.features.has("viya_references")) return null;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const refs = await tx.select({ x: schema.officialReferences, by: schema.users.name }).from(schema.officialReferences).leftJoin(schema.users, eq(schema.users.id, schema.officialReferences.recordedBy))
      .where(eq(schema.officialReferences.requestId, requestId)).orderBy(asc(schema.officialReferences.createdAt));
    const stages = await tx.select({ x: schema.councilStageEvents, by: schema.users.name }).from(schema.councilStageEvents).leftJoin(schema.users, eq(schema.users.id, schema.councilStageEvents.actorUserId))
      .where(eq(schema.councilStageEvents.requestId, requestId)).orderBy(asc(schema.councilStageEvents.id));
    const paid = add(...refs.filter((r) => r.x.refType === "viya_payment").map((r) => r.x.amount));
    return { refs, stages, paid };
  });
}

export async function selectedQuotationFor(ctx: OrgContext, requestId: string) {
  return withTenant(ctx.org.id, ctx.user.id, (tx) => selectedFor(tx, requestId));
}
export async function rfqsForRequest(ctx: OrgContext, requestId: string) {
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.rfqs).where(eq(schema.rfqs.requestId, requestId)).orderBy(desc(schema.rfqs.createdAt)));
}
