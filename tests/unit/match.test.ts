import { describe, expect, it } from "vitest";
import { threeWayMatch } from "@/modules/invoices/match";

const poLines = [{ id: "a", lineNo: 1, quantity: "10", unitPrice: "100.00", receivedQty: "6" }, { id: "b", lineNo: 2, quantity: "2", unitPrice: "50.00", receivedQty: "2" }];
const base = { poLines, previouslyInvoiced: new Map<string, string>(), poTotal: "1100.00", previouslyInvoicedTotal: "0" };
describe("three-way match", () => {
  it("matches when quantities are received and prices agree", () => {
    expect(threeWayMatch({ ...base, invoiceLines: [{ lineNo: 1, poLineId: "a", quantity: "6", unitPrice: "100" }], invoiceTotal: "600" })).toEqual({ status: "matched", issues: [] });
  });
  it("flags billing for goods not yet received", () => {
    const r = threeWayMatch({ ...base, invoiceLines: [{ lineNo: 1, poLineId: "a", quantity: "7", unitPrice: "100" }], invoiceTotal: "700" });
    expect(r.issues.map((i) => i.code)).toEqual(["not_received"]);
  });
  it("counts earlier invoices, prices, unknown lines and the PO total", () => {
    const r = threeWayMatch({ ...base, previouslyInvoiced: new Map([["b", "2"]]), previouslyInvoicedTotal: "1000", invoiceLines: [{ lineNo: 1, poLineId: "b", quantity: "1", unitPrice: "55" }, { lineNo: 2, poLineId: null, quantity: "1", unitPrice: "10" }], invoiceTotal: "200" });
    expect(r.status).toBe("discrepancy");
    expect(r.issues.map((i) => i.code).sort()).toEqual(["over_ordered", "over_po_total", "price", "unlinked"]);
  });
});
