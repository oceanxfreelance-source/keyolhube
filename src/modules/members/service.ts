// Members: invitations, accepting, roles, departments, suspension.
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, withUser } from "@/db";
import { randomToken, sha256 } from "@/lib/crypto";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { parse, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import type { OrgContext, SessionUser } from "@/modules/access/context";
import { requirePermission, requireWrite } from "@/modules/access/guards";

const INVITE_DAYS = 7;

export async function listMembers(ctx: OrgContext) {
  requirePermission(ctx, "members.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const members = await tx.select({
      id: schema.organisationMembers.id, userId: schema.users.id, name: schema.users.name, email: schema.users.email,
      status: schema.organisationMembers.status, jobTitle: schema.organisationMembers.jobTitle, departmentId: schema.organisationMembers.departmentId,
      joinedAt: schema.organisationMembers.joinedAt,
    }).from(schema.organisationMembers).innerJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId)).orderBy(schema.users.name);
    const mr = await tx.select({ memberId: schema.memberRoles.memberId, roleId: schema.memberRoles.roleId, roleName: schema.roles.name, roleKey: schema.roles.key })
      .from(schema.memberRoles).innerJoin(schema.roles, eq(schema.roles.id, schema.memberRoles.roleId));
    const invites = await tx.select().from(schema.invitations).where(and(isNull(schema.invitations.acceptedAt), isNull(schema.invitations.revokedAt))).orderBy(desc(schema.invitations.createdAt));
    return {
      members: members.map((m) => ({ ...m, roles: mr.filter((r) => r.memberId === m.id) })),
      invites: invites.map((i) => ({ ...i, expired: i.expiresAt < new Date() })),
    };
  });
}

export const inviteSchema = z.object({
  email: z.email("Enter a valid email address").transform((v) => v.trim().toLowerCase()),
  roleIds: z.array(uuid).min(1, "Choose at least one role"),
  departmentId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
});

/** Creates an invitation and returns the one-time link (shown to the admin until email sending is configured). */
export async function inviteMember(ctx: OrgContext, input: unknown, baseUrl: string) {
  requireWrite(ctx, "members.manage");
  const data = parse(inviteSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const roles = await tx.select({ id: schema.roles.id, key: schema.roles.key }).from(schema.roles).where(inArray(schema.roles.id, data.roleIds));
    if (roles.length !== data.roleIds.length) throw new ValidationError("One of the roles does not exist.");
    if (roles.some((r) => r.key === "owner") && !ctx.roles.some((r) => r.key === "owner")) throw new ForbiddenError("Only an owner can invite another owner.");
    // Plan limit: active members + open invitations.
    const [{ n } = { n: 0 }] = await tx.execute(sql`select
      (select count(*) from organisation_members where status = 'active') +
      (select count(*) from invitations where accepted_at is null and revoked_at is null and expires_at > now()) as n`).then((r) => r.rows as { n: number }[]);
    const [limit] = await tx.execute(sql`select p.max_users from subscriptions s join plans p on p.id = s.plan_id`).then((r) => r.rows as { max_users: number | null }[]);
    if (limit?.max_users && Number(n) >= limit.max_users) throw new ConflictError(`Your plan allows ${limit.max_users} users. Contact OceanX to upgrade.`);
    const existing = await tx.select({ id: schema.organisationMembers.id }).from(schema.organisationMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId)).where(eq(sql`lower(${schema.users.email})`, data.email));
    if (existing.length) throw new ConflictError("This person is already a member.");
    // Re-inviting the same email replaces the previous open invitation.
    await tx.update(schema.invitations).set({ revokedAt: new Date() }).where(and(eq(schema.invitations.email, data.email), isNull(schema.invitations.acceptedAt), isNull(schema.invitations.revokedAt)));
    const token = randomToken();
    const [inv] = await tx.insert(schema.invitations).values({
      orgId: ctx.org.id, email: data.email, roleIds: data.roleIds, departmentId: data.departmentId, tokenHash: sha256(token),
      invitedBy: ctx.user.id, expiresAt: new Date(Date.now() + INVITE_DAYS * 864e5),
    }).returning({ id: schema.invitations.id });
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "member.invited", subjectType: "invitation", subjectId: inv!.id,
      after: { email: data.email, roles: roles.map((r) => r.key), departmentId: data.departmentId }, ...ctx.request });
    return { link: `${baseUrl}/invite/${token}` };
  });
}

export async function revokeInvitation(ctx: OrgContext, invitationId: string) {
  requireWrite(ctx, "members.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [inv] = await tx.update(schema.invitations).set({ revokedAt: new Date() }).where(and(eq(schema.invitations.id, parse(uuid, invitationId)), isNull(schema.invitations.acceptedAt))).returning();
    if (!inv) throw new NotFoundError("Invitation not found.");
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "member.invitation_revoked", subjectType: "invitation", subjectId: inv.id, before: { email: inv.email }, ...ctx.request });
  });
}

export async function previewInvitation(token: string) {
  const { withSystem } = await import("@/db");
  return withSystem(async (tx) => {
    const r = await tx.execute(sql`select * from invitation_preview(${sha256(token)})`);
    return (r.rows[0] as { org_name: string; email: string; expired: boolean; used: boolean } | undefined) ?? null;
  });
}

