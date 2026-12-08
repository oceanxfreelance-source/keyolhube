// Permissions, editions, invitations and separation-of-duties rules through the service layer.
import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { acceptInvitation, inviteMember, listMembers, setMemberStatus, updateMember } from "@/modules/members/service";
import { createRole, deleteRole, listRoles, updateRole } from "@/modules/roles/service";
import { updateSettings } from "@/modules/organisations/service";
import { ctxFor, makeOrg, makeUser, ownerQuery } from "./helpers";

let owner: Awaited<ReturnType<typeof makeUser>>, emp: Awaited<ReturnType<typeof makeUser>>;
let council: { id: string; slug: string }, company: { id: string; slug: string }, other: { id: string; slug: string };

async function join(orgSlug: string, inviter: typeof owner, invitee: typeof owner, roleKey: string) {
  const ctx = await ctxFor(orgSlug, inviter);
  const role = ctx.roles.length ? (await listRoles(ctx)).find((r) => r.key === roleKey)! : null;
  const { link } = await inviteMember(ctx, { email: invitee.email, roleIds: [role!.id] }, "http://t");
  return acceptInvitation(invitee, link.split("/invite/")[1]!);
}

beforeAll(async () => {
  owner = await makeUser("Owner Person");
  emp = await makeUser("Employee Person");
  council = await makeOrg(owner, "council");
  company = await makeOrg(owner, "business");
  other = await makeOrg(owner, "other");
  await join(company.slug, owner, emp, "employee");
});

describe("editions", () => {
  it("a council gets VIYA companion features and never purchase orders or invoices", async () => {
    const c = await ctxFor(council.slug, owner);
    expect(c.features.has("viya_references")).toBe(true);
    expect(c.features.has("council_finance_tracking")).toBe(true);
    for (const f of ["purchase_orders", "invoices", "three_way_match", "payments"] as const) expect(c.features.has(f)).toBe(false);
    expect(c.permissions.has("po.issue")).toBe(false);
    expect(c.permissions.has("council.references")).toBe(true);
  });
  it("a private company gets the full procurement lifecycle and never VIYA", async () => {
    const c = await ctxFor(company.slug, owner);
    for (const f of ["purchase_orders", "invoices", "three_way_match", "payments"] as const) expect(c.features.has(f)).toBe(true);
    for (const f of ["viya_references", "council_procurement_tracking", "council_finance_tracking"] as const) expect(c.features.has(f)).toBe(false);
    expect(c.permissions.has("council.references")).toBe(false);
  });
  it("an 'other' organisation gets neither council nor business workflows by default", async () => {
    const c = await ctxFor(other.slug, owner);
    expect(c.features.has("purchase_orders")).toBe(false);
    expect(c.features.has("viya_references")).toBe(false);
    expect(c.features.has("purchase_requests")).toBe(true);
  });
  it("even a plan that wrongly lists VIYA cannot give it to a company (edition rules win)", async () => {
    await ownerQuery("insert into org_feature_overrides (org_id, feature_key, enabled, reason, set_by) values ($1, 'viya_references', true, 'test', $2)", [company.id, owner.id]);
    const c = await ctxFor(company.slug, owner);
    expect(c.features.has("viya_references")).toBe(false);
  });
});

