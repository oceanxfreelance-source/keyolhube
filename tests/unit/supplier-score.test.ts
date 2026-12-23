import { describe, expect, it } from "vitest";
import { emptyMetrics, gradeFor, MIN_EVENTS, scoreSupplier } from "@/modules/suppliers/score";

describe("supplier score", () => {
  it("needs a minimum number of recorded events", () => {
    expect(scoreSupplier({ ...emptyMetrics(), invited: 1, responded: 1, priceSamples: 1, priceIndexSum: 1 }).score).toBeNull();
    expect(MIN_EVENTS).toBe(3);
  });
  it("weights only the measures that have data, scaled to 100", () => {
    // on time 1/2 (30), quality 3/4 (25), nothing else
    const s = scoreSupplier({ ...emptyMetrics(), poDue: 2, poOnTime: 1, linesReceived: 4, linesClean: 3 });
    expect(s.score).toBe(Math.round(((30 * 0.5 + 25 * 0.75) / 55) * 100));
    expect(s.measures.find((m) => m.key === "invoices")!.rate).toBeNull();
  });
  it("turns star ratings into a 0-1 rate (1 star = 0, 5 stars = 1)", () => {
    const s = scoreSupplier({ ...emptyMetrics(), ratings: 3, ratingAvg: 5 });
    expect(s.score).toBe(100);
    expect(scoreSupplier({ ...emptyMetrics(), ratings: 3, ratingAvg: 1 }).score).toBe(0);
    expect(scoreSupplier({ ...emptyMetrics(), ratings: 3, ratingAvg: 3 }).score).toBe(50);
  });
  it("grades at 85, 70 and 55", () => {
    expect([gradeFor(85), gradeFor(84), gradeFor(70), gradeFor(69), gradeFor(55), gradeFor(54)]).toEqual(["A", "B", "B", "C", "C", "D"]);
  });
});
