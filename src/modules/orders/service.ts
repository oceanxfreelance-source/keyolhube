// Purchase orders (Business Edition) and goods receiving (both editions).
// A PO is approved by someone other than its author; on approval the request's budget commitment
// becomes the PO total. Receiving supports partial deliveries; receipts are never edited.
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import type { PoStatus } from "@/db/schema";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, cmp, m, moneyInput, quantityInput, sub } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { listAttachments } from "@/modules/attachments/service";
import { checkAvailability } from "@/modules/budgets/engine";
import { adjustCommitment } from "@/modules/budgets/spend";
import { lineBalance } from "@/modules/budgets/service";
import { notifyMembers } from "@/modules/notifications/notify";
import { selectedFor } from "@/modules/procurement/service";

const optDate = z.union([z.literal(""), z.iso.date()]).optional().transform((v) => v || null);
async function docNumber(tx: Tx, type: string, prefix: string) {
  const y = new Date().getFullYear();
  const n = Number(((await tx.execute(sql`select next_doc_number(${type}, ${y}) as n`)).rows[0] as { n: number }).n);
  return `${prefix}-${y}-${String(n).padStart(4, "0")}`;
}
async function event(tx: Tx, ctx: OrgContext, requestId: string, status: string, action: string, comment?: string | null) {
  await tx.insert(schema.requestEvents).values({ orgId: ctx.org.id, requestId, fromStatus: status, toStatus: status, action, actorUserId: ctx.user.id, comment: comment ?? null });
}
function business(ctx: OrgContext) {
  if (ctx.org.type === "council") throw new NotFoundError();
  requireFeature(ctx, "purchase_orders");
}
export const PO_STATUS_LABEL: Record<PoStatus, string> = { draft: "Draft", pending_approval: "Awaiting approval", approved: "Approved", issued: "Issued", partially_received: "Partly received", received: "Received", closed: "Closed", cancelled: "Cancelled" };
const PO_VIEW = ["po.manage", "po.approve", "po.issue", "receiving.record", "invoices.manage", "invoices.verify", "payments.record"];

// ---------------------------------------------------------------- purchase orders
const lineSchema = z.object({ requestItemId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null), description: text(1, 500, "Description"), quantity: quantityInput(), unit: z.string().trim().max(30).optional().transform((v) => v || "each"), unitPrice: moneyInput("Unit price", { allowZero: true }) });
const poSchema = z.object({
  supplierId: uuid, deliveryDate: optDate, deliveryAddress: optionalText(500), paymentTerms: optionalText(120), terms: optionalText(4000), notes: optionalText(2000),
  taxAmount: z.union([z.literal(""), moneyInput("Tax", { allowZero: true })]).optional().transform((v) => v || "0.00"),
  lines: z.array(lineSchema).min(1, "Add at least one line").max(200),
});

/** Draft a PO for an approved request, pre-filled from the selected quotation when there is one. */
export async function draftFromRequest(ctx: OrgContext, requestId: string) {
  business(ctx); requireWrite(ctx, "po.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, requestId))).for("update");
    if (!r) throw new NotFoundError();
    if (!["approved", "in_procurement"].includes(r.status)) throw new ConflictError("Purchase orders can only be raised for approved requests.");
    const existing = await tx.select({ id: schema.purchaseOrders.id }).from(schema.purchaseOrders).where(and(eq(schema.purchaseOrders.requestId, r.id), sql`${schema.purchaseOrders.status} <> 'cancelled'`));
    if (existing.length) throw new ConflictError("This request already has a purchase order.");
    const sel = await selectedFor(tx, r.id);
    if (!sel && ctx.features.has("quotations") && (await tx.select({ id: schema.rfqs.id }).from(schema.rfqs).where(and(eq(schema.rfqs.requestId, r.id), inArray(schema.rfqs.status, ["open", "evaluating"])))).length)
      throw new ConflictError("An RFQ is still open for this request. Record the supplier selection first.");
    if (!sel) throw new ValidationError("Select a supplier first (through an RFQ), or create the PO with a supplier using the form.");
    if (sel.supplier.status === "blocked") throw new ConflictError("The selected supplier is blocked.");
    const lines = await tx.select().from(schema.quotationItems).where(eq(schema.quotationItems.quotationId, sel.q.id)).orderBy(asc(schema.quotationItems.lineNo));
    return insertPo(tx, ctx, r, { supplierId: sel.supplier.id, rfqId: sel.rfq.id, quotationId: sel.q.id, taxAmount: sel.q.taxAmount, paymentTerms: sel.q.paymentTerms ?? sel.supplier.paymentTerms, deliveryDate: null, deliveryAddress: null, terms: null, notes: null,
      lines: lines.map((l) => ({ requestItemId: l.requestItemId, description: l.description, quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice })) });
  });
}

