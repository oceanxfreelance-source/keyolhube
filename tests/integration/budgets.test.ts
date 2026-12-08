import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { acceptInvitation, inviteMember } from "@/modules/members/service";
import { listRoles } from "@/modules/roles/service";
import { createLine, createYear, decideAdjustment, decideTransfer, lineDetail, listLines, postLedger, requestAdjustment, requestTransfer, saveActivityCode } from "@/modules/budgets/service";
import { ctxFor, makeOrg, makeUser, ownerQuery } from "./helpers";

let owner: Awaited<ReturnType<typeof makeUser>>, fin: Awaited<ReturnType<typeof makeUser>>;
let org: { id: string; slug: string }, other: { id: string; slug: string };
let fy: string, lineA: string, lineB: string;

beforeAll(async () => {
  owner = await makeUser("Budget Owner");
  fin = await makeUser("Budget Approver");
  org = await makeOrg(owner, "council");
  other = await makeOrg(await makeUser("Other"), "business");
  const c = await ctxFor(org.slug, owner);
  const roles = await listRoles(c);
  const { link } = await inviteMember(c, { email: fin.email, roleIds: [roles.find((r) => r.key === "owner")!.id] }, "http://t");
  await acceptInvitation(fin, link.split("/invite/")[1]!);
  fy = await createYear(c, { label: "2027", startDate: "2027-01-01", endDate: "2027-12-31" });
  const a = await saveActivityCode(c, null, { code: "ACT-001", name: "Office Maintenance" });
  const b = await saveActivityCode(c, null, { code: "ACT-002", name: "Staff Training" });
  lineA = await createLine(c, { financialYearId: fy, activityCodeId: a, originalAmount: "100,000.00" });
  lineB = await createLine(c, { financialYearId: fy, activityCodeId: b, originalAmount: "75000" });
});

describe("budgets", () => {
  it("creates lines with an allocation ledger entry and correct balances", async () => {
    const lines = await listLines(await ctxFor(org.slug, owner), fy);
    expect(lines.map((l) => [l.code, l.balance.allocation, l.balance.available])).toEqual([["ACT-001", "100000.00", "100000.00"], ["ACT-002", "75000.00", "75000.00"]]);
  });
  it("the brief's worked example, through the database", async () => {
    const c = await ctxFor(org.slug, owner);
    await withTenant(org.id, owner.id, async (tx) => {
      await postLedger(tx, c, lineA, [{ entryType: "commitment", amount: "30000.00", sourceType: "test" }]);
      await postLedger(tx, c, lineA, [{ entryType: "commitment_release", amount: "-20000.00", sourceType: "test" }, { entryType: "expenditure", amount: "20000.00", sourceType: "test" }, { entryType: "payment", amount: "20000.00", sourceType: "test" }]);
    });
    const { line } = await lineDetail(c, lineA);
    expect(line.balance).toMatchObject({ allocation: "100000.00", commitment: "10000.00", expenditure: "20000.00", paid: "20000.00", available: "70000.00" });
  });
  it("rejects overlapping financial years and duplicate budget lines", async () => {
    const c = await ctxFor(org.slug, owner);
    await expect(createYear(c, { label: "2027b", startDate: "2027-06-01", endDate: "2028-05-31" })).rejects.toThrow(/overlaps/);
    const lines = await listLines(c, fy);
    await expect(createLine(c, { financialYearId: fy, activityCodeId: lines[0]!.activityCodeId, originalAmount: "10" })).rejects.toThrow(/already exists/);
  });
  it("rejects money with more than 2 decimals or text", async () => {
    const c = await ctxFor(org.slug, owner);
    await expect(requestTransfer(c, { fromLineId: lineB, toLineId: lineA, amount: "10.555", reason: "Rounding test" })).rejects.toThrow(/up to 2 decimals/);
    await expect(requestTransfer(c, { fromLineId: lineB, toLineId: lineA, amount: "abc", reason: "Text test" })).rejects.toThrow(/up to 2 decimals/);
  });
  it("transfers need a second person and move the money only when approved", async () => {
    const c = await ctxFor(org.slug, owner);
    const t = await requestTransfer(c, { fromLineId: lineB, toLineId: lineA, amount: "5000.50", reason: "Training moved to maintenance" });
    await expect(decideTransfer(c, t, true)).rejects.toThrow(/Someone else/);
    let lines = await listLines(c, fy);
    expect(lines.find((l) => l.id === lineB)!.balance.allocation).toBe("75000.00");
    await decideTransfer(await ctxFor(org.slug, fin), t, true);
    lines = await listLines(c, fy);
    expect(lines.find((l) => l.id === lineB)!.balance.allocation).toBe("69999.50");
    expect(lines.find((l) => l.id === lineA)!.balance.allocation).toBe("105000.50");
    await expect(decideTransfer(await ctxFor(org.slug, fin), t, true)).rejects.toThrow(/No pending/);
  });
  it("cannot transfer more than is available", async () => {
    await expect(requestTransfer(await ctxFor(org.slug, owner), { fromLineId: lineB, toLineId: lineA, amount: "999999", reason: "Too much money" })).rejects.toThrow(/available/);
  });
  it("revisions: approved by someone else; a reduction cannot exceed what is available", async () => {
    const c = await ctxFor(org.slug, owner), f = await ctxFor(org.slug, fin);
    const big = await requestAdjustment(c, lineB, { kind: "revision", amount: "-80000", reason: "Too large a cut" });
    await expect(decideAdjustment(f, big, true)).rejects.toThrow(/larger than the available/);
    const sup = await requestAdjustment(c, lineB, { kind: "supplementary", amount: "1000", reason: "Extra training funds" });
    await decideAdjustment(f, sup, true);
    expect((await listLines(c, fy)).find((l) => l.id === lineB)!.balance.allocation).toBe("70999.50");
    await expect(requestAdjustment(c, lineB, { kind: "supplementary", amount: "-5", reason: "Negative supplementary" })).rejects.toThrow(/positive/);
  });
  it("the ledger is append-only and invisible to other organisations", async () => {
    await expect(withTenant(org.id, owner.id, (tx) => tx.execute(sql`update budget_ledger set amount = 0`))).rejects.toThrow();
    await expect(ownerQuery("delete from budget_ledger where org_id = $1", [org.id])).rejects.toThrow(/append-only/);
    const n = await withTenant(other.id, owner.id, (tx) => tx.execute(sql`select count(*)::int as n from budget_line_balances`));
    expect((n.rows[0] as { n: number }).n).toBe(0);
  });
  it("an employee cannot see or change budgets", async () => {
    const emp = await makeUser("Budget Employee");
    const c = await ctxFor(org.slug, owner);
    const { link } = await inviteMember(c, { email: emp.email, roleIds: [(await listRoles(c)).find((r) => r.key === "employee")!.id] }, "http://t");
    await acceptInvitation(emp, link.split("/invite/")[1]!);
    const e = await ctxFor(org.slug, emp);
    await expect(listLines(e, fy)).rejects.toThrow(/permission/);
    await expect(requestTransfer(e, { fromLineId: lineB, toLineId: lineA, amount: "1", reason: "Sneaky transfer" })).rejects.toThrow(/permission/);
  });
});