export async function acceptInvitation(user: SessionUser, token: string) {
  return withUser(user.id, async (tx) => {
    let orgId: string;
    try {
      const r = await tx.execute(sql`select accept_invitation(${sha256(token)}, ${user.id}) as org_id`);
      orgId = (r.rows[0] as { org_id: string }).org_id;
    } catch (e) {
      const msg = (e as { message?: string; cause?: { message?: string } }).cause?.message ?? (e as Error).message ?? "";
      if (/different email/.test(msg)) throw new ForbiddenError("This invitation was sent to a different email address. Sign in with that address.");
      throw new ValidationError("This invitation is no longer valid. Ask your administrator for a new one.");
    }
    await tx.execute(sql`select set_config('app.org_id', ${orgId}, true)`);
    await audit(tx, { orgId, actorUserId: user.id, action: "member.joined", subjectType: "member", subjectId: user.id, after: { email: user.email } });
    const [org] = await tx.select({ slug: schema.organisations.slug }).from(schema.organisations).where(eq(schema.organisations.id, orgId));
    return org!.slug;
  });
}

const memberUpdateSchema = z.object({
  roleIds: z.array(uuid).min(1, "A member needs at least one role"),
  departmentId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
  jobTitle: z.string().trim().max(80).optional().transform((v) => v || null),
});

export async function updateMember(ctx: OrgContext, memberId: string, input: unknown) {
  requireWrite(ctx, "members.manage");
  const data = parse(memberUpdateSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [m] = await tx.select().from(schema.organisationMembers).where(eq(schema.organisationMembers.id, parse(uuid, memberId)));
    if (!m) throw new NotFoundError("Member not found.");
    const all = await tx.select({ id: schema.roles.id, key: schema.roles.key }).from(schema.roles);
    const chosen = all.filter((r) => data.roleIds.includes(r.id));
    if (chosen.length !== data.roleIds.length) throw new ValidationError("One of the roles does not exist.");
    const ownerRole = all.find((r) => r.key === "owner")!;
    const before = await tx.select({ roleId: schema.memberRoles.roleId }).from(schema.memberRoles).where(eq(schema.memberRoles.memberId, m.id));
    const wasOwner = before.some((r) => r.roleId === ownerRole.id), willBeOwner = data.roleIds.includes(ownerRole.id);
    const iAmOwner = ctx.roles.some((r) => r.key === "owner");
    if (wasOwner !== willBeOwner && !iAmOwner) throw new ForbiddenError("Only an owner can grant or remove the owner role.");
    if (wasOwner && !willBeOwner) await assertAnotherOwner(tx, ownerRole.id, m.id);
    await tx.delete(schema.memberRoles).where(eq(schema.memberRoles.memberId, m.id));
    await tx.insert(schema.memberRoles).values(data.roleIds.map((roleId) => ({ orgId: ctx.org.id, memberId: m.id, roleId })));
    await tx.update(schema.organisationMembers).set({ departmentId: data.departmentId, jobTitle: data.jobTitle, updatedAt: new Date() }).where(eq(schema.organisationMembers.id, m.id));
    const keys = (ids: string[]) => all.filter((r) => ids.includes(r.id)).map((r) => r.key).sort();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "member.access_changed", subjectType: "member", subjectId: m.id,
      before: { roles: keys(before.map((r) => r.roleId)), departmentId: m.departmentId, jobTitle: m.jobTitle },
      after: { roles: keys(data.roleIds), departmentId: data.departmentId, jobTitle: data.jobTitle }, ...ctx.request });
  });
}

async function assertAnotherOwner(tx: Parameters<Parameters<typeof withTenant>[2]>[0], ownerRoleId: string, exceptMemberId: string) {
  const r = await tx.execute(sql`select count(*)::int as n from member_roles mr join organisation_members m on m.id = mr.member_id
    where mr.role_id = ${ownerRoleId} and m.status = 'active' and m.id <> ${exceptMemberId}`);
  if (Number((r.rows[0] as { n: number }).n) < 1) throw new ConflictError("The organisation must keep at least one active owner.");
}

export async function setMemberStatus(ctx: OrgContext, memberId: string, status: "active" | "suspended") {
  requireWrite(ctx, "members.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [m] = await tx.select().from(schema.organisationMembers).where(eq(schema.organisationMembers.id, parse(uuid, memberId)));
    if (!m) throw new NotFoundError("Member not found.");
    if (m.userId === ctx.user.id) throw new ForbiddenError("You cannot change your own access.");
    if (status === "suspended") {
      const [owner] = await tx.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.key, "owner"));
      const isOwner = (await tx.select().from(schema.memberRoles).where(and(eq(schema.memberRoles.memberId, m.id), eq(schema.memberRoles.roleId, owner!.id)))).length > 0;
      if (isOwner) {
        if (!ctx.roles.some((r) => r.key === "owner")) throw new ForbiddenError("Only an owner can suspend another owner.");
        await assertAnotherOwner(tx, owner!.id, m.id);
      }
    }
    if (m.status === status) return;
    await tx.update(schema.organisationMembers).set({ status, updatedAt: new Date() }).where(eq(schema.organisationMembers.id, m.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: status === "suspended" ? "member.suspended" : "member.reactivated",
      subjectType: "member", subjectId: m.id, before: { status: m.status }, after: { status }, ...ctx.request });
  });
}
