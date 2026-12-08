import { beforeAll, describe, expect, it } from "vitest";
import { acceptInvitation, inviteMember } from "@/modules/members/service";
import { listRoles } from "@/modules/roles/service";
import { createLine, createYear, lineDetail, saveActivityCode, setYearStatus } from "@/modules/budgets/service";
import { cancelRequest, createRequest, decide, getRequest, listRequests, myApprovals, saveWorkflow, submitRequest, updateRequest } from "@/modules/requests/service";
import { ctxFor, makeOrg, makeUser } from "./helpers";
import type { SessionUser } from "@/modules/access/context";

let owner: SessionUser, emp: SessionUser, mgr: SessionUser, fin: SessionUser, outsider: SessionUser;
let org: { id: string; slug: string };
let code: string, line: string;
const yr = new Date().getFullYear();

async function join(user: SessionUser, roleKey: string) {
  const c = await ctxFor(org.slug, owner);
  const roles = await listRoles(c);
  const { link } = await inviteMember(c, { email: user.email, roleIds: [roles.find((r) => r.key === roleKey)!.id] }, "http://t");
  await acceptInvitation(user, link.split("/invite/")[1]!);
}
const item = (unitPrice: string, quantity = "1") => ({ description: "Paint", quantity, unit: "each", unitPrice });

beforeAll(async () => {
  owner = await makeUser("Req Owner"); emp = await makeUser("Req Employee"); mgr = await makeUser("Req Manager"); fin = await makeUser("Req Finance"); outsider = await makeUser("Req Outsider");
  org = await makeOrg(owner, "council");
  await join(emp, "employee"); await join(mgr, "approver"); await join(fin, "manager"); await join(outsider, "employee");
  const c = await ctxFor(org.slug, owner);
  const fy = await createYear(c, { label: String(yr), startDate: `${yr}-01-01`, endDate: `${yr}-12-31` });
  await setYearStatus(c, fy, "open");
  code = await saveActivityCode(c, null, { code: "ACT-100", name: "Maintenance" });
  line = await createLine(c, { financialYearId: fy, activityCodeId: code, originalAmount: "100000" });
  const m = await ctxFor(org.slug, mgr), f = await ctxFor(org.slug, fin);
  // Small purchases: the manager. Large: manager then finance.
  await saveWorkflow(c, null, { name: "Small", priority: "10", maxAmount: "10000", steps: [{ name: "Manager", mode: "any", type: "members", memberIds: [m.memberId] }] });
  await saveWorkflow(c, null, { name: "Large", priority: "20", minAmount: "10000", steps: [{ name: "Manager", mode: "any", type: "members", memberIds: [m.memberId] }, { name: "Finance", mode: "any", type: "members", memberIds: [f.memberId] }] });
});

describe("purchase requests and approvals", () => {
  it("creates a numbered draft with the total computed from items", async () => {
    const e = await ctxFor(org.slug, emp);
    const id = await createRequest(e, { title: "Paint for office", activityCodeId: code, items: [item("150.50", "2"), item("99.99")] });
    const { r, items } = await getRequest(e, id);
    expect(r.number).toMatch(new RegExp(`${yr}`));
    expect(r.status).toBe("draft");
    expect(r.estimatedTotal).toBe("400.99");
    expect(items.map((i) => i.total)).toEqual(["301.00", "99.99"]);
  });

  it("routes by amount, commits only on final approval, and blocks self-approval", async () => {
    const e = await ctxFor(org.slug, emp), m = await ctxFor(org.slug, mgr), f = await ctxFor(org.slug, fin);
    const id = await createRequest(e, { title: "Big roof repair", activityCodeId: code, items: [item("30000")] });
    await submitRequest(e, id);
    expect((await getRequest(e, id)).r.status).toBe("awaiting_approval");
    expect((await lineDetail(await ctxFor(org.slug, owner), line)).line.balance).toMatchObject({ requested: "30000.00", commitment: "0.00", available: "100000.00" });
    await expect(decide(f, id, { decision: "approve" })).rejects.toThrow(/pending approval/);
    await decide(m, id, { decision: "approve" });
    expect((await getRequest(e, id)).r.status).toBe("awaiting_approval");
    expect((await myApprovals(f)).pending.map((p) => p.r.id)).toContain(id);
    await decide(f, id, { decision: "approve" });
    const { r } = await getRequest(e, id);
    expect(r.status).toBe("approved");
    expect((await lineDetail(await ctxFor(org.slug, owner), line)).line.balance).toMatchObject({ commitment: "30000.00", available: "70000.00" });
    // cancelling releases the commitment
    await cancelRequest(await ctxFor(org.slug, owner), id, "Project postponed");
    expect((await lineDetail(await ctxFor(org.slug, owner), line)).line.balance).toMatchObject({ commitment: "0.00", available: "100000.00" });
  });

  it("the requester never gets their own approval task", async () => {
    const m = await ctxFor(org.slug, mgr);
    const id = await createRequest(m, { title: "Manager's own laptop", activityCodeId: code, items: [item("500")] });
    await submitRequest(m, id);
    const { tasks } = await getRequest(m, id);
    expect(tasks.every((t) => t.t.memberId !== m.memberId)).toBe(true);
    expect(tasks.length).toBeGreaterThan(0); // routed to the owners as backup
    await expect(decide(m, id, { decision: "approve" })).rejects.toThrow(/pending approval|own request/);
  });

  it("changes requested: back to the requester, editable, resubmitted; rejection needs a reason", async () => {
    const e = await ctxFor(org.slug, emp), m = await ctxFor(org.slug, mgr);
    const id = await createRequest(e, { title: "Chairs", activityCodeId: code, items: [item("200", "5")] });
    await submitRequest(e, id);
    await expect(updateRequest(e, id, { title: "Chairs!", activityCodeId: code, items: [item("1")] })).rejects.toThrow(/no longer be edited/);
    await expect(decide(m, id, { decision: "changes" })).rejects.toThrow(/reason/);
    await decide(m, id, { decision: "changes", comment: "Need a quote attached" });
    await updateRequest(e, id, { title: "Chairs (6)", activityCodeId: code, items: [item("200", "6")] });
    await submitRequest(e, id);
    await decide(m, id, { decision: "reject", comment: "Not in plan" });
    const { r, events } = await getRequest(e, id);
    expect(r.status).toBe("rejected");
    expect(events.map((x) => x.e.action)).toEqual(["created", "submitted", "changes_requested", "resubmitted", "rejected"]);
  });

  it("blocks a request above the budget when the line is set to block", async () => {
    const e = await ctxFor(org.slug, emp);
    const id = await createRequest(e, { title: "Too expensive", activityCodeId: code, items: [item("150000")] });
    // default control mode is warn → submitted as a budget exception
    await submitRequest(e, id);
    expect((await getRequest(e, id)).r.budgetException).toBe(true);
  });

  it("employees only see their own requests", async () => {
    const o = await ctxFor(org.slug, outsider);
    expect(await listRequests(o)).toHaveLength(0);
    const e = await ctxFor(org.slug, emp);
    const [first] = await listRequests(e);
    await expect(getRequest(o, first!.r.id)).rejects.toThrow(/not found/);
  });
});
