import { acceptInvitation, inviteMember } from "@/modules/members/service";
import { listRoles } from "@/modules/roles/service";
import { createLine, createYear, saveActivityCode, setYearStatus } from "@/modules/budgets/service";
import { createRequest, decide, saveWorkflow, submitRequest } from "@/modules/requests/service";
import { ctxFor, makeOrg, makeUser } from "./helpers";
import type { SessionUser } from "@/modules/access/context";

const yr = new Date().getFullYear();
type Org = { id: string; slug: string };
export async function join(org: Org, owner: SessionUser, user: SessionUser, roleKey: string) {
  const c = await ctxFor(org.slug, owner);
  const { link } = await inviteMember(c, { email: user.email, roleIds: [(await listRoles(c)).find((r) => r.key === roleKey)!.id] }, "http://t");
  await acceptInvitation(user, link.split("/invite/")[1]!);
}
/** An org with a budget line, an approver, and one approved request for 10,000. */
export async function setup(type: "council" | "business") {
  const owner = await makeUser(`${type} owner`), emp = await makeUser(`${type} emp`), proc = await makeUser(`${type} proc`), fin = await makeUser(`${type} fin`);
  const org = await makeOrg(owner, type);
  await join(org, owner, emp, "employee"); await join(org, owner, proc, "procurement_officer"); await join(org, owner, fin, "finance_officer");
  const c = await ctxFor(org.slug, owner);
  const fy = await createYear(c, { label: String(yr), startDate: `${yr}-01-01`, endDate: `${yr}-12-31` });
  await setYearStatus(c, fy, "open");
  const code = await saveActivityCode(c, null, { code: "ACT-1", name: "Works" });
  const line = await createLine(c, { financialYearId: fy, activityCodeId: code, originalAmount: "50000" });
  await saveWorkflow(c, null, { name: "Owner", steps: [{ name: "Owner", mode: "any", type: "members", memberIds: [c.memberId] }] });
  const e = await ctxFor(org.slug, emp);
  const req = await createRequest(e, { title: "Office chairs", activityCodeId: code, items: [{ description: "Chair", quantity: "10", unitPrice: "1000" }] });
  await submitRequest(e, req);
  await decide(c, req, { decision: "approve" });
  return { owner, emp, proc, fin, org, line, req };
}

