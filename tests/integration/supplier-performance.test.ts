import { beforeAll, describe, expect, it } from "vitest";
import { saveSupplier } from "@/modules/suppliers/service";
import { addQuotation, createRfq, getRfq, selectQuotation } from "@/modules/procurement/service";
import { createPo, decidePo, getPo, issuePo, recordReceipt, submitPo } from "@/modules/orders/service";
import { enterInvoice } from "@/modules/invoices/service";
import { purchaseRatings, rateSupplier, supplierPerformance, supplierScorecard } from "@/modules/suppliers/performance";
import { runReport } from "@/modules/reports/service";
import { ctxFor, expectDbError, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

const day = (n: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const today = day(0);

describe("supplier performance (business)", () => {
  let biz: Awaited<ReturnType<typeof setup>>, a: string, b: string, cSup: string, po: string;
  beforeAll(async () => {
    biz = await setup("business");
    const p = await ctxFor(biz.org.slug, biz.proc), o = await ctxFor(biz.org.slug, biz.owner);
    a = await saveSupplier(p, null, { code: "ALPHA", name: "Alpha Trading" });
    b = await saveSupplier(p, null, { code: "BRAVO", name: "Bravo Supplies" });
    cSup = await saveSupplier(p, null, { code: "SILENT", name: "Silent Co" });
    const rfq = await createRfq(p, biz.req, { title: "Chairs", supplierIds: [a, b, cSup] });
    await addQuotation(p, rfq, { supplierId: a, quoteDate: today, items: [{ description: "Chair", quantity: "10", unitPrice: "900" }] });
    await addQuotation(p, rfq, { supplierId: b, quoteDate: today, items: [{ description: "Chair", quantity: "10", unitPrice: "990" }] });
    const r = await getRfq(p, rfq);
    await selectQuotation(o, rfq, { quotationId: r.comparison.find((x) => x.q.supplierId === a)!.q.id, reason: "Lowest compliant price" });
    // Ordered with a delivery date that has already passed, then delivered late with two chairs rejected.
    po = await createPo(p, biz.req, { supplierId: a, deliveryDate: day(-10), lines: [{ description: "Chair", quantity: "10", unitPrice: "900" }] });
    await submitPo(p, po); await decidePo(o, po, true, ""); await issuePo(o, po);
    const line = (await getPo(p, po)).lines[0]!;
    await recordReceipt(p, { poId: po }, { receivedOn: today, lines: [{ poLineId: line.id, quantityReceived: "8", quantityRejected: "2", conditionNote: "Broken legs" }] });
    const f = await ctxFor(biz.org.slug, biz.fin);
    await enterInvoice(f, { poId: po, supplierInvoiceNo: "A-1", invoiceDate: today, lines: [{ poLineId: line.id, description: "Chair", quantity: "10", unitPrice: "950" }], overrideReason: "Supplier to issue a credit note" }).catch(async () =>
      enterInvoice(f, { poId: po, supplierInvoiceNo: "A-1", invoiceDate: today, lines: [{ poLineId: line.id, description: "Chair", quantity: "8", unitPrice: "950" }] }));
  });

  it("scores from recorded delivery, quality, invoices, quotes and responses", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    const { rows } = await supplierPerformance(o, {});
    const alpha = rows.find((r) => r.supplierId === a)!;
    expect(alpha.raw).toMatchObject({ poDue: 1, poOnTime: 0, linesReceived: 1, linesClean: 0, invoices: 1, invoicesMatched: 0, priceSamples: 1, invited: 1, responded: 1 });
    expect(alpha.raw.priceIndexSum).toBeCloseTo(1);
    expect(alpha.score).toBe(Math.round((20 / 90) * 100));
    expect(alpha.grade).toBe("D");
    expect(alpha.orders).toBe(1);
    expect(alpha.wins).toBe(1);
    const bravo = rows.find((r) => r.supplierId === b)!;
    expect(bravo.raw.priceIndexSum).toBeCloseTo(9000 / 9900);
    expect(bravo.score).toBeNull(); // only two events
    const silent = rows.find((r) => r.supplierId === cSup)!;
    expect(silent.raw).toMatchObject({ invited: 1, responded: 0 });
    // Ranking puts scored suppliers first.
    expect(rows[0]!.supplierId).toBe(a);
  });

  it("explains low marks with the purchases behind them", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    const { problems } = await supplierScorecard(o, a, {});
    expect(problems.map((x) => x.kind).sort()).toEqual(["discrepancy", "late", "rejected"]);
    expect(problems.find((x) => x.kind === "rejected")!.detail).toContain("Broken legs");
  });

  it("staff rate an issued PO once; ratings feed the score and cannot be repeated", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner), e = await ctxFor(biz.org.slug, biz.emp);
    await expect(rateSupplier(e, { poId: po }, { quality: 5, delivery: 5, service: 5 })).rejects.toThrow(/permission/);
    await expect(rateSupplier(o, { poId: po }, { quality: 0, delivery: 5, service: 5 })).rejects.toThrow(/1 to 5|Too small|>=1/i);
    await rateSupplier(o, { poId: po }, { quality: 5, delivery: 4, service: 3, comment: "Good chairs, late" });
    await expect(rateSupplier(o, { poId: po }, { quality: 1, delivery: 1, service: 1 })).rejects.toThrow(/already rated/);
    expect((await purchaseRatings(o, { poId: po }))!.canRate).toBe(false);
    const alpha = (await supplierPerformance(o, {})).rows.find((r) => r.supplierId === a)!;
    expect(alpha.raw.ratings).toBe(1);
    expect(alpha.raw.ratingAvg).toBeCloseTo(4);
    expect(alpha.score).toBe(Math.round(((15 + 5 + 10 * 0.75) / 100) * 100));
    const audit = await ownerQuery("select count(*)::int as n from audit_logs where org_id = $1 and action = 'supplier.rated'", [biz.org.id]);
    expect(audit.rows[0]!.n).toBe(1);
  });

  it("the database refuses a rating that names the wrong supplier, and ratings are append-only", async () => {
    await expectDbError(ownerQuery("insert into supplier_reviews (org_id, supplier_id, po_id, quality, delivery, service, reviewed_by) values ($1, $2, $3, 3, 3, 3, $4)", [biz.org.id, b, po, biz.fin.id]), /not an issued order from this supplier/);
    const grants = await ownerQuery("select privilege_type from information_schema.role_table_grants where grantee = 'procure_app' and table_name = 'supplier_reviews' order by 1");
    expect(grants.rows.map((r) => r.privilege_type)).toEqual(["INSERT", "SELECT"]);
  });

  it("is exported as a report", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    const { result } = await runReport(o, "supplier-performance", {});
    expect(result.rows.find((r) => r.code === "ALPHA")).toMatchObject({ grade: "D", onTime: "0", quality: "0", invoices: "0", price: "100" });
  });
});

