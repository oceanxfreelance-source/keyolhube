import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { lineDetail } from "@/modules/budgets/service";
import { saveSupplier } from "@/modules/suppliers/service";
import { addQuotation, createRfq, getRfq, selectQuotation } from "@/modules/procurement/service";
import { cancelPo, createPo, decidePo, draftFromRequest, getPo, issuePo, receivable, recordReceipt, submitPo } from "@/modules/orders/service";
import { poPdf } from "@/modules/orders/pdf";
import { ctxFor, expectDbError } from "./helpers";
import { setup } from "./fixtures";

let biz: Awaited<ReturnType<typeof setup>>, council: Awaited<ReturnType<typeof setup>>;
let po: string;
const today = new Date().toISOString().slice(0, 10);
beforeAll(async () => {
  biz = await setup("business"); council = await setup("council");
  const p = await ctxFor(biz.org.slug, biz.proc), o = await ctxFor(biz.org.slug, biz.owner);
  const sup = await saveSupplier(p, null, { code: "OFFICE", name: "Office World", address: "Male'" });
  const rfq = await createRfq(p, biz.req, { title: "Chairs", supplierIds: [sup] });
  const { requestItems } = await getRfq(p, rfq);
  await addQuotation(p, rfq, { supplierId: sup, quoteDate: today, taxAmount: "960", items: [{ requestItemId: requestItems[0]!.id, description: "Chair", quantity: "10", unitPrice: "1200" }] });
  const { comparison } = await getRfq(p, rfq);
  await selectQuotation(o, rfq, { quotationId: comparison[0]!.q.id, reason: "Only compliant quotation received." });
});

describe("purchase orders", () => {
  it("drafts from the selected quotation; councils can never have POs", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc);
    po = await draftFromRequest(p, biz.req);
    const d = await getPo(p, po);
    expect(d.po).toMatchObject({ status: "draft", subtotal: "12000.00", taxAmount: "960.00", total: "12960.00" });
    expect(d.supplier).not.toHaveProperty("bankDetailsEnc");
    await expect(draftFromRequest(p, biz.req)).rejects.toThrow(/already has a purchase order/);
    const c = await ctxFor(council.org.slug, council.owner);
    await expect(createPo(c, council.req, { supplierId: po, lines: [{ description: "x", quantity: "1", unitPrice: "1" }] })).rejects.toThrow(/not found/i);
    await expectDbError(withTenant(council.org.id, council.owner.id, (tx) => tx.execute(sql`insert into purchase_orders (org_id, number, request_id, supplier_id, currency, created_by) values (${council.org.id}, 'PO-X', ${council.req}, gen_random_uuid(), 'MVR', ${council.owner.id})`)), /not available to councils/);
  });
  it("the author cannot approve; approval moves the commitment to the PO total, checked against the budget", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc), o = await ctxFor(biz.org.slug, biz.owner);
    await expect(issuePo(o, po)).rejects.toThrow(/Only approved/);
    await submitPo(p, po);
    await expect(decidePo(p, po, true, "")).rejects.toThrow(/permission|cannot approve/);
    expect((await lineDetail(o, biz.line)).line.balance.commitment).toBe("10000.00");
    await decidePo(o, po, true, "");
    expect((await lineDetail(o, biz.line)).line.balance).toMatchObject({ commitment: "12960.00", available: "37040.00" });
    await issuePo(o, po);
    const pdf = await poPdf(p, po);
    expect(Buffer.from(pdf.bytes).subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("partial deliveries, never more than ordered, then fully received; receipts are immutable", async () => {
    const p = await ctxFor(biz.org.slug, biz.proc);
    const [line] = await receivable(p, { poId: po });
    expect(line!.outstanding).toBe("10.000");
    await recordReceipt(p, { poId: po }, { receivedOn: today, deliveryNoteNo: "DN-1", lines: [{ poLineId: line!.poLineId, quantityReceived: "6", quantityRejected: "1", conditionNote: "One broken" }] });
    expect((await getPo(p, po)).po.status).toBe("partially_received");
    await expect(recordReceipt(p, { poId: po }, { receivedOn: today, lines: [{ poLineId: line!.poLineId, quantityReceived: "5" }] })).rejects.toThrow(/only 4/);
    await recordReceipt(p, { poId: po }, { receivedOn: today, lines: [{ poLineId: line!.poLineId, quantityReceived: "4" }] });
    const d = await getPo(p, po);
    expect(d.po.status).toBe("received");
    expect(d.receipts).toHaveLength(2);
    await expect(cancelPo(p, po, "Changed mind")).rejects.toThrow(/cannot be cancelled/);
    await expectDbError(withTenant(biz.org.id, biz.owner.id, (tx) => tx.execute(sql`update goods_receipt_lines set quantity_received = 99`)), /append-only|permission denied/);
  });
  it("councils receive goods against the approved request", async () => {
    const p = await ctxFor(council.org.slug, council.proc);
    await expect(recordReceipt(p, { requestId: council.req }, { receivedOn: today, lines: [] })).rejects.toThrow();
    const [item] = await receivable(p, { requestId: council.req });
    await recordReceipt(p, { requestId: council.req }, { receivedOn: today, lines: [{ requestItemId: item!.requestItemId, quantityReceived: "2" }] });
    expect((await receivable(p, { requestId: council.req }))[0]!.outstanding).toBe("8.000");
    await expect(recordReceipt(p, { requestId: council.req }, { receivedOn: today, lines: [{ requestItemId: item!.requestItemId, quantityReceived: "9" }] })).rejects.toThrow(/only 8/);
  });
});
