import { beforeAll, describe, expect, it } from "vitest";
import { decideLeave, listLeave, listLeaveTypes, requestLeave, saveEmployee, setSupervisorRole, supervisorInfo } from "@/modules/hr/service";
import { ctxFor, ownerQuery } from "./helpers";
import { setup } from "./fixtures";

describe("supervisor approves their team's leave", () => {
  let biz: Awaited<ReturnType<typeof setup>>, staff: string, sup: string, noAccount: string, annual: string;
  const notes = async (userId: string) => (await ownerQuery(`select type, title from notifications where user_id=$1 order by created_at`, [userId])).rows as { type: string; title: string }[];
  beforeAll(async () => {
    biz = await setup("business");
    const h = await ctxFor(biz.org.slug, biz.hr);
    // "outsider" is a plain Employee who will become the supervisor.
    sup = await saveEmployee(h, null, { employeeNo: "S1", fullName: "Sara Supervisor", nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", memberId: (await ctxFor(biz.org.slug, biz.outsider)).memberId, gender: "female" });
    staff = await saveEmployee(h, null, { employeeNo: "S2", fullName: "Sam Staff", nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", memberId: (await ctxFor(biz.org.slug, biz.emp)).memberId, managerId: sup, gender: "male" });
    noAccount = await saveEmployee(h, null, { employeeNo: "S3", fullName: "No Account", nationality: "MV", employmentType: "permanent", joinDate: "2020-01-01", gender: "male" });
    annual = (await listLeaveTypes(h, true)).find((t) => t.code === "ANNUAL")!.id;
  });

  it("sends leave to HR until the supervisor has the Supervisor role", async () => {
    const info = await supervisorInfo(await ctxFor(biz.org.slug, biz.hr), staff);
    expect(info.approver).toMatchObject({ kind: "hr", reason: "no_role", supervisor: "Sara Supervisor" });
    const id = await requestLeave(await ctxFor(biz.org.slug, biz.emp), { leaveTypeId: annual, startDate: "2027-03-01", endDate: "2027-03-01" });
    await expect(decideLeave(await ctxFor(biz.org.slug, biz.outsider), id, { decision: "approve" })).rejects.toThrow(/supervisor/);
    expect((await notes(biz.hr.id)).some((n) => n.type === "leave.requested" && n.title.includes("Sam Staff"))).toBe(true);
    expect((await notes(biz.outsider.id)).length).toBe(0);
    expect((await listLeave(await ctxFor(biz.org.slug, biz.emp), { scope: "mine" })).find((l) => l.id === id)!.waitingFor).toBe("HR");
    await decideLeave(await ctxFor(biz.org.slug, biz.hr), id, { decision: "approve" });
  });

  it("only HR can give the role, and only to someone with an account", async () => {
    await expect(setSupervisorRole(await ctxFor(biz.org.slug, biz.emp), sup, true)).rejects.toThrow();
    await expect(setSupervisorRole(await ctxFor(biz.org.slug, biz.hr), noAccount, true)).rejects.toThrow(/no user account/);
    await setSupervisorRole(await ctxFor(biz.org.slug, biz.hr), sup, true);
    expect((await notes(biz.outsider.id)).map((n) => n.type)).toContain("supervisor.granted");
    const info = await supervisorInfo(await ctxFor(biz.org.slug, biz.outsider), sup);
    expect([info.isSupervisor, info.hasSupervisorRole, info.team.map((t) => t.name)]).toEqual([true, true, ["Sam Staff"]]);
  });

  it("then the supervisor is notified, approves, and the employee is told", async () => {
    const id = await requestLeave(await ctxFor(biz.org.slug, biz.emp), { leaveTypeId: annual, startDate: "2027-03-08", endDate: "2027-03-09", reason: "Wedding" });
    expect((await listLeave(await ctxFor(biz.org.slug, biz.emp), { scope: "mine" })).find((l) => l.id === id)!.waitingFor).toBe("Sara Supervisor (supervisor)");
    expect((await notes(biz.outsider.id)).some((n) => n.type === "leave.requested" && n.title.includes("2 days"))).toBe(true);
    const supCtx = await ctxFor(biz.org.slug, biz.outsider);
    const queue = await listLeave(supCtx, { scope: "team", status: "pending" });
    expect(queue.filter((l) => l.canDecide).map((l) => l.id)).toEqual([id]);
    await decideLeave(supCtx, id, { decision: "approve" });
    expect((await notes(biz.emp.id)).some((n) => n.type === "leave.approved")).toBe(true);
    // The supervisor cannot decide anyone outside their team.
    const other = await requestLeave(await ctxFor(biz.org.slug, biz.hr), { employeeId: noAccount, leaveTypeId: annual, startDate: "2027-03-15", endDate: "2027-03-15" });
    await expect(decideLeave(supCtx, other, { decision: "approve" })).rejects.toThrow(/supervisor/);
  });

  it("removing the role sends the team's leave back to HR, and it is audited", async () => {
    await setSupervisorRole(await ctxFor(biz.org.slug, biz.hr), sup, false);
    expect((await supervisorInfo(await ctxFor(biz.org.slug, biz.hr), staff)).approver.kind).toBe("hr");
    const id = await requestLeave(await ctxFor(biz.org.slug, biz.emp), { leaveTypeId: annual, startDate: "2027-03-22", endDate: "2027-03-22" });
    await expect(decideLeave(await ctxFor(biz.org.slug, biz.outsider), id, { decision: "approve" })).rejects.toThrow(/supervisor/);
    const log = await ownerQuery(`select action from audit_logs where org_id=$1 and action like 'employee.supervisor%' order by seq`, [biz.org.id]);
    expect(log.rows.map((r) => r.action)).toEqual(["employee.supervisor_granted", "employee.supervisor_removed"]);
  });
});