/** Create a PO directly (when quotations are not used), choosing the supplier and lines. */
export async function createPo(ctx: OrgContext, requestId: string, input: unknown) {
  business(ctx); requireWrite(ctx, "po.manage");
  const d = parse(poSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, requestId))).for("update");
    if (!r) throw new NotFoundError();
    if (!["approved", "in_procurement"].includes(r.status)) throw new ConflictError("Purchase orders can only be raised for approved requests.");
    const existing = await tx.select({ id: schema.purchaseOrders.id }).from(schema.purchaseOrders).where(and(eq(schema.purchaseOrders.requestId, r.id), sql`${schema.purchaseOrders.status} <> 'cancelled'`));
    if (existing.length) throw new ConflictError("This request already has a purchase order.");
    const [s] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, d.supplierId));
    if (!s || s.status !== "active") throw new ValidationError("Choose an active supplier.", { supplierId: "Not active" });
    return insertPo(tx, ctx, r, { ...d, rfqId: null, quotationId: null });
  });
}

async function insertPo(tx: Tx, ctx: OrgContext, r: typeof schema.purchaseRequests.$inferSelect, d: { supplierId: string; rfqId: string | null; quotationId: string | null; taxAmount: string; paymentTerms: string | null; deliveryDate: string | null; deliveryAddress: string | null; terms: string | null; notes: string | null; lines: z.infer<typeof lineSchema>[] }) {
  const number = await docNumber(tx, "purchase_order", "PO");
  const subtotal = add(...d.lines.map((l) => m(l.quantity).times(m(l.unitPrice)).round(2).toFixed(2)));
  const { lines, ...fields } = d;
  const [po] = await tx.insert(schema.purchaseOrders).values({ ...fields, orgId: ctx.org.id, number, requestId: r.id, currency: r.currency, subtotal, createdBy: ctx.user.id }).returning();
  await tx.insert(schema.poLines).values(lines.map((l, i) => ({ orgId: ctx.org.id, poId: po!.id, lineNo: i + 1, requestItemId: l.requestItemId, description: l.description, quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice, receivedQty: "0" })));
  if (r.status === "approved") {
    await tx.update(schema.purchaseRequests).set({ status: "in_procurement", updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, r.id));
    await tx.insert(schema.requestEvents).values({ orgId: ctx.org.id, requestId: r.id, fromStatus: "approved", toStatus: "in_procurement", action: "in_procurement", actorUserId: ctx.user.id, comment: `${number} drafted` });
  }
  await event(tx, ctx, r.id, "in_procurement", "po_drafted", number);
  await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "po.created", subjectType: "purchase_order", subjectId: po!.id, after: { number, request: r.number, subtotal, tax: d.taxAmount, lines: lines.length }, ...ctx.request });
  return po!.id;
}

