import { describe, expect, it } from "vitest";
import Big from "big.js";
import { instalments } from "@/modules/payroll/calc";

describe("salary advance instalments", () => {
  it("splits evenly when it can", () => expect(instalments("6000.00", 3)).toEqual({ each: "2000.00", last: "2000.00" }));
  it("puts the remainder on the last month so the total is exact", () => {
    const r = instalments("5000.00", 3);
    expect(r).toEqual({ each: "1666.66", last: "1666.68" });
    expect(new Big(r.each).times(2).plus(r.last).toFixed(2)).toBe("5000.00");
  });
  it("one month is the whole amount", () => expect(instalments("1234.56", 1)).toEqual({ each: "1234.56", last: "1234.56" }));
  it("totals are exact for awkward amounts", () => {
    for (const [a, n] of [["100.01", 7], ["999.99", 12], ["0.05", 4]] as const) {
      const r = instalments(a, n);
      expect(new Big(r.each).times(n - 1).plus(r.last).toFixed(2)).toBe(new Big(a).toFixed(2));
    }
  });
});
