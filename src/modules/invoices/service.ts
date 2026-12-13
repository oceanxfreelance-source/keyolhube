// Supplier invoices (three-way matched) and payment records. Business Edition only.
// Separation of duties: whoever enters an invoice cannot approve it (also enforced in the database).
// Payments are records of money paid outside OceanX; nothing here moves money.
import { and, asc, desc, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import type { InvoiceStatus } from "@/db/schema";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, cmp, m, moneyInput, neg, quantityInput, sub } from "@/lib/money";
import { optionalText, parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { listAttachments } from "@/modules/attachments/service";
import { payOnRequest, recogniseOnRequest } from "@/modules/budgets/spend";
import { postLedger } from "@/modules/budgets/service";
import { threeWayMatch } from "./match";

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = { received: "Awaiting approval", approved: "Approved for payment", partially_paid: "Partly paid", paid: "Paid", rejected: "Rejected", cancelled: "Cancelled" };
export const METHOD_LABEL = { bank_transfer: "Bank transfer", cheque: "Cheque", cash: "Cash", card: "Card", other: "Other" } as const;
const VIEW = ["invoices.manage", "invoices.verify", "payments.record"];
function business(ctx: OrgContext) {
  if (ctx.org.type === "council") throw new NotFoundError();
  requireFeature(ctx, "invoices");
}
async function docNumber(tx: Tx, type: string, prefix: string) {
  const y = new Date().getFullYear();
  const n = Number(((await tx.execute(sql`select next_doc_number(${type}, ${y}) as n`)).rows[0] as { n: number }).n);
  return `${prefix}-${y}-${String(n).padStart(4, "0")}`;
}
const iso = z.iso.date("Enter a valid date");
const optDate = z.union([z.literal(""), iso]).optional().transform((v) => v || null);

async function matchFor(tx: Tx, poId: string, lines: { lineNo: number; poLineId: string | null; quantity: string; unitPrice: string }[], invoiceTotal: string, excludeInvoiceId?: string) {
  const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, poId));
  const poLines = await tx.select().from(schema.poLines).where(eq(schema.poLines.poId, poId));
  const others = await tx.select({ id: schema.invoices.id, total: schema.invoices.total }).from(schema.invoices)
    .where(and(eq(schema.invoices.poId, poId), notInArray(schema.invoices.status, ["cancelled", "rejected"]), ...(excludeInvoiceId ? [ne(schema.invoices.id, excludeInvoiceId)] : [])));
  const prevLines = others.length ? await tx.select().from(schema.invoiceLines).where(inArray(schema.invoiceLines.invoiceId, others.map((o) => o.id))) : [];
  const prev = new Map<string, string>();
  for (const l of prevLines) if (l.poLineId) prev.set(l.poLineId, m(prev.get(l.poLineId) ?? "0").plus(m(l.quantity)).toFixed(3));
  return threeWayMatch({ poLines: poLines.map((p) => ({ id: p.id, lineNo: p.lineNo, quantity: p.quantity, unitPrice: p.unitPrice, receivedQty: p.receivedQty })), invoiceLines: lines, previouslyInvoiced: prev, poTotal: po!.total!, previouslyInvoicedTotal: add(...others.map((o) => o.total)), invoiceTotal });
}

// ---------------------------------------------------------------- invoices
const lineSchema = z.object({ poLineId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null), description: text(1, 500, "Description"), quantity: quantityInput(), unitPrice: moneyInput("Unit price", { allowZero: true }) });
const invoiceSchema = z.object({
  poId: uuid, supplierInvoiceNo: text(1, 80, "Supplier invoice number"), invoiceDate: iso, dueDate: optDate, notes: optionalText(2000),
  taxAmount: z.union([z.literal(""), moneyInput("Tax", { allowZero: true })]).optional().transform((v) => v || "0.00"),
  lines: z.array(lineSchema).min(1, "Add at least one line").max(200),
}).refine((v) => !v.dueDate || v.dueDate >= v.invoiceDate, { message: "The due date cannot be before the invoice date", path: ["dueDate"] });

