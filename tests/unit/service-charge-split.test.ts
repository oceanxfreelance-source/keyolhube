import Big from "big.js";
import { describe, expect, it } from "vitest";
import { distribute } from "@/modules/payroll/service-charge";

const sum = (m: Map<string, string>) => [...m.values()].reduce((t, v) => t.plus(v), new Big(0)).toFixed(2);

describe("service charge split", () => {
  it("adds up exactly, giving the extra laari to the largest remainders", () => {
    const r = distribute("1000.00", ["a", "b", "c"].map((id) => ({ id, weight: new Big(1) })));
    expect([...r.values()]).toEqual(["333.34", "333.33", "333.33"]);
    expect(sum(r)).toBe("1000.00");
  });
  it("follows days x points", () => {
    const r = distribute("25000", [{ id: "staff", weight: new Big(20) }, { id: "supervisor", weight: new Big(20).times(1.5) }, { id: "part", weight: new Big(10) }]);
    expect([r.get("staff"), r.get("supervisor"), r.get("part")]).toEqual(["8333.33", "12500.00", "4166.67"]);
    expect(sum(r)).toBe("25000.00");
  });
  it("never loses money over many awkward weights", () => {
    const rows = Array.from({ length: 137 }, (_, i) => ({ id: String(i), weight: new Big((i % 7) + 0.5) }));
    expect(sum(distribute("98765.43", rows))).toBe("98765.43");
  });
});
