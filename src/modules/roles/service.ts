// Roles and permissions editor.
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { PERMISSIONS, PERMISSION_KEYS } from "@/modules/access/catalog";
import type { OrgContext } from "@/modules/access/context";
import { requirePermission, requireWrite } from "@/modules/access/guards";

export async function listRoles(ctx: OrgContext) {
  requirePermission(ctx, "members.view");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const roles = await tx.select().from(schema.roles).orderBy(sql`is_system desc, name`);
    const perms = await tx.select().from(schema.rolePermissions);
    const counts = await tx.execute(sql`select role_id, count(*)::int as n from member_roles mr join organisation_members m on m.id = mr.member_id where m.status = 'active' group by role_id`);
    const n = new Map((counts.rows as { role_id: string; n: number }[]).map((r) => [r.role_id, r.n]));
    return roles.map((r) => ({ ...r, permissions: perms.filter((p) => p.roleId === r.id).map((p) => p.permissionKey), members: n.get(r.id) ?? 0 }));
  });
}

const roleSchema = z.object({
  name: text(2, 80, "Role name"),
  description: z.string().trim().max(200).optional().transform((v) => v || null),
  permissions: z.array(z.string()).default([]).transform((a) => [...new Set(a)].filter((k) => PERMISSION_KEYS.has(k))),
});

export async function createRole(ctx: OrgContext, input: unknown) {
  requireWrite(ctx, "roles.manage");
  const data = parse(roleSchema, input);
  const key = data.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 32) || "role";
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const exists = await tx.select().from(schema.roles).where(eq(schema.roles.key, key));
    if (exists.length) throw new ConflictError("A role with this name already exists.");
    const [r] = await tx.insert(schema.roles).values({ orgId: ctx.org.id, key, name: data.name, description: data.description }).returning();
    if (data.permissions.length) await tx.insert(schema.rolePermissions).values(data.permissions.map((k) => ({ orgId: ctx.org.id, roleId: r!.id, permissionKey: k })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "role.created", subjectType: "role", subjectId: r!.id, after: { name: data.name, permissions: data.permissions }, ...ctx.request });
    return r!.id;
  });
}

export async function updateRole(ctx: OrgContext, roleId: string, input: unknown) {
  requireWrite(ctx, "roles.manage");
  const data = parse(roleSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.roles).where(eq(schema.roles.id, parse(uuid, roleId)));
    if (!r) throw new NotFoundError("Role not found.");
    if (r.key === "owner") throw new ForbiddenError("The owner role always has every permission and cannot be edited.");
    const before = (await tx.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, r.id))).map((p) => p.permissionKey).sort();
    await tx.update(schema.roles).set({ name: data.name, description: data.description, updatedAt: new Date() }).where(eq(schema.roles.id, r.id));
    await tx.delete(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, r.id));
    if (data.permissions.length) await tx.insert(schema.rolePermissions).values(data.permissions.map((k) => ({ orgId: ctx.org.id, roleId: r.id, permissionKey: k })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "role.permissions_changed", subjectType: "role", subjectId: r.id,
      before: { name: r.name, permissions: before }, after: { name: data.name, permissions: [...data.permissions].sort() }, ...ctx.request });
  });
}

export async function deleteRole(ctx: OrgContext, roleId: string) {
  requireWrite(ctx, "roles.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [r] = await tx.select().from(schema.roles).where(eq(schema.roles.id, parse(uuid, roleId)));
    if (!r) throw new NotFoundError("Role not found.");
    if (r.isSystem) throw new ForbiddenError("Built-in roles cannot be deleted. You can change their permissions instead.");
    const used = await tx.select().from(schema.memberRoles).where(eq(schema.memberRoles.roleId, r.id));
    if (used.length) throw new ConflictError("Remove this role from all members before deleting it.");
    await tx.delete(schema.roles).where(eq(schema.roles.id, r.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "role.deleted", subjectType: "role", subjectId: r.id, before: { name: r.name }, ...ctx.request });
  });
}

export const PERMISSION_GROUPS = Object.entries(
  PERMISSIONS.reduce<Record<string, typeof PERMISSIONS[number][]>>((acc, p) => ((acc[p.module] ??= []).push(p), acc), {}),
);
