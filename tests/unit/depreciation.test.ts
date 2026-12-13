import { describe, expect, it } from "vitest";
import { addMonths, depreciate, schedule, wholeMonths } from "@/modules/assets/depreciation";

const laptop = { cost: "36000.00", residualValue: "0.00", depreciationMethod: "straight_line" as const, usefulLifeMonths: 36, acquiredOn: "2026-01-15" };

describe("straight-line depreciation", () => {
  it("counts whole months only", () => {
    expect(wholeMonths("2026-01-15", "2026-02-14")).toBe(0);
    expect(wholeMonths("2026-01-15", "2026-02-15")).toBe(1);
    expect(wholeMonths("2026-01-31", "2026-01-01")).toBe(0);
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });
  it("charges cost minus residual evenly over the life", () => {
    const d = depreciate(laptop, "2026-07-15");
    expect(d).toMatchObject({ monthly: "1000.00", accumulated: "6000.00", netBookValue: "30000.00", monthsElapsed: 6, fullyDepreciated: false, fullyDepreciatedOn: "2029-01-15" });
    expect(depreciate({ ...laptop, residualValue: "6000.00" }, "2026-07-15").netBookValue).toBe("31000.00");
  });
  it("stops at the residual value and at disposal", () => {
    expect(depreciate({ ...laptop, residualValue: "1000.00" }, "2035-01-01")).toMatchObject({ accumulated: "35000.00", netBookValue: "1000.00", fullyDepreciated: true });
    expect(depreciate({ ...laptop, disposedOn: "2026-04-20" }, "2030-01-01").netBookValue).toBe("33000.00");
  });
  it("never depreciates land, and rounds to cents without drifting", () => {
    expect(depreciate({ ...laptop, depreciationMethod: "none", usefulLifeMonths: null }, "2040-01-01").netBookValue).toBe("36000.00");
    const odd = { ...laptop, cost: "1000.00", usefulLifeMonths: 7 };
    expect(depreciate(odd, "2026-02-15").accumulated).toBe("142.86");
    expect(depreciate(odd, "2027-01-01").netBookValue).toBe("0.00");
  });
  it("builds a year-end schedule that sums to the depreciable amount", () => {
    const s = schedule(laptop);
    expect(s.map((r) => r.year)).toEqual([2026, 2027, 2028, 2029]);
    expect(s.at(-1)!.closing).toBe("0.00");
    expect(s.reduce((a, r) => a + Number(r.charge), 0)).toBe(36000);
  });
});