export async function updatePo(ctx: OrgContext, id: string, input: unknown) {
  business(ctx); requireWrite(ctx, "po.manage");
  const d = parse(poSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, parse(uuid, id))).for("update");
    if (!po) throw new NotFoundError();
    if (po.status !== "draft") throw new ConflictError("Only draft purchase orders can be changed.");
    const [s] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, d.supplierId));
    if (!s || s.status !== "active") throw new ValidationError("Choose an active supplier.", { supplierId: "Not active" });
    const subtotal = add(...d.lines.map((l) => m(l.quantity).times(m(l.unitPrice)).round(2).toFixed(2)));
    const { lines, ...fields } = d;
    await tx.update(schema.purchaseOrders).set({ ...fields, subtotal, updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, po.id));
    await tx.delete(schema.poLines).where(eq(schema.poLines.poId, po.id));
    await tx.insert(schema.poLines).values(lines.map((l, i) => ({ orgId: ctx.org.id, poId: po.id, lineNo: i + 1, requestItemId: l.requestItemId, description: l.description, quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice, receivedQty: "0" })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "po.updated", subjectType: "purchase_order", subjectId: po.id, before: { subtotal: po.subtotal, tax: po.taxAmount, supplier: po.supplierId }, after: { subtotal, tax: d.taxAmount, supplier: d.supplierId }, ...ctx.request });
  });
}

async function loadPo(tx: Tx, id: string) {
  const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, parse(uuid, id))).for("update");
  if (!po) throw new NotFoundError("Purchase order not found.");
  return po;
}

export async function submitPo(ctx: OrgContext, id: string) {
  business(ctx); requireWrite(ctx, "po.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const po = await loadPo(tx, id);
    if (po.status !== "draft") throw new ConflictError("Already submitted.");
    await tx.update(schema.purchaseOrders).set({ status: "pending_approval", submittedAt: new Date(), updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, po.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "po.submitted", subjectType: "purchase_order", subjectId: po.id, after: { total: po.total }, ...ctx.request });
    if (!ctx.approvalsRequired) {
      // Approvals are switched off by the owner: the PO is approved straight away (budget checks still apply).
      await approvePo(tx, ctx, { ...po, status: "pending_approval" }, "Approvals switched off by the owner", true);
      return;
    }
    const approvers = await tx.execute(sql`select distinct mr.member_id from member_roles mr join role_permissions rp on rp.role_id = mr.role_id join organisation_members om on om.id = mr.member_id
      where om.status = 'active' and om.user_id <> ${ctx.user.id} and (rp.permission_key = 'po.approve' or exists (select 1 from roles r where r.id = mr.role_id and r.key = 'owner'))`);
    await notifyMembers(tx, ctx.org.id, (approvers.rows as { member_id: string }[]).map((x) => x.member_id), { type: "po_approval", title: `PO to approve: ${po.number}`, body: `${po.currency} ${po.total}`, link: `/o/${ctx.org.slug}/purchase-orders/${po.id}` });
  });
}

export async function decidePo(ctx: OrgContext, id: string, approve: boolean, comment: string) {
  business(ctx); requireWrite(ctx, "po.approve");
  if (!approve && comment.trim().length < 3) throw new ValidationError("Give a reason for sending it back.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const po = await loadPo(tx, id);
    if (po.status !== "pending_approval") throw new ConflictError("This purchase order is not awaiting approval.");
    const own = po.createdBy === ctx.user.id;
    if (own && ctx.approvalsRequired) throw new ForbiddenError("You cannot approve a purchase order you created.");
    if (!approve) {
      await tx.update(schema.purchaseOrders).set({ status: "draft", updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, po.id));
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "po.returned", subjectType: "purchase_order", subjectId: po.id, comment, ...ctx.request });
      return;
    }
    await approvePo(tx, ctx, po, comment, own);
  });
}

