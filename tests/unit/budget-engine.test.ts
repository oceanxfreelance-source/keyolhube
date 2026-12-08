import { describe, expect, it } from "vitest";
import { balanceFromLedger, checkAvailability, recognise, type Entry } from "@/modules/budgets/engine";
import { add, fmt } from "@/lib/money";

describe("budget engine", () => {
  it("the brief's worked example: 100,000 allocated, 30,000 committed, 20,000 paid → 10,000 committed, 70,000 available", () => {
    const entries: Entry[] = [
      { entryType: "allocation", amount: "100000.00" },
      { entryType: "commitment", amount: "30000.00" },
      ...recognise("20000.00", "30000.00"), // council: expenditure recognised when the payment is recorded
      { entryType: "payment", amount: "20000.00" },
    ];
    const b = balanceFromLedger(entries);
    expect(b).toMatchObject({ allocation: "100000.00", commitment: "10000.00", expenditure: "20000.00", paid: "20000.00", unpaid: "0.00", available: "70000.00" });
  });
  it("revisions, supplementary allocations and transfers change the allocation", () => {
    const b = balanceFromLedger([
      { entryType: "allocation", amount: "50000.00" }, { entryType: "revision", amount: "-5000.00" },
      { entryType: "supplementary", amount: "2500.50" }, { entryType: "transfer_in", amount: "1000.00" }, { entryType: "transfer_out", amount: "-700.25" },
    ]);
    expect(b.allocation).toBe("47800.25");
    expect(b.available).toBe("47800.25");
  });
  it("invoice above the commitment: commitment goes to zero, never negative, and the excess is still spent", () => {
    const b = balanceFromLedger([{ entryType: "allocation", amount: "1000.00" }, { entryType: "commitment", amount: "300.00" }, ...recognise("350.00", "300.00")]);
    expect(b).toMatchObject({ commitment: "0.00", expenditure: "350.00", available: "650.00", unpaid: "350.00" });
  });
  it("partial payments track unpaid expenditure", () => {
    const b = balanceFromLedger([{ entryType: "allocation", amount: "1000.00" }, { entryType: "commitment", amount: "600.00" }, ...recognise("600.00", "600.00"), { entryType: "payment", amount: "250.00" }]);
    expect(b).toMatchObject({ commitment: "0.00", expenditure: "600.00", paid: "250.00", unpaid: "350.00", available: "400.00" });
  });
  it("cancelling an approved purchase releases its commitment", () => {
    const b = balanceFromLedger([{ entryType: "allocation", amount: "1000.00" }, { entryType: "commitment", amount: "400.00" }, { entryType: "commitment_release", amount: "-400.00" }]);
    expect(b.available).toBe("1000.00");
  });
  it("uses exact decimals (no floating-point drift)", () => {
    expect(add("0.10", "0.20")).toBe("0.30");
    const many: Entry[] = Array.from({ length: 1000 }, () => ({ entryType: "commitment" as const, amount: "0.10" }));
    expect(balanceFromLedger([{ entryType: "allocation", amount: "100.00" }, ...many]).available).toBe("0.00");
    expect(fmt("1234567.5", "MVR")).toBe("MVR 1,234,567.50");
  });
  it("availability: warn needs an exception, block refuses, frozen lines refuse", () => {
    expect(checkAvailability({ available: "100.00" }, "50.00", "block").level).toBe("ok");
    expect(checkAvailability({ available: "100.00" }, "150.00", "warn")).toMatchObject({ ok: true, level: "warn", shortfall: "50.00" });
    expect(checkAvailability({ available: "100.00" }, "150.00", "block")).toMatchObject({ ok: false, level: "block" });
    expect(checkAvailability({ available: "100.00" }, "10.00", "warn", "frozen").ok).toBe(false);
  });
});