export async function enterInvoice(ctx: OrgContext, input: unknown) {
  business(ctx); requireWrite(ctx, "invoices.manage");
  const d = parse(invoiceSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, d.poId)).for("update");
    if (!po) throw new NotFoundError("Purchase order not found.");
    if (!["issued", "partially_received", "received", "closed"].includes(po.status)) throw new ConflictError("Invoices can only be entered against an issued purchase order.");
    const dup = await tx.select({ number: schema.invoices.number }).from(schema.invoices)
      .where(and(eq(schema.invoices.supplierId, po.supplierId), sql`lower(${schema.invoices.supplierInvoiceNo}) = lower(${d.supplierInvoiceNo})`, ne(schema.invoices.status, "cancelled")));
    if (dup.length) throw new ValidationError(`This supplier invoice number is already entered (${dup[0]!.number}). Possible duplicate.`, { supplierInvoiceNo: "Duplicate" });
    const poLineIds = new Set((await tx.select({ id: schema.poLines.id }).from(schema.poLines).where(eq(schema.poLines.poId, po.id))).map((x) => x.id));
    if (d.lines.some((l) => l.poLineId && !poLineIds.has(l.poLineId))) throw new ValidationError("A line refers to a different purchase order.");
    const subtotal = add(...d.lines.map((l) => m(l.quantity).times(m(l.unitPrice)).round(2).toFixed(2)));
    const total = add(subtotal, d.taxAmount);
    const lines = d.lines.map((l, i) => ({ ...l, lineNo: i + 1 }));
    const match = await matchFor(tx, po.id, lines, total);
    const number = await docNumber(tx, "invoice", "INV");
    const [inv] = await tx.insert(schema.invoices).values({ orgId: ctx.org.id, number, supplierInvoiceNo: d.supplierInvoiceNo, supplierId: po.supplierId, poId: po.id, requestId: po.requestId, invoiceDate: d.invoiceDate, dueDate: d.dueDate,
      currency: po.currency, subtotal, taxAmount: d.taxAmount, matchStatus: match.status, matchIssues: match.issues, notes: d.notes, enteredBy: ctx.user.id }).returning();
    await tx.insert(schema.invoiceLines).values(lines.map((l) => ({ orgId: ctx.org.id, invoiceId: inv!.id, lineNo: l.lineNo, poLineId: l.poLineId, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "invoice.entered", subjectType: "invoice", subjectId: inv!.id, after: { number, supplierInvoiceNo: d.supplierInvoiceNo, po: po.number, total, match: match.status, issues: match.issues.map((i) => i.code) }, ...ctx.request });
    return inv!.id;
  });
}

/** Re-run the match (e.g. after more goods were received). Only while awaiting approval. */
export async function rematch(ctx: OrgContext, id: string) {
  business(ctx); requireWrite(ctx, "invoices.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [inv] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, parse(uuid, id))).for("update");
    if (!inv) throw new NotFoundError();
    if (inv.status !== "received") throw new ConflictError("Only invoices awaiting approval can be re-checked.");
    const lines = await tx.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, inv.id));
    const match = await matchFor(tx, inv.poId, lines, inv.total!, inv.id);
    await tx.update(schema.invoices).set({ matchStatus: match.status, matchIssues: match.issues, updatedAt: new Date() }).where(eq(schema.invoices.id, inv.id));
    if (match.status !== inv.matchStatus) await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "invoice.rematched", subjectType: "invoice", subjectId: inv.id, before: { match: inv.matchStatus }, after: { match: match.status }, ...ctx.request });
    return match.status;
  });
}

const decideSchema = z.object({ decision: z.enum(["approve", "reject"]), overrideReason: z.string().trim().max(2000).optional().default(""), comment: z.string().trim().max(2000).optional().default("") });
export async function decideInvoice(ctx: OrgContext, id: string, input: unknown) {
  business(ctx); requireWrite(ctx, "invoices.verify");
  const d = parse(decideSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [inv] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, parse(uuid, id))).for("update");
    if (!inv) throw new NotFoundError();
    if (inv.status !== "received") throw new ConflictError("This invoice has already been decided.");
    const own = inv.enteredBy === ctx.user.id;
    if (own && ctx.approvalsRequired) throw new ForbiddenError("You entered this invoice, so someone else must approve it.");
    if (d.decision === "reject") {
      if (d.comment.length < 3) throw new ValidationError("Give a reason for rejecting.", { comment: "Required" });
      await tx.update(schema.invoices).set({ status: "rejected", rejectedReason: d.comment, updatedAt: new Date() }).where(eq(schema.invoices.id, inv.id));
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "invoice.rejected", subjectType: "invoice", subjectId: inv.id, comment: d.comment, ...ctx.request });
      return;
    }
    // Re-check at the moment of approval: receipts or other invoices may have changed.
    const lines = await tx.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, inv.id));
    const match = await matchFor(tx, inv.poId, lines, inv.total!, inv.id);
    if (match.status === "discrepancy" && d.overrideReason.length < 10)
      throw new ValidationError("This invoice does not match the PO and goods received. To approve it anyway, explain why (at least 10 characters).", { overrideReason: "Explanation required" });
    await tx.update(schema.invoices).set({ status: "approved", matchStatus: match.status, matchIssues: match.issues, overrideReason: match.status === "discrepancy" ? d.overrideReason : null, approvedBy: ctx.user.id, approvedAt: new Date(), approvalWaived: own, updatedAt: new Date() }).where(eq(schema.invoices.id, inv.id));
    // Approved invoice = expenditure against the request's budget line (commitment released up to what remains).
    await recogniseOnRequest(tx, ctx, inv.requestId, inv.total!, { type: "invoice", id: inv.id, memo: `${inv.number} (${inv.supplierInvoiceNo}) approved` });
    await tx.insert(schema.requestEvents).values({ orgId: ctx.org.id, requestId: inv.requestId, fromStatus: "in_procurement", toStatus: "in_procurement", action: "invoice_approved", actorUserId: ctx.user.id, comment: `${inv.number} · ${inv.currency} ${inv.total}` });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: own ? "invoice.approved_without_approval" : match.status === "matched" ? "invoice.approved" : "invoice.approved_with_override", subjectType: "invoice", subjectId: inv.id,
      after: { total: inv.total, match: match.status, issues: match.issues.map((i) => i.code), approvalWaived: own }, comment: match.status === "discrepancy" ? d.overrideReason : d.comment || null, ...ctx.request });
  });
}