async function approvePo(tx: Tx, ctx: OrgContext, po: typeof schema.purchaseOrders.$inferSelect, comment: string, waived: boolean) {
  const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, po.requestId));
  if (r!.budgetLineId) {
    const delta = sub(po.total!, r!.committedAmount);
    if (m(delta).gt(0)) {
      const [line] = await tx.select().from(schema.budgetLines).where(eq(schema.budgetLines.id, r!.budgetLineId));
      const check = checkAvailability(await lineBalance(tx, r!.budgetLineId), delta, line!.controlMode, line!.status);
      if (!check.ok) throw new ConflictError(`The PO is ${po.currency} ${delta} more than the approved amount and the budget cannot cover it: ${check.message}`);
    }
    await adjustCommitment(tx, ctx, r!.id, po.total!, { type: "purchase_order", id: po.id, memo: `${po.number} approved (commitment set to PO total)` });
  }
  await tx.update(schema.purchaseOrders).set({ status: "approved", approvedBy: ctx.user.id, approvedAt: new Date(), approvalWaived: waived, updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, po.id));
  await event(tx, ctx, po.requestId, r!.status, "po_approved", `${po.number} · ${po.currency} ${po.total}${waived ? " (approvals switched off)" : ""}`);
  await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: waived ? "po.approved_without_approval" : "po.approved", subjectType: "purchase_order", subjectId: po.id, after: { total: po.total, previousCommitment: r!.committedAmount, approvalWaived: waived }, comment: comment || null, ...ctx.request });
}

export async function issuePo(ctx: OrgContext, id: string) {
  business(ctx); requireWrite(ctx, "po.issue");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const po = await loadPo(tx, id);
    if (po.status !== "approved") throw new ConflictError("Only approved purchase orders can be issued.");
    await tx.update(schema.purchaseOrders).set({ status: "issued", issuedBy: ctx.user.id, issuedAt: new Date(), updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, po.id));
    await event(tx, ctx, po.requestId, "in_procurement", "po_issued", po.number);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "po.issued", subjectType: "purchase_order", subjectId: po.id, ...ctx.request });
  });
}

export async function cancelPo(ctx: OrgContext, id: string, reason: string) {
  business(ctx); requireWrite(ctx, "po.manage");
  if (reason.trim().length < 3) throw new ValidationError("Give a reason.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const po = await loadPo(tx, id);
    if (["cancelled", "closed", "received"].includes(po.status)) throw new ConflictError("This purchase order cannot be cancelled.");
    const got = await tx.select({ id: schema.goodsReceipts.id }).from(schema.goodsReceipts).where(eq(schema.goodsReceipts.poId, po.id)).limit(1);
    if (got.length) throw new ConflictError("Goods have been received against this PO, so it cannot be cancelled. Close it instead.");
    const inv = await tx.execute(sql`select 1 from information_schema.tables where table_name = 'invoices'`);
    if (inv.rows.length && (await tx.execute(sql`select 1 from invoices where po_id = ${po.id} and status <> 'cancelled' limit 1`)).rows.length) throw new ConflictError("Invoices exist for this PO.");
    await tx.update(schema.purchaseOrders).set({ status: "cancelled", cancelReason: reason, updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, po.id));
    await event(tx, ctx, po.requestId, "in_procurement", "po_cancelled", `${po.number}: ${reason}`);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "po.cancelled", subjectType: "purchase_order", subjectId: po.id, before: { status: po.status }, comment: reason, ...ctx.request });
  });
}

export async function closePo(ctx: OrgContext, id: string, reason: string) {
  business(ctx); requireWrite(ctx, "po.manage");
  if (reason.trim().length < 3) throw new ValidationError("Give a reason.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const po = await loadPo(tx, id);
    if (!["issued", "partially_received", "received"].includes(po.status)) throw new ConflictError("Only issued purchase orders can be closed.");
    await tx.update(schema.purchaseOrders).set({ status: "closed", updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, po.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "po.closed", subjectType: "purchase_order", subjectId: po.id, before: { status: po.status }, comment: reason, ...ctx.request });
  });
}

export async function listPos(ctx: OrgContext, f: { status?: string } = {}) {
  business(ctx);
  if (!PO_VIEW.some((p) => ctx.permissions.has(p))) throw new ForbiddenError();
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select({ po: schema.purchaseOrders, supplier: schema.suppliers.name, request: schema.purchaseRequests.number }).from(schema.purchaseOrders)
    .innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.purchaseOrders.supplierId)).innerJoin(schema.purchaseRequests, eq(schema.purchaseRequests.id, schema.purchaseOrders.requestId))
    .where(f.status ? eq(schema.purchaseOrders.status, f.status as PoStatus) : undefined).orderBy(desc(schema.purchaseOrders.createdAt)).limit(300));
}

