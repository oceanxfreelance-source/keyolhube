import { describe, expect, it } from "vitest";
import { canTransition, matches, pickWorkflow, resolveApprovers, stepOutcome } from "@/modules/requests/workflow";

const facts = { amount: "15000.00", departmentId: "d1", activityCodeId: "a1", projectId: null, category: "IT", priority: "normal", budgetException: false };
describe("approval routing", () => {
  it("matches amount ranges as [min, max)", () => {
    expect(matches({ minAmount: "15000" }, facts)).toBe(true);
    expect(matches({ maxAmount: "15000" }, facts)).toBe(false);
    expect(matches({ minAmount: "1000", maxAmount: "20000" }, facts)).toBe(true);
  });
  it("matches departments, categories (case-insensitive) and exception-only", () => {
    expect(matches({ departmentIds: ["d2"] }, facts)).toBe(false);
    expect(matches({ categories: ["it"] }, facts)).toBe(true);
    expect(matches({ budgetExceptionOnly: true }, facts)).toBe(false);
  });
  it("picks the lowest priority active match", () => {
    const w = [{ id: "b", priority: 20, active: true, conditions: {} }, { id: "a", priority: 10, active: false, conditions: {} }, { id: "c", priority: 15, active: true, conditions: { maxAmount: "100" } }];
    expect(pickWorkflow(w, facts)?.id).toBe("b");
  });
  it("removes the requester, applies delegations, and dedupes", () => {
    const r = resolveApprovers(["m1", "m2", "m3"], { requesterMemberId: "m1", allowSelfApproval: false, delegations: [{ from: "m2", to: "m3" }] });
    expect(r).toEqual([{ memberId: "m3", viaDelegationFrom: "m2" }]);
    // delegation that lands on the requester is dropped too
    expect(resolveApprovers(["m2"], { requesterMemberId: "m1", allowSelfApproval: false, delegations: [{ from: "m2", to: "m1" }] })).toEqual([]);
  });
  it("any vs all steps", () => {
    expect(stepOutcome("any", ["approved", "superseded"])).toBe("approved");
    expect(stepOutcome("all", ["approved", "pending"])).toBe("pending");
    expect(stepOutcome("all", ["approved", "approved"])).toBe("approved");
  });
  it("the state machine refuses illegal moves", () => {
    expect(canTransition("draft", "completed")).toBe(false);
    expect(canTransition("rejected", "approved")).toBe(false);
    expect(canTransition("approved", "in_procurement")).toBe(true);
  });
});
