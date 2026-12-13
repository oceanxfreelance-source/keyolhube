import { beforeAll, describe, expect, it } from "vitest";
import { saveSupplier } from "@/modules/suppliers/service";
import { createPo, decidePo, getPo, issuePo, recordReceipt, submitPo } from "@/modules/orders/service";
import { decideInvoice, enterInvoice, recordPayment } from "@/modules/invoices/service";
import { addQuotation, addReference, createRfq, selectQuotation } from "@/modules/procurement/service";
import { availableReports, dashboard, REPORTS, runReport } from "@/modules/reports/service";
import { xlsx } from "@/lib/xlsx";
import { ctxFor } from "./helpers";
import { setup } from "./fixtures";

const today = new Date().toISOString().slice(0, 10);
let biz: Awaited<ReturnType<typeof setup>>, council: Awaited<ReturnType<typeof setup>>;

beforeAll(async () => {
  biz = await setup("business");
  const p = await ctxFor(biz.org.slug, biz.proc), o = await ctxFor(biz.org.slug, biz.owner), f = await ctxFor(biz.org.slug, biz.fin);
  const sup = await saveSupplier(p, null, { code: "ACME", name: "Acme Trading" });
  const po = await createPo(p, biz.req, { supplierId: sup, lines: [{ description: "Laptop", quantity: "2", unitPrice: "4000" }] });
  await submitPo(p, po); await decidePo(o, po, true, ""); await issuePo(o, po);
  const line = (await getPo(p, po)).lines[0]!.id;
  await recordReceipt(p, { poId: po }, { receivedOn: today, lines: [{ poLineId: line, quantityReceived: "2" }] });
  const inv = await enterInvoice(f, { poId: po, supplierInvoiceNo: "A-1", invoiceDate: today, lines: [{ poLineId: line, description: "Laptop", quantity: "2", unitPrice: "4000" }] });
  await decideInvoice(o, inv, { decision: "approve" });
  await recordPayment(f, inv, { amount: "3000", paidOn: today, method: "bank_transfer", reference: "TT-9" });

  council = await setup("council");
  const cp = await ctxFor(council.org.slug, council.proc);
  const cs = await saveSupplier(cp, null, { code: "ISL", name: "Island Supplies" });
  const rfq = await createRfq(cp, council.req, { title: "Chairs", supplierIds: [cs] });
  const q = await addQuotation(cp, rfq, { supplierId: cs, quoteDate: today, items: [{ description: "Chair", quantity: "10", unitPrice: "900" }] });
  await selectQuotation(await ctxFor(council.org.slug, council.owner), rfq, { quotationId: q, reason: "Only compliant quotation received." });
  await addReference(await ctxFor(council.org.slug, council.fin), council.req, { refType: "viya_po", refNo: "VPO-77" });
});

describe("reports", () => {
  it("business: budget, supplier, payments and cycle-time reports reflect real activity", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    const keys = availableReports(o).map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(["budget-utilisation", "spend-by-department", "spend-by-supplier", "request-cycle-times", "open-commitments", "payments-register"]));
    expect(keys).not.toContain("viya-status");
    const bu = await runReport(o, "budget-utilisation", {});
    expect(bu.result.totals).toMatchObject({ allocation: "50000.00", committed: "0.00", spent: "8000.00", paid: "3000.00", available: "42000.00", used: 16 });
    const ss = await runReport(o, "spend-by-supplier", {});
    expect(ss.result.rows).toEqual([expect.objectContaining({ supplier: "Acme Trading", orders: 1, ordered: "8000.00", invoiced: "8000.00", paid: "3000.00" })]);
    const pr = await runReport(o, "payments-register", {});
    expect(pr.result.rows[0]).toMatchObject({ reference: "TT-9", amount: "3000.00" });
    const ct = await runReport(o, "request-cycle-times", {});
    expect(ct.result.rows.length).toBe(1);
    expect(ct.result.rows[0]!.days).not.toBeNull();
    for (const k of keys) await runReport(o, k, { from: "2000-01-01", to: today });
    await expect(runReport(o, "viya-status", {})).rejects.toThrow(/not found/i);
    await expect(runReport(o, "spend-by-supplier", { from: "2030-01-01", to: "2029-01-01" })).rejects.toThrow(/before the end/);
  });
  it("permissions: an employee without report rights sees no reports", async () => {
    const e = await ctxFor(biz.org.slug, biz.emp);
    expect(availableReports(e)).toEqual([]);
    await expect(runReport(e, "budget-utilisation", {})).rejects.toThrow(/access/);
  });
  it("council: VIYA status and supplier spend, no business-only reports", async () => {
    const o = await ctxFor(council.org.slug, council.owner);
    const keys = availableReports(o).map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(["viya-status", "council-supplier-spend"]));
    expect(keys).not.toContain("payments-register");
    const v = await runReport(o, "viya-status", {});
    expect(v.result.rows[0]).toMatchObject({ viya_po: "VPO-77" });
    const s = await runReport(o, "council-supplier-spend", {});
    expect(s.result.rows[0]).toMatchObject({ supplier: "Island Supplies", selected: "9000.00" });
    expect(REPORTS.length).toBeGreaterThan(6);
  });
  it("dashboards are built from live data", async () => {
    const d = await dashboard(await ctxFor(biz.org.slug, biz.owner));
    expect(d.budget).toMatchObject({ spent: "8000.00", paid: "3000.00" });
    expect(d.monthly).toHaveLength(12);
    expect(d.monthly!.at(-1)!.spent).toBe("8000.00");
    expect(d.payments).toMatchObject({ due: 1, dueAmount: "5000.00" });
    const c = await dashboard(await ctxFor(council.org.slug, council.owner));
    expect(c.council?.length).toBe(7);
    expect(c.orders).toBeUndefined();
  });
  it("writes a valid xlsx zip", () => {
    const b = xlsx("Test", ["A", "B"], [["x & <y>", "12.50"]], [false, true]);
    expect(b.subarray(0, 2).toString()).toBe("PK");
    for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) expect(b.includes(Buffer.from(part))).toBe(true);
  });
});