export async function getPo(ctx: OrgContext, id: string) {
  business(ctx);
  if (!PO_VIEW.some((p) => ctx.permissions.has(p))) throw new ForbiddenError();
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, parse(uuid, id)));
    if (!po) throw new NotFoundError("Purchase order not found.");
    const lines = await tx.select().from(schema.poLines).where(eq(schema.poLines.poId, po.id)).orderBy(asc(schema.poLines.lineNo));
    const [supplier] = await tx.select().from(schema.suppliers).where(eq(schema.suppliers.id, po.supplierId));
    const [request] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, po.requestId));
    const people = await tx.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, [po.createdBy, po.approvedBy, po.issuedBy].filter((x): x is string => !!x)));
    const receipts = await receiptsFor(tx, { poId: po.id });
    const attachments = await listAttachments(tx, "purchase_order", po.id);
    const name = (u: string | null) => people.find((p) => p.id === u)?.name ?? null;
    const { bankDetailsEnc: _b, ...sup } = supplier!; void _b;
    return { po, lines, supplier: sup, request: request!, createdBy: name(po.createdBy), approvedBy: name(po.approvedBy), issuedBy: name(po.issuedBy), receipts, attachments };
  });
}

export async function posForRequest(ctx: OrgContext, requestId: string) {
  if (ctx.org.type === "council" || !ctx.features.has("purchase_orders")) return [];
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.requestId, requestId)).orderBy(desc(schema.purchaseOrders.createdAt)));
}

// ---------------------------------------------------------------- goods receiving
const receiptLine = z.object({
  poLineId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null), requestItemId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
  quantityReceived: z.union([z.literal(""), quantityInput("Received")]).optional().transform((v) => v || "0"),
  quantityRejected: z.union([z.literal(""), quantityInput("Rejected")]).optional().transform((v) => v || "0"),
  conditionNote: optionalText(500),
});
const receiptSchema = z.object({ receivedOn: z.iso.date("Enter a valid date"), deliveryNoteNo: optionalText(80), notes: optionalText(2000), lines: z.array(receiptLine).min(1) })
  .refine((v) => v.receivedOn <= new Date(Date.now() + 86400000).toISOString().slice(0, 10), { message: "The date cannot be in the future", path: ["receivedOn"] });

async function receivedByRequestItem(tx: Tx, requestId: string) {
  const r = await tx.execute(sql`select l.request_item_id, coalesce(sum(l.quantity_received), 0)::text as q from goods_receipt_lines l join goods_receipts g on g.id = l.receipt_id
    where g.request_id = ${requestId} and l.request_item_id is not null and g.po_id is null group by l.request_item_id`);
  return new Map((r.rows as { request_item_id: string; q: string }[]).map((x) => [x.request_item_id, x.q]));
}

/** What can still be received: PO lines (companies) or request items (councils). */
export async function receivable(ctx: OrgContext, target: { poId?: string; requestId?: string }) {
  requireFeature(ctx, "receiving");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    if (target.poId) {
      const lines = await tx.select().from(schema.poLines).where(eq(schema.poLines.poId, parse(uuid, target.poId))).orderBy(asc(schema.poLines.lineNo));
      return lines.map((l) => ({ poLineId: l.id, requestItemId: l.requestItemId, description: l.description, unit: l.unit, ordered: l.quantity, received: l.receivedQty, outstanding: m(l.quantity).minus(m(l.receivedQty)).toFixed(3) }));
    }
    const items = await tx.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, parse(uuid, target.requestId!))).orderBy(asc(schema.purchaseRequestItems.lineNo));
    const got = await receivedByRequestItem(tx, target.requestId!);
    return items.map((i) => ({ poLineId: null, requestItemId: i.id, description: i.description, unit: i.unit, ordered: i.quantity, received: m(got.get(i.id) ?? "0").toFixed(3), outstanding: m(i.quantity).minus(m(got.get(i.id) ?? "0")).toFixed(3) }));
  });
}

