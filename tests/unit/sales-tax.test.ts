import { describe, expect, it } from "vitest";
import { bucketFor, docTotals, lineTotals, taxSummary } from "@/modules/sales/tax";

describe("sales tax maths", () => {
  it("rounds each line to 2 decimals after discount, then tax", () => {
    expect(lineTotals({ quantity: "3", unitPrice: "333.33", discountPct: "0", taxRate: "8" })).toEqual({ net: "999.99", tax: "80.00" });
    expect(lineTotals({ quantity: "1.5", unitPrice: "1000", discountPct: "10", taxRate: "17" })).toEqual({ net: "1350.00", tax: "229.50" });
    expect(lineTotals({ quantity: "1", unitPrice: "0.05", discountPct: "0", taxRate: "8" })).toEqual({ net: "0.05", tax: "0.00" });
  });
  it("totals are the sum of the rounded lines", () => {
    const l = [lineTotals({ quantity: "1", unitPrice: "10.01", discountPct: "0", taxRate: "8" }), lineTotals({ quantity: "1", unitPrice: "10.01", discountPct: "0", taxRate: "8" })];
    expect(docTotals(l)).toEqual({ subtotal: "20.02", taxTotal: "1.60", total: "21.62" });
  });
  it("summarises tax by rate, highest first", () => {
    const s = taxSummary([{ taxCode: "GST", taxRate: "8", net: "100", tax: "8" }, { taxCode: "TGST", taxRate: "17", net: "200", tax: "34" }, { taxCode: "GST", taxRate: "8.000", net: "50", tax: "4" }]);
    expect(s).toEqual([{ taxCode: "TGST", taxRate: "17.000", net: "200.00", tax: "34.00" }, { taxCode: "GST", taxRate: "8.000", net: "150.00", tax: "12.00" }]);
  });
  it("ages by due date", () => {
    expect(bucketFor("2026-12-13", "2026-11-13", "2026-12-13")).toBe("current");
    expect(bucketFor("2026-12-01", "2026-11-01", "2026-12-13")).toBe("d1_30");
    expect(bucketFor(null, "2026-08-01", "2026-12-13")).toBe("d90_plus");
  });
});