export async function cancelInvoice(ctx: OrgContext, id: string, reason: string) {
  business(ctx); requireWrite(ctx, "invoices.manage");
  if (reason.trim().length < 3) throw new ValidationError("Give a reason.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [inv] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, parse(uuid, id))).for("update");
    if (!inv) throw new NotFoundError();
    if (inv.status !== "received" && inv.status !== "approved") throw new ConflictError("Only unpaid invoices can be cancelled.");
    const paid = await tx.select({ id: schema.payments.id }).from(schema.payments).where(and(eq(schema.payments.invoiceId, inv.id), eq(schema.payments.status, "recorded"))).limit(1);
    if (paid.length) throw new ConflictError("Void the payments first.");
    if (inv.status === "approved") {
      // Reverse the expenditure; the amount goes back into the request's commitment.
      const [r] = await tx.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, inv.requestId)).for("update");
      if (r?.budgetLineId) {
        // Restore exactly the commitment this invoice released when it was approved.
        const rel = await tx.select({ t: sql<string>`coalesce(sum(${schema.budgetLedger.amount}), 0)::text` }).from(schema.budgetLedger)
          .where(and(eq(schema.budgetLedger.sourceType, "invoice"), eq(schema.budgetLedger.sourceId, inv.id), eq(schema.budgetLedger.entryType, "commitment_release")));
        const released = m(rel[0]!.t).abs().toFixed(2);
        await postLedger(tx, ctx, r.budgetLineId, [
          { entryType: "expenditure", amount: neg(inv.total!), sourceType: "invoice_reversal", sourceId: inv.id, memo: `${inv.number} cancelled` },
          { entryType: "commitment", amount: released, sourceType: "invoice_reversal", sourceId: inv.id, memo: `${inv.number} cancelled` },
        ]);
        await tx.update(schema.purchaseRequests).set({ committedAmount: add(r.committedAmount, released) }).where(eq(schema.purchaseRequests.id, r.id));
      }
    }
    await tx.update(schema.invoices).set({ status: "cancelled", cancelReason: reason, updatedAt: new Date() }).where(eq(schema.invoices.id, inv.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "invoice.cancelled", subjectType: "invoice", subjectId: inv.id, before: { status: inv.status }, comment: reason, ...ctx.request });
  });
}

export async function listInvoices(ctx: OrgContext, f: { status?: string } = {}) {
  business(ctx);
  if (!VIEW.some((p) => ctx.permissions.has(p))) throw new ForbiddenError();
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const rows = await tx.select({ i: schema.invoices, supplier: schema.suppliers.name, po: schema.purchaseOrders.number }).from(schema.invoices)
      .innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.invoices.supplierId)).innerJoin(schema.purchaseOrders, eq(schema.purchaseOrders.id, schema.invoices.poId))
      .where(f.status ? eq(schema.invoices.status, f.status as InvoiceStatus) : undefined).orderBy(desc(schema.invoices.createdAt)).limit(300);
    const paid = await paidByInvoice(tx, rows.map((r) => r.i.id));
    return rows.map((r) => ({ ...r, paid: paid.get(r.i.id) ?? "0.00", outstanding: ["approved", "partially_paid"].includes(r.i.status) ? sub(r.i.total!, paid.get(r.i.id) ?? "0") : "0.00" }));
  });
}
async function paidByInvoice(tx: Tx, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const r = await tx.select({ id: schema.payments.invoiceId, t: sql<string>`sum(${schema.payments.amount})::text` }).from(schema.payments)
    .where(and(inArray(schema.payments.invoiceId, ids), eq(schema.payments.status, "recorded"))).groupBy(schema.payments.invoiceId);
  return new Map(r.map((x) => [x.id, m(x.t).toFixed(2)]));
}

