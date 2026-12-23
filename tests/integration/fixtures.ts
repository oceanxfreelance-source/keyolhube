import { acceptInvitation, inviteMember } from "@/modules/members/service";
import { listRoles } from "@/modules/roles/service";
import { ctxFor, makeOrg, makeUser } from "./helpers";
import type { SessionUser } from "@/modules/access/context";

type Org = { id: string; slug: string };
export async function join(org: Org, owner: SessionUser, user: SessionUser, roleKey: string) {
  const c = await ctxFor(org.slug, owner);
  const { link } = await inviteMember(c, { email: user.email, roleIds: [(await listRoles(c)).find((r) => r.key === roleKey)!.id] }, "http://t");
  await acceptInvitation(user, link.split("/invite/")[1]!);
}
/** An organisation with an owner, an HR manager, a payroll officer, a department head, a manager and two employees. */
export async function setup(type: "council" | "business" | "sole_trader") {
  const owner = await makeUser(`${type} owner`), emp = await makeUser(`${type} emp`), outsider = await makeUser(`${type} outsider`), boss = await makeUser(`${type} boss`);
  const hr = await makeUser(`${type} hr`), payroll = await makeUser(`${type} payroll`), manager = await makeUser(`${type} manager`);
  const org = await makeOrg(owner, type);
  await join(org, owner, emp, "employee"); await join(org, owner, outsider, "employee"); await join(org, owner, boss, "department_head");
  await join(org, owner, hr, "hr_manager"); await join(org, owner, payroll, "payroll_officer"); await join(org, owner, manager, "manager");
  return { owner, emp, outsider, boss, hr, payroll, manager, org };
}
