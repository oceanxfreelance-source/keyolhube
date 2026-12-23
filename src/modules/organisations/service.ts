// Organisations: registration, profile and settings.
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, withUser, type Tx } from "@/db";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import { countryCode, currencyCode, optionalText, parse, text, timeZone } from "@/lib/validation";
import { audit, diff } from "@/modules/audit/audit";
import { seedLeaveTypes } from "@/modules/hr/service";
import { DEFAULT_PLAN_FOR, PERMISSIONS, ROLE_TEMPLATES, type OrgType } from "@/modules/access/catalog";
import type { OrgContext, SessionUser } from "@/modules/access/context";
import { requireWrite } from "@/modules/access/guards";

export const createOrgSchema = z.object({
  name: text(2, 160, "Organisation name"),
  type: z.enum(["council", "business", "other"], { error: "Choose an organisation type" }),
  baseCurrency: currencyCode.default("MVR"),
  timeZone: timeZone.default("Indian/Maldives"),
  country: countryCode.default("MV"),
  financialYearStartMonth: z.coerce.number().int().min(1).max(12).default(1),
});

export function slugify(name: string) {
  const s = name.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return s.length >= 3 ? s : `org-${s || "new"}`.slice(0, 40);
}

/** Copy the role templates into a new organisation; the owner template gets every permission explicitly. */
export async function seedRoles(tx: Tx, orgId: string) {
  const ids: Record<string, string> = {};
  for (const t of ROLE_TEMPLATES) {
    const [r] = await tx.insert(schema.roles).values({ orgId, key: t.key, name: t.name, description: t.description, isSystem: true }).returning({ id: schema.roles.id });
    ids[t.key] = r!.id;
    const perms = t.permissions === "*" ? PERMISSIONS.map((p) => p.key) : t.permissions;
    if (perms.length) await tx.insert(schema.rolePermissions).values(perms.map((k) => ({ orgId, roleId: r!.id, permissionKey: k })));
  }
  return ids;
}