export async function getInvoice(ctx: OrgContext, id: string) {
  business(ctx);
  if (!VIEW.some((p) => ctx.permissions.has(p))) throw new ForbiddenError();
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [i] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, parse(uuid, id)));
    if (!i) throw new NotFoundError("Invoice not found.");
    const lines = await tx.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, i.id)).orderBy(asc(schema.invoiceLines.lineNo));
    const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, i.poId));
    const poLines = await tx.select().from(schema.poLines).where(eq(schema.poLines.poId, i.poId)).orderBy(asc(schema.poLines.lineNo));
    const [sup] = await tx.select({ id: schema.suppliers.id, name: schema.suppliers.name, hint: schema.suppliers.bankAccountHint }).from(schema.suppliers).where(eq(schema.suppliers.id, i.supplierId));
    const pays = await tx.select({ p: schema.payments, by: schema.users.name }).from(schema.payments).leftJoin(schema.users, eq(schema.users.id, schema.payments.recordedBy)).where(eq(schema.payments.invoiceId, i.id)).orderBy(asc(schema.payments.createdAt));
    const people = await tx.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, [i.enteredBy, i.approvedBy].filter((x): x is string => !!x)));
    const paid = add(...pays.filter((p) => p.p.status === "recorded").map((p) => p.p.amount));
    return { i, lines, po: po!, poLines, supplier: sup!, payments: pays, paid, outstanding: ["approved", "partially_paid", "paid"].includes(i.status) ? sub(i.total!, paid) : null,
      enteredBy: people.find((p) => p.id === i.enteredBy)?.name ?? "", approvedBy: people.find((p) => p.id === i.approvedBy)?.name ?? null, attachments: await listAttachments(tx, "invoice", i.id) };
  });
}

/** Invoiceable lines of a PO: ordered, received, already invoiced. */
export async function invoiceablePo(ctx: OrgContext, poId: string) {
  business(ctx); requireWrite(ctx, "invoices.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [po] = await tx.select({ po: schema.purchaseOrders, supplier: schema.suppliers.name }).from(schema.purchaseOrders).innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.purchaseOrders.supplierId)).where(eq(schema.purchaseOrders.id, parse(uuid, poId)));
    if (!po) throw new NotFoundError();
    const lines = await tx.select().from(schema.poLines).where(eq(schema.poLines.poId, po.po.id)).orderBy(asc(schema.poLines.lineNo));
    const inv = await tx.execute(sql`select l.po_line_id, sum(l.quantity)::text as q from invoice_lines l join invoices i on i.id = l.invoice_id where i.po_id = ${po.po.id} and i.status not in ('cancelled', 'rejected') and l.po_line_id is not null group by l.po_line_id`);
    const done = new Map((inv.rows as { po_line_id: string; q: string }[]).map((x) => [x.po_line_id, x.q]));
    return { ...po, lines: lines.map((l) => ({ ...l, invoiced: m(done.get(l.id) ?? "0").toFixed(3) })) };
  });
}
export async function invoicesForPo(ctx: OrgContext, poId: string) {
  if (ctx.org.type === "council" || !ctx.features.has("invoices")) return [];
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.invoices).where(eq(schema.invoices.poId, poId)).orderBy(desc(schema.invoices.createdAt)));
}

// ---------------------------------------------------------------- payments
const paymentSchema = z.object({ amount: moneyInput("Amount"), paidOn: iso, method: z.enum(["bank_transfer", "cheque", "cash", "card", "other"]), reference: optionalText(120), notes: optionalText(1000) })
  .refine((v) => v.paidOn <= new Date(Date.now() + 86400000).toISOString().slice(0, 10), { message: "The payment date cannot be in the future", path: ["paidOn"] });

