import { beforeAll, describe, expect, it } from "vitest";
import {
  agedReceivables, convertQuote, createDoc, customerStatement, deleteDraft, draftCreditNote, getDoc, issueDoc, listCustomers, recordReceipt,
  saveCustomer, saveProduct, saveTaxSettings, setQuoteStatus, taxSettings, updateDoc, voidDoc, voidReceipt,
} from "@/modules/sales/service";
import { ctxFor, expectDbError, makeOrg, makeUser, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

const today = new Date().toISOString().slice(0, 10);
const yr = today.slice(0, 4);
let biz: Awaited<ReturnType<typeof setup>>, council: Awaited<ReturnType<typeof setup>>;
let cust: string, gst: string, tgst: string;

beforeAll(async () => {
  biz = await setup("business");
  council = await setup("council");
  const o = await ctxFor(biz.org.slug, biz.owner);
  const t = await taxSettings(o);
  gst = t.rates.find((r) => r.code === "GST")!.id; tgst = t.rates.find((r) => r.code === "TGST")!.id;
  cust = await saveCustomer(o, null, { code: "SUNSET", name: "Sunset Villas Pvt Ltd", tin: "1012345GST501", paymentTermsDays: "14" });
});

describe("sales", () => {
  it("new companies get the Maldives tax rates; councils get none and cannot sell", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    const t = await taxSettings(o);
    expect(t.rates.map((r) => [r.code, r.rate])).toEqual(expect.arrayContaining([["GST", "8.000"], ["TGST", "17.000"], ["ZERO", "0.000"], ["EXEMPT", "0.000"]]));
    expect(t.rates.find((r) => r.isDefault)!.code).toBe("GST");
    const c = await ctxFor(council.org.slug, council.owner);
    await expect(listCustomers(c)).rejects.toThrow();
    await expectDbError(ownerQuery("insert into customers (org_id, code, name, created_by) values ($1, 'X', 'Xx', $2)", [council.org.id, council.owner.id]), /not available to councils/);
  });

  it("GST can only be charged once the business is GST registered with a TIN", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    await expect(createDoc(o, "invoice", { customerId: cust, issueDate: today, lines: [{ description: "Wiring", quantity: "1", unitPrice: "1000", taxRateId: gst }] })).rejects.toThrow(/GST registered/);
    await expect(saveTaxSettings(o, { gstRegistered: "on", taxTin: "" })).rejects.toThrow(/TIN/);
    await saveTaxSettings(o, { gstRegistered: "on", taxTin: "1099999GST501" });
    expect((await taxSettings(o)).gstRegistered).toBe(true);
  });

  it("quote → accepted → invoice, with per-line GST/TGST, discount and exact totals", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner);
    const q = await createDoc(o, "quote", { customerId: cust, issueDate: today, lines: [
      { description: "Rewire villa", quantity: "1", unitPrice: "12500", taxRateId: gst },
      { description: "Guest transfer", quantity: "3", unitPrice: "333.33", discountPct: "10", taxRateId: tgst },
    ] });
    const qd = await getDoc(o, q);
    expect(qd.doc.number).toMatch(new RegExp(`^QT-${yr}-\\d{4}$`));
    expect(qd.doc.subtotal).toBe("13399.99"); // 12500 + round(999.99 × 0.9) = 12500 + 899.99
    expect(qd.doc.taxTotal).toBe("1153.00"); // 1000.00 + round(899.99 × 17%) = 1000 + 153.00
    await setQuoteStatus(o, q, "sent");
    await setQuoteStatus(o, q, "accepted");
    const inv = await convertQuote(o, q, today);
    await expect(convertQuote(o, q, today)).rejects.toThrow(/already been invoiced/);
    const d = await getDoc(o, inv);
    expect(d.doc.status).toBe("draft");
    expect(d.doc.number).toBeNull();
    expect(d.lines).toHaveLength(2);
    expect(d.doc.dueDate).toBe(new Date(Date.parse(today) + 14 * 86_400_000).toISOString().slice(0, 10));
  });

  it("issuing numbers the invoice and freezes it; receipts settle it; voiding is guarded", async () => {
    const o = await ctxFor(biz.org.slug, biz.owner), f = await ctxFor(biz.org.slug, biz.fin), e = await ctxFor(biz.org.slug, biz.emp);
    await expect(createDoc(e, "invoice", { customerId: cust, issueDate: today, lines: [{ description: "X", quantity: "1", unitPrice: "1" }] })).rejects.toThrow();
    const inv = await createDoc(f, "invoice", { customerId: cust, issueDate: today, reference: "PO 7781", lines: [{ description: "Maintenance contract (December)", quantity: "1", unitPrice: "5000", taxRateId: gst }] });
    await updateDoc(f, inv, { customerId: cust, issueDate: today, reference: "PO 7781", lines: [{ description: "Maintenance contract (December)", quantity: "2", unitPrice: "5000", taxRateId: gst }] });
    const n = await issueDoc(f, inv);
    expect(n).toMatch(new RegExp(`^SI-${yr}-0001$`));
    await expect(updateDoc(f, inv, { customerId: cust, issueDate: today, lines: [{ description: "Y", quantity: "1", unitPrice: "1" }] })).rejects.toThrow(/Only drafts/);
    await expectDbError(ownerQuery("update sales_docs set subtotal = 1 where id = $1", [inv]), /cannot be changed/);
    await expectDbError(ownerQuery("update sales_doc_lines set unit_price = 1 where doc_id = $1", [inv]), /cannot be changed/);
    await expect(deleteDraft(f, inv)).rejects.toThrow(/Only drafts/);

    await expect(recordReceipt(f, inv, { amount: "10800.01", receivedOn: today, method: "bank_transfer" })).rejects.toThrow(/Only MVR 10800.00/);
    const r1 = await recordReceipt(f, inv, { amount: "4000", receivedOn: today, method: "bank_transfer", reference: "BML 1" });
    expect((await getDoc(f, inv)).doc.status).toBe("partially_paid");
    await expect(voidDoc(o, inv, "Wrong customer")).rejects.toThrow(/receipts or credit notes/);
    await recordReceipt(f, inv, { amount: "6800", receivedOn: today, method: "cash" });
    expect((await getDoc(f, inv)).doc.status).toBe("paid");
    await voidReceipt(f, r1, "Cheque bounced");
    const after = await getDoc(f, inv);
    expect(after.doc.status).toBe("partially_paid");
    expect(after.outstanding).toBe("4000.00");
    await expectDbError(ownerQuery("update customer_receipts set amount = 1 where id = $1", [r1]), /cannot be changed/);
  });

  it("credit notes reduce what is owed and cannot exceed the unpaid balance", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin);
    const inv = await createDoc(f, "invoice", { customerId: cust, issueDate: today, lines: [{ description: "Lamps", quantity: "10", unitPrice: "200", taxRateId: gst }] });
    await issueDoc(f, inv); // 2160.00
    await recordReceipt(f, inv, { amount: "1000", receivedOn: today, method: "cash" });
    const cn = await draftCreditNote(f, inv);
    await expect(issueDoc(f, cn)).rejects.toThrow(/unpaid balance \(MVR 1160.00\)/);
    await updateDoc(f, cn, { customerId: cust, issueDate: today, lines: [{ description: "2 lamps returned damaged", quantity: "2", unitPrice: "200", taxRateId: gst }] });
    expect(await issueDoc(f, cn)).toMatch(/^CN-\d{4}-0001$/);
    const d = await getDoc(f, inv);
    expect(d.doc.creditedAmount).toBe("432.00");
    expect(d.outstanding).toBe("728.00");
    await voidDoc(f, cn, "Lamps were fine after all");
    expect((await getDoc(f, inv)).outstanding).toBe("1160.00");
  });

  it("statement and ageing add up", async () => {
    const f = await ctxFor(biz.org.slug, biz.fin);
    const st = await customerStatement(f, cust, { from: `${yr}-01-01`, to: today });
    expect(st.opening).toBe("0.00");
    const outstanding = (await listCustomers(f)).find((c) => c.id === cust)!.outstanding;
    expect(st.closing).toBe(outstanding);
    const aged = await agedReceivables(f, today);
    expect(aged.find((a) => a.code === "SUNSET")!.total).toBe(outstanding);
    // 60 days later everything is overdue
    const later = new Date(Date.parse(today) + 60 * 86_400_000).toISOString().slice(0, 10);
    expect((await agedReceivables(f, later)).find((a) => a.code === "SUNSET")!.current).toBe("0.00");
  });

  it("products carry a price and default tax rate; sole proprietorships can sell too", async () => {
    const owner = await makeUser("Shop owner");
    const org = await makeOrg(owner, "sole_trader");
    const c = await ctxFor(org.slug, owner);
    const p = await saveProduct(c, null, { code: "SVC-1", name: "Electrical inspection", kind: "service", unit: "visit", unitPrice: "750" });
    expect(p).toBeTruthy();
    const cu = await saveCustomer(c, null, { code: "WALKIN", name: "Walk-in customer", paymentTermsDays: "0" });
    const inv = await createDoc(c, "invoice", { customerId: cu, issueDate: today, lines: [{ productId: p, description: "Electrical inspection", quantity: "1", unitPrice: "750" }] });
    expect(await issueDoc(c, inv)).toMatch(/^SI-/);
    expect((await getDoc(c, inv)).doc.taxTotal).toBe("0.00");
  });
});