export async function recordReceipt(ctx: OrgContext, target: { poId?: string; requestId?: string }, input: unknown) {
  requireFeature(ctx, "receiving"); requireWrite(ctx, "receiving.record");
  const d = parse(receiptSchema, input);
  const lines = d.lines.filter((l) => m(l.quantityReceived).gt(0) || m(l.quantityRejected).gt(0));
  if (!lines.length) throw new ValidationError("Enter the quantity received for at least one line.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    let requestId: string, poId: string | null = null, poNumber = "";
    const desc = new Map<string, string>();
    if (target.poId) {
      if (ctx.org.type === "council") throw new NotFoundError();
      const po = await loadPo(tx, target.poId);
      if (!["issued", "partially_received"].includes(po.status)) throw new ConflictError("Goods can only be received against an issued purchase order.");
      requestId = po.requestId; poId = po.id; poNumber = po.number;
      const poLines = await tx.select().from(schema.poLines).where(eq(schema.poLines.poId, po.id)).for("update");
      for (const l of lines) {
        const pl = poLines.find((x) => x.id === l.poLineId);
        if (!pl) throw new ValidationError("A line does not belong to this purchase order.");
        const outstanding = m(pl.quantity).minus(m(pl.receivedQty));
        if (m(l.quantityReceived).gt(outstanding)) throw new ValidationError(`Line ${pl.lineNo}: only ${outstanding.toFixed(3).replace(/\.?0+$/, "")} ${pl.unit} still to receive.`);
        desc.set(pl.id, pl.description);
      }
    } else {
      if (ctx.org.type !== "council") throw new ValidationError("Receive goods against the purchase order.");
      const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, parse(uuid, target.requestId!))).for("update");
      if (!r) throw new NotFoundError();
      if (!["approved", "in_procurement"].includes(r.status)) throw new ConflictError("Goods can only be received for approved requests.");
      requestId = r.id;
      const items = await tx.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.requestId, r.id));
      const got = await receivedByRequestItem(tx, r.id);
      for (const l of lines) {
        const it = items.find((x) => x.id === l.requestItemId);
        if (!it) throw new ValidationError("A line does not belong to this request.");
        const outstanding = m(it.quantity).minus(m(got.get(it.id) ?? "0"));
        if (m(l.quantityReceived).gt(outstanding)) throw new ValidationError(`Line ${it.lineNo}: only ${outstanding.toFixed(3).replace(/\.?0+$/, "")} ${it.unit} still to receive.`);
        desc.set(it.id, it.description);
      }
    }
    const number = await docNumber(tx, "goods_receipt", "GRN");
    const [g] = await tx.insert(schema.goodsReceipts).values({ orgId: ctx.org.id, number, requestId, poId, receivedOn: d.receivedOn, deliveryNoteNo: d.deliveryNoteNo, notes: d.notes, receivedBy: ctx.user.id }).returning();
    await tx.insert(schema.goodsReceiptLines).values(lines.map((l) => ({ orgId: ctx.org.id, receiptId: g!.id, poLineId: l.poLineId, requestItemId: poId ? null : l.requestItemId, description: desc.get((l.poLineId ?? l.requestItemId)!)!, quantityReceived: l.quantityReceived, quantityRejected: l.quantityRejected, conditionNote: l.conditionNote })));
    if (poId) {
      for (const l of lines) if (m(l.quantityReceived).gt(0)) await tx.update(schema.poLines).set({ receivedQty: sql`${schema.poLines.receivedQty} + ${l.quantityReceived}::numeric` }).where(eq(schema.poLines.id, l.poLineId!));
      const after = await tx.select().from(schema.poLines).where(eq(schema.poLines.poId, poId));
      const full = after.every((x) => cmp(x.receivedQty, x.quantity) >= 0);
      await tx.update(schema.purchaseOrders).set({ status: full ? "received" : "partially_received", updatedAt: new Date() }).where(eq(schema.purchaseOrders.id, poId));
    } else if (ctx.org.type === "council") {
      await tx.update(schema.purchaseRequests).set({ councilStage: "goods_received", updatedAt: new Date() }).where(eq(schema.purchaseRequests.id, requestId));
      await tx.insert(schema.councilStageEvents).values({ orgId: ctx.org.id, requestId, stage: "goods_received", note: number, actorUserId: ctx.user.id });
    }
    await event(tx, ctx, requestId, "in_procurement", "goods_received", `${number}${poNumber ? ` against ${poNumber}` : ""}`);
    const rejected = lines.some((l) => m(l.quantityRejected).gt(0));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "goods.received", subjectType: "goods_receipt", subjectId: g!.id, after: { number, po: poNumber || null, lines: lines.map((l) => ({ received: l.quantityReceived, rejected: l.quantityRejected })) }, ...ctx.request });
    const [req] = await tx.select({ requester: schema.purchaseRequests.requesterMemberId, number: schema.purchaseRequests.number }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, requestId));
    await notifyMembers(tx, ctx.org.id, [req!.requester], { type: "goods_received", title: `Goods received: ${req!.number}`, body: rejected ? `${number} (some items rejected)` : number, link: `/o/${ctx.org.slug}/requests/${requestId}` });
    return g!.id;
  });
}