export async function createOrganisation(user: SessionUser, input: unknown, opts: { isDemo?: boolean } = {}) {
  const data = parse(createOrgSchema, input);
  const base = slugify(data.name);
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = attempt === 0 ? base : `${base.slice(0, 34)}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      return await withUser(user.id, async (tx) => {
        const res = await tx.execute(sql`select create_organisation(${user.id}, ${data.name}, ${slug}, ${data.type}, ${data.baseCurrency},
          ${data.timeZone}, ${data.country}, ${data.financialYearStartMonth}::smallint, ${DEFAULT_PLAN_FOR[data.type as OrgType]}) as id`);
        const orgId = (res.rows[0] as { id: string }).id;
        // From here on act inside the new organisation (row-level security now applies to it).
        await tx.execute(sql`select set_config('app.org_id', ${orgId}, true)`);
        const roleIds = await seedRoles(tx, orgId);
        await seedLeaveTypes(tx, orgId);
        const [member] = await tx.select({ id: schema.organisationMembers.id }).from(schema.organisationMembers)
          .where(and(eq(schema.organisationMembers.orgId, orgId), eq(schema.organisationMembers.userId, user.id)));
        await tx.insert(schema.memberRoles).values({ orgId, memberId: member!.id, roleId: roleIds.owner! });
        await audit(tx, { orgId, actorUserId: user.id, action: "organisation.created", subjectType: "organisation", subjectId: orgId,
          after: { name: data.name, type: data.type, baseCurrency: data.baseCurrency, timeZone: data.timeZone, financialYearStartMonth: data.financialYearStartMonth, demo: !!opts.isDemo } });
        return { id: orgId, slug };
      });
    } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code;
      if (code === "23505" && attempt < 4) continue; // slug taken: try a suffixed one
      throw e;
    }
  }
  throw new ConflictError("Could not create a unique address for this organisation. Try a different name.");
}

export const profileSchema = z.object({
  name: text(2, 160, "Organisation name"),
  registrationNo: optionalText(80),
  address: optionalText(400),
  phone: optionalText(40),
  email: z.union([z.literal(""), z.email("Enter a valid email")]).optional().transform((v) => v || null),
  baseCurrency: currencyCode,
  timeZone,
  country: countryCode,
});

export async function updateProfile(ctx: OrgContext, input: unknown) {
  requireWrite(ctx, "settings.manage");
  const data = parse(profileSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [cur] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    const d = diff(cur as unknown as Record<string, unknown>, data);
    if (!d.changed) return;
    await tx.update(schema.organisations).set(data).where(eq(schema.organisations.id, ctx.org.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "organisation.profile_updated", subjectType: "organisation", subjectId: ctx.org.id, before: d.before, after: d.after, ...ctx.request });
  });
}

export const settingsSchema = z.object({
  financialYearStartMonth: z.coerce.number().int().min(1).max(12),
  financialYearStartDay: z.coerce.number().int().min(1).max(28),
  allowSelfApproval: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()).optional(),
  /** Payroll approval; left out means "unchanged". */
  approvals: z.enum(["required", "off"]).optional(),
});

export async function getSettings(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [org] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    const [settings] = await tx.select().from(schema.organisationSettings).where(eq(schema.organisationSettings.orgId, ctx.org.id));
    return { org: org!, settings: settings! };
  });
}

export async function updateSettings(ctx: OrgContext, input: unknown) {
  requireWrite(ctx, "settings.manage");
  const { approvals, ...rest } = parse(settingsSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [cur] = await tx.select().from(schema.organisationSettings).where(eq(schema.organisationSettings.orgId, ctx.org.id));
    const data: { financialYearStartMonth: number; financialYearStartDay: number; approvalsRequired?: boolean } = { financialYearStartMonth: rest.financialYearStartMonth, financialYearStartDay: rest.financialYearStartDay };
    if (approvals && (approvals === "required") !== cur!.approvalsRequired) {
      if (!ctx.roles.some((r) => r.key === "owner")) throw new ForbiddenError("Only the owner can switch approvals on or off.");
      data.approvalsRequired = approvals === "required";
    }
    const d = diff(cur as unknown as Record<string, unknown>, data);
    if (!d.changed) return;
    await tx.update(schema.organisationSettings).set({ ...data, updatedAt: new Date() }).where(eq(schema.organisationSettings.orgId, ctx.org.id));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "organisation.settings_updated", subjectType: "organisation_settings", subjectId: ctx.org.id, before: d.before, after: d.after, ...ctx.request });
  });
}

/** Overview figures for the dashboard: real counts from the database, nothing hard-coded. */
export async function overviewStats(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const one = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
    // One query at a time: a transaction uses a single connection.
    const members = await one(tx.select({ n: sql<number>`count(*)` }).from(schema.organisationMembers).where(eq(schema.organisationMembers.status, "active")));
    const pendingInvites = await one(tx.select({ n: sql<number>`count(*)` }).from(schema.invitations).where(sql`accepted_at is null and revoked_at is null and expires_at > now()`));
    const departments = await one(tx.select({ n: sql<number>`count(*)` }).from(schema.departments).where(eq(schema.departments.active, true)));
    const roles = await one(tx.select({ n: sql<number>`count(*)` }).from(schema.roles));
    // The company's activity feed is for people who may read the audit log; others see only their own actions.
    const mayAudit = ctx.permissions.has("audit.view");
    const recent = await tx.select({ action: schema.auditLogs.action, at: schema.auditLogs.at, actor: schema.users.name, subjectType: schema.auditLogs.subjectType })
      .from(schema.auditLogs).leftJoin(schema.users, eq(schema.users.id, schema.auditLogs.actorUserId))
      .where(mayAudit ? undefined : eq(schema.auditLogs.actorUserId, ctx.user.id))
      .orderBy(sql`${schema.auditLogs.seq} desc`).limit(8);
    const [settings] = await tx.select().from(schema.organisationSettings);
    const [org] = await tx.select({ logo: schema.organisations.logoFileId, address: schema.organisations.address }).from(schema.organisations).where(eq(schema.organisations.id, ctx.org.id));
    return { members, pendingInvites, departments, roles, recent, settings: settings!, hasLogo: !!org?.logo, hasAddress: !!org?.address };
  });
}