export async function recordPayment(ctx: OrgContext, invoiceId: string, input: unknown) {
  if (ctx.org.type === "council") throw new NotFoundError();
  requireFeature(ctx, "payments"); requireWrite(ctx, "payments.record");
  const d = parse(paymentSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [inv] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, parse(uuid, invoiceId))).for("update");
    if (!inv) throw new NotFoundError();
    if (!["approved", "partially_paid"].includes(inv.status)) throw new ConflictError(inv.status === "received" ? "The invoice must be approved before a payment is recorded." : "This invoice cannot take payments.");
    const paid = (await paidByInvoice(tx, [inv.id])).get(inv.id) ?? "0.00";
    const outstanding = sub(inv.total!, paid);
    if (cmp(d.amount, outstanding) > 0) throw new ValidationError(`Only ${inv.currency} ${outstanding} is outstanding on this invoice.`, { amount: "More than outstanding" });
    const number = await docNumber(tx, "payment", "PAY");
    const [p] = await tx.insert(schema.payments).values({ ...d, orgId: ctx.org.id, number, invoiceId: inv.id, recordedBy: ctx.user.id }).returning();
    const fully = cmp(d.amount, outstanding) === 0;
    await tx.update(schema.invoices).set({ status: fully ? "paid" : "partially_paid", updatedAt: new Date() }).where(eq(schema.invoices.id, inv.id));
    await payOnRequest(tx, ctx, inv.requestId, d.amount, { type: "payment", id: p!.id, memo: `${number} for ${inv.number}` });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payment.recorded", subjectType: "invoice", subjectId: inv.id, after: { number, amount: d.amount, method: d.method, reference: d.reference, outstandingAfter: sub(outstanding, d.amount) }, ...ctx.request });
    return p!.id;
  });
}

export async function voidPayment(ctx: OrgContext, paymentId: string, reason: string) {
  if (ctx.org.type === "council") throw new NotFoundError();
  requireWrite(ctx, "payments.record");
  if (reason.trim().length < 3) throw new ValidationError("Give a reason.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [p] = await tx.select().from(schema.payments).where(eq(schema.payments.id, parse(uuid, paymentId))).for("update");
    if (!p) throw new NotFoundError();
    if (p.status === "voided") throw new ConflictError("Already voided.");
    const [inv] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, p.invoiceId)).for("update");
    await tx.update(schema.payments).set({ status: "voided", voidReason: reason, voidedBy: ctx.user.id, voidedAt: new Date() }).where(eq(schema.payments.id, p.id));
    const paidAfter = (await paidByInvoice(tx, [inv!.id])).get(inv!.id) ?? "0.00";
    await tx.update(schema.invoices).set({ status: m(paidAfter).eq(0) ? "approved" : "partially_paid", updatedAt: new Date() }).where(eq(schema.invoices.id, inv!.id));
    const [r] = await tx.select({ line: schema.purchaseRequests.budgetLineId }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, inv!.requestId));
    if (r?.line) await postLedger(tx, ctx, r.line, [{ entryType: "payment", amount: neg(p.amount), sourceType: "payment_reversal", sourceId: p.id, memo: `${p.number} voided` }]);
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "payment.voided", subjectType: "invoice", subjectId: inv!.id, before: { number: p.number, amount: p.amount }, comment: reason, ...ctx.request });
  });
}

/** Approved invoices with money still owed, oldest due first. */
export async function paymentsQueue(ctx: OrgContext) {
  if (ctx.org.type === "council") throw new NotFoundError();
  requireFeature(ctx, "payments");
  if (!["payments.record", "invoices.verify"].some((p) => ctx.permissions.has(p))) throw new ForbiddenError();
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const due = await tx.select({ i: schema.invoices, supplier: schema.suppliers.name }).from(schema.invoices).innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.invoices.supplierId))
      .where(inArray(schema.invoices.status, ["approved", "partially_paid"])).orderBy(sql`${schema.invoices.dueDate} asc nulls last`);
    const paid = await paidByInvoice(tx, due.map((d) => d.i.id));
    const recent = await tx.select({ p: schema.payments, inv: schema.invoices.number, invId: schema.invoices.id, supplier: schema.suppliers.name, by: schema.users.name }).from(schema.payments)
      .innerJoin(schema.invoices, eq(schema.invoices.id, schema.payments.invoiceId)).innerJoin(schema.suppliers, eq(schema.suppliers.id, schema.invoices.supplierId)).leftJoin(schema.users, eq(schema.users.id, schema.payments.recordedBy))
      .orderBy(desc(schema.payments.createdAt)).limit(50);
    return { due: due.map((d) => ({ ...d, outstanding: sub(d.i.total!, paid.get(d.i.id) ?? "0") })), recent };
  });
}