export async function receiptsFor(tx: Tx, f: { poId?: string; requestId?: string }) {
  const rs = await tx.select({ g: schema.goodsReceipts, by: schema.users.name }).from(schema.goodsReceipts).leftJoin(schema.users, eq(schema.users.id, schema.goodsReceipts.receivedBy))
    .where(f.poId ? eq(schema.goodsReceipts.poId, f.poId) : eq(schema.goodsReceipts.requestId, f.requestId!)).orderBy(asc(schema.goodsReceipts.createdAt));
  const lines = rs.length ? await tx.select().from(schema.goodsReceiptLines).where(inArray(schema.goodsReceiptLines.receiptId, rs.map((r) => r.g.id))) : [];
  return rs.map((r) => ({ ...r, lines: lines.filter((l) => l.receiptId === r.g.id) }));
}
export async function receiptsForRequest(ctx: OrgContext, requestId: string) {
  if (!ctx.features.has("receiving")) return [];
  return withTenant(ctx.org.id, ctx.user.id, (tx) => receiptsFor(tx, { requestId }));
}

/** Receiving queue: issued POs (companies) or approved requests in procurement (councils). */
export async function receivingQueue(ctx: OrgContext) {
  requireFeature(ctx, "receiving");
  if (!["receiving.record", "po.manage"].some((p) => ctx.permissions.has(p))) throw new ForbiddenError();
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const recent = await tx.select({ g: schema.goodsReceipts, request: schema.purchaseRequests.number, by: schema.users.name }).from(schema.goodsReceipts)
      .innerJoin(schema.purchaseRequests, eq(schema.purchaseRequests.id, schema.goodsReceipts.requestId)).leftJoin(schema.users, eq(schema.users.id, schema.goodsReceipts.receivedBy))
      .orderBy(desc(schema.goodsReceipts.createdAt)).limit(50);
    if (ctx.org.type === "council") {
      const reqs = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.status, "in_procurement")).orderBy(asc(schema.purchaseRequests.approvedAt));
      return { pos: [], requests: reqs, recent };
    }
    const pos = await tx.select({ po: schema.purchaseOrders, supplier: schema.suppliers.name }).from(schema.purchaseOrders).innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.purchaseOrders.supplierId))
      .where(inArray(schema.purchaseOrders.status, ["issued", "partially_received"])).orderBy(asc(schema.purchaseOrders.deliveryDate));
    return { pos, requests: [], recent };
  });
}