describe("permissions", () => {
  it("an employee only has employee permissions and cannot manage anything", async () => {
    const c = await ctxFor(company.slug, emp);
    expect([...c.permissions]).toEqual(["requests.create"]);
    await expect(updateSettings(c, { financialYearStartMonth: 7, financialYearStartDay: 1, budgetControlDefault: "warn", requestNumberFormat: "PR-{SEQ:4}" })).rejects.toThrow(/permission/);
    await expect(createRole(c, { name: "Sneaky", permissions: ["settings.manage"] })).rejects.toThrow(/permission/);
    await expect(listMembers(c)).rejects.toThrow(/permission/);
  });
  it("the owner role cannot be edited and built-in roles cannot be deleted", async () => {
    const c = await ctxFor(company.slug, owner);
    const roles = await listRoles(c);
    await expect(updateRole(c, roles.find((r) => r.key === "owner")!.id, { name: "Owner", permissions: [] })).rejects.toThrow(/cannot be edited/);
    await expect(deleteRole(c, roles.find((r) => r.key === "employee")!.id)).rejects.toThrow(/cannot be deleted/);
  });
  it("unknown permission keys are dropped when saving a role", async () => {
    const c = await ctxFor(company.slug, owner);
    const id = await createRole(c, { name: "Auditor", permissions: ["audit.view", "superuser.everything"] });
    expect((await listRoles(c)).find((r) => r.id === id)!.permissions).toEqual(["audit.view"]);
  });
  it("you cannot suspend yourself, and the last owner cannot be removed", async () => {
    const c = await ctxFor(company.slug, owner);
    await expect(setMemberStatus(c, c.memberId!, "suspended")).rejects.toThrow(/own access/);
    const employeeRole = (await listRoles(c)).find((r) => r.key === "employee")!.id;
    await expect(updateMember(c, c.memberId!, { roleIds: [employeeRole] })).rejects.toThrow(/at least one active owner/);
  });
  it("a suspended member loses access immediately", async () => {
    const c = await ctxFor(company.slug, owner);
    const { members } = await listMembers(c);
    const m = members.find((x) => x.userId === emp.id)!;
    await setMemberStatus(c, m.id, "suspended");
    await expect(ctxFor(company.slug, emp)).rejects.toThrow();
    await setMemberStatus(c, m.id, "active");
    await expect(ctxFor(company.slug, emp)).resolves.toBeDefined();
  });
  it("a suspended organisation is closed to its members", async () => {
    await ownerQuery("update organisations set status = 'suspended' where id = $1", [other.id]).catch(() => null); // owner bypasses RLS but the trigger needs platform context
    await withTenant(other.id, owner.id, (tx) => tx.execute(sql`select 1`));
    const c = await ownerQuery("begin; select set_config('app.platform', 'on', true); update organisations set status = 'suspended' where id = $1; commit;".replace("$1", `'${other.id}'`));
    expect(c).toBeDefined();
    await expect(ctxFor(other.slug, owner)).rejects.toThrow(/suspended/);
  });
});

describe("invitations", () => {
  it("an invitation only works for the invited email, and only once", async () => {
    const c = await ctxFor(council.slug, owner);
    const role = (await listRoles(c)).find((r) => r.key === "finance_officer")!;
    const invited = await makeUser("Finance Person");
    const stranger = await makeUser("Stranger");
    const { link } = await inviteMember(c, { email: invited.email, roleIds: [role.id] }, "http://t");
    const token = link.split("/invite/")[1]!;
    await expect(acceptInvitation(stranger, token)).rejects.toThrow(/different email/);
    await expect(acceptInvitation(invited, token)).resolves.toBe(council.slug);
    await expect(acceptInvitation(invited, token)).rejects.toThrow(/no longer valid/);
    const fc = await ctxFor(council.slug, invited);
    expect(fc.roles.map((r) => r.key)).toEqual(["finance_officer"]);
    expect(fc.permissions.has("council.finance")).toBe(true);
    expect(fc.permissions.has("payments.record")).toBe(false); // business-only feature
  });
  it("only an owner can invite another owner", async () => {
    const c = await ctxFor(council.slug, owner);
    const roles = await listRoles(c);
    const adminLike = await makeUser("Manager Person");
    const { link } = await inviteMember(c, { email: adminLike.email, roleIds: [roles.find((r) => r.key === "manager")!.id] }, "http://t");
    await acceptInvitation(adminLike, link.split("/invite/")[1]!);
    // give the manager members.manage through a custom role, then try to invite an owner
    const custom = await createRole(c, { name: "People admin", permissions: ["members.view", "members.manage"] });
    const mgrMember = (await listMembers(c)).members.find((m) => m.userId === adminLike.id)!;
    await updateMember(c, mgrMember.id, { roleIds: [custom] });
    const mc = await ctxFor(council.slug, adminLike);
    await expect(inviteMember(mc, { email: "boss@example.test", roleIds: [roles.find((r) => r.key === "owner")!.id] }, "http://t")).rejects.toThrow(/Only an owner/);
  });
});