describe("supplier performance (council)", () => {
  it("councils are scored on quotes and ratings, and rate the supplier selected for a request", async () => {
    const co = await setup("council");
    const p = await ctxFor(co.org.slug, co.proc), o = await ctxFor(co.org.slug, co.owner);
    const s1 = await saveSupplier(p, null, { code: "S1", name: "Island Hardware" });
    const s2 = await saveSupplier(p, null, { code: "S2", name: "Atoll Builders" });
    await expect(rateSupplier(o, { requestId: co.req }, { quality: 4, delivery: 4, service: 4 })).rejects.toThrow(/not been selected/);
    const rfq = await createRfq(p, co.req, { title: "Chairs", supplierIds: [s1, s2] });
    await addQuotation(p, rfq, { supplierId: s1, quoteDate: today, items: [{ description: "Chair", quantity: "10", unitPrice: "800" }] });
    await addQuotation(p, rfq, { supplierId: s2, quoteDate: today, items: [{ description: "Chair", quantity: "10", unitPrice: "1000" }] });
    const r = await getRfq(p, rfq);
    await selectQuotation(o, rfq, { quotationId: r.comparison.find((x) => x.q.supplierId === s1)!.q.id, reason: "Lowest compliant price" });
    await rateSupplier(o, { requestId: co.req }, { quality: 5, delivery: 5, service: 5 });
    const card = (await supplierPerformance(o, {})).rows.find((x) => x.supplierId === s1)!;
    expect(card.raw).toMatchObject({ poDue: 0, invoices: 0, priceSamples: 1, invited: 1, responded: 1, ratings: 1 });
    expect(card.score).toBe(100);
  });
});
