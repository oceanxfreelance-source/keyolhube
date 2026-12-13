import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { lineDetail } from "@/modules/budgets/service";
import { saveSupplier } from "@/modules/suppliers/service";
import { createPo, decidePo, getPo, issuePo, recordReceipt, submitPo } from "@/modules/orders/service";
import { cancelInvoice, decideInvoice, enterInvoice, getInvoice, recordPayment, voidPayment } from "@/modules/invoices/service";
import { ctxFor, expectDbError } from "./helpers";
import { setup } from "./fixtures";

let biz: Awaited<ReturnType<typeof setup>>;
let po: string, poLine: string;
const today = new Date().toISOString().slice(0, 10);
const bal = async () => (await lineDetail(await ctxFor(biz.org.slug, biz.owner), biz.line)).line.balance;

beforeAll(async () => {
  biz = await setup("business");
  const p = await ctxFor(biz.org.slug, biz.proc), o = await ctxFor(biz.org.slug, biz.owner);
  const sup = await saveSupplier(p, null, { code: "SEAT", name: "Seat Co" });
  po = await createPo(p, biz.req, { supplierId: sup, lines: [{ description: "Chair", quantity: "10", unitPrice: "1000" }] });
  await submitPo(p, po); await decidePo(o, po, true, ""); await issuePo(o, po);
  poLine = (await getPo(p, po)).lines[0]!.id;
  await recordReceipt(p, { poId: po }, { receivedOn: today, lines: [{ poLineId: poLine, quantityReceived: "6" }] });
});

describe("invoices and payments", () => {
  let inv1: string;
  it("an invoice for more than was received is a discrepancy; duplicates are refused", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin);
    const bad = await enterInvoice(f, { poId: po, supplierInvoiceNo: "S-100", invoiceDate: today, lines: [{ poLineId: poLine, description: "Chair", quantity: "8", unitPrice: "1000" }] });
    const d = await getInvoice(f, bad);
    expect(d.i.matchStatus).toBe("discrepancy");
    expect(d.i.matchIssues.map((x) => x.code)).toEqual(["not_received"]);
    await expect(enterInvoice(f, { poId: po, supplierInvoiceNo: "s-100", invoiceDate: today, lines: [{ poLineId: poLine, description: "Chair", quantity: "1", unitPrice: "1000" }] })).rejects.toThrow(/duplicate/i);
    await cancelInvoice(f, bad, "Entered wrongly");
    inv1 = await enterInvoice(f, { poId: po, supplierInvoiceNo: "S-101", invoiceDate: today, lines: [{ poLineId: poLine, description: "Chair", quantity: "6", unitPrice: "1000" }] });
    expect((await getInvoice(f, inv1)).i.matchStatus).toBe("matched");
  });
  it("the person who entered it cannot approve it; approval recognises expenditure", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin), o = await ctxFor(biz.org.slug, biz.owner);
    await expect(decideInvoice(f, inv1, { decision: "approve" })).rejects.toThrow(/someone else/);
    await expect(recordPayment(f, inv1, { amount: "100", paidOn: today, method: "bank_transfer" })).rejects.toThrow(/must be approved/);
    await decideInvoice(o, inv1, { decision: "approve" });
    expect(await bal()).toMatchObject({ commitment: "4000.00", expenditure: "6000.00", paid: "0.00", unpaid: "6000.00", available: "40000.00" });
  });
  it("partial and multiple payments, never more than outstanding; voiding reverses", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin);
    await recordPayment(f, inv1, { amount: "2500", paidOn: today, method: "bank_transfer", reference: "TT-1" });
    expect((await getInvoice(f, inv1)).i.status).toBe("partially_paid");
    await expect(recordPayment(f, inv1, { amount: "3500.01", paidOn: today, method: "cheque" })).rejects.toThrow(/Only MVR 3500.00/);
    const p2 = await recordPayment(f, inv1, { amount: "3500", paidOn: today, method: "cheque", reference: "CHQ 22" });
    expect((await getInvoice(f, inv1)).i.status).toBe("paid");
    expect(await bal()).toMatchObject({ paid: "6000.00", unpaid: "0.00" });
    await voidPayment(f, p2, "Cheque bounced");
    const d = await getInvoice(f, inv1);
    expect(d.i.status).toBe("partially_paid");
    expect(d.outstanding).toBe("3500.00");
    expect(await bal()).toMatchObject({ paid: "2500.00", unpaid: "3500.00" });
  });
  it("a discrepancy is only approved with a written override", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin), o = await ctxFor(biz.org.slug, biz.owner);
    const inv2 = await enterInvoice(f, { poId: po, supplierInvoiceNo: "S-102", invoiceDate: today, lines: [{ poLineId: poLine, description: "Chair", quantity: "4", unitPrice: "1050" }] });
    expect((await getInvoice(f, inv2)).i.matchIssues.map((x) => x.code).sort()).toEqual(["not_received", "over_po_total", "price"]);
    await expect(decideInvoice(o, inv2, { decision: "approve" })).rejects.toThrow(/explain why/);
    await expect(withTenant(biz.org.id, biz.owner.id, (tx) => tx.execute(sql`update invoices set status = 'approved', approved_by = ${biz.owner.id} where id = ${inv2}`))).rejects.toThrow();
    await decideInvoice(o, inv2, { decision: "approve", overrideReason: "Price rise agreed by email on 2 March; delivery confirmed by phone." });
    expect((await getInvoice(f, inv2)).i.overrideReason).toMatch(/Price rise/);
    // commitment is never negative; expenditure is the full amount
    expect(await bal()).toMatchObject({ commitment: "0.00", expenditure: "10200.00", available: "39800.00" });
  });
  it("cancelling an approved invoice reverses the spend and restores the commitment it released", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin), o = await ctxFor(biz.org.slug, biz.owner);
    const before = await bal();
    const inv3 = await enterInvoice(f, { poId: po, supplierInvoiceNo: "S-103", invoiceDate: today, lines: [{ description: "Delivery charge", quantity: "1", unitPrice: "100" }] });
    await decideInvoice(o, inv3, { decision: "approve", overrideReason: "Delivery charge agreed separately with the supplier." });
    expect(await bal()).toMatchObject({ expenditure: "10300.00" });
    await cancelInvoice(f, inv3, "Supplier withdrew the charge");
    expect(await bal()).toMatchObject({ commitment: before.commitment, expenditure: before.expenditure, available: before.available });
    expect((await getInvoice(f, inv3)).i.cancelReason).toBe("Supplier withdrew the charge");
  });
  it("councils cannot have invoices or payments", async () => {
    const council = await setup("council");
    await expectDbError(withTenant(council.org.id, council.owner.id, (tx) => tx.execute(sql`insert into payments (org_id, number, invoice_id, amount, paid_on, method, recorded_by) values (${council.org.id}, 'X', gen_random_uuid(), 1, current_date, 'cash', ${council.owner.id})`)), /not available to councils/);
  });
});
