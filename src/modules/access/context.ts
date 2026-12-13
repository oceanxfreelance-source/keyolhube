// The organisation access guard. Every organisation page and server action starts with
// requireOrg(slug, permission?). It checks, on the server: signed in, user active, organisation active,
// membership active (or an active, time-limited support grant), the permission, and loads the features
// the organisation's type and plan allow.
import "server-only";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { cache } from "react";
import { schema, withPlatform, withTenant, withUser, type Tx } from "@/db";
import { auth } from "@/lib/auth";
import { ForbiddenError, NotFoundError, UnauthenticatedError } from "@/lib/errors";
import { effectiveFeatures, PERMISSIONS, type FeatureKey, type OrgType } from "./catalog";

export type SessionUser = { id: string; name: string; email: string };

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) return null;
  const u = await withUser(s.user.id, (tx) => tx.select().from(schema.users).where(eq(schema.users.id, s.user.id)).then((r) => r[0]));
  if (!u || u.status !== "active") return null;
  return { id: u.id, name: u.name, email: u.email };
});

export async function requireUser(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) throw new UnauthenticatedError();
  return u;
}

export type OrgSummary = { id: string; slug: string; name: string; type: OrgType; status: "active" | "suspended"; isDemo: boolean; logoFileId: string | null };

export type OrgContext = {
  user: SessionUser;
  org: OrgSummary & { baseCurrency: string; timeZone: string; country: string };
  memberId: string | null;
  departmentId: string | null;
  roles: { id: string; key: string; name: string }[];
  permissions: Set<string>;
  features: Set<FeatureKey>;
  planKey: string;
  planName: string;
  /** False only when the owner of a non-council organisation has switched approvals off in Settings. */
  approvalsRequired: boolean;
  /** True when a platform staff member is viewing under a support access grant (read-only). */
  support: { grantId: string; expiresAt: Date } | null;
  request: { ip: string | null; userAgent: string | null };
};

/** Permissions available in support mode: viewing only. */
const SUPPORT_PERMISSIONS = ["members.view", "audit.view", "budgets.view", "requests.view_all", "suppliers.view", "reports.view", "assets.view", "stock.view"];

async function loadFeatures(tx: Tx, orgId: string, type: OrgType) {
  const sub = (await tx.select({ planId: schema.subscriptions.planId, status: schema.subscriptions.status }).from(schema.subscriptions).where(eq(schema.subscriptions.orgId, orgId)))[0];
  if (!sub) return { features: new Set<FeatureKey>(), planKey: "none", planName: "No plan" };
  const plan = (await tx.select({ key: schema.plans.key, name: schema.plans.name }).from(schema.plans).where(eq(schema.plans.id, sub.planId)))[0];
  const pf = await tx.select({ f: schema.planFeatures.featureKey }).from(schema.planFeatures).where(eq(schema.planFeatures.planId, sub.planId));
  const ov = await tx.select({ feature: schema.orgFeatureOverrides.featureKey, enabled: schema.orgFeatureOverrides.enabled }).from(schema.orgFeatureOverrides).where(eq(schema.orgFeatureOverrides.orgId, orgId));
  const features = sub.status === "cancelled" ? new Set<FeatureKey>() : effectiveFeatures(type, pf.map((r) => r.f), ov);
  return { features, planKey: plan?.key ?? "none", planName: plan?.name ?? "No plan" };
}

/** Permissions only count when the feature they belong to is enabled for the organisation. */
export function filterByFeatures(perms: Iterable<string>, features: Set<FeatureKey>) {
  const byKey = new Map(PERMISSIONS.map((p) => [p.key, p]));
  const out = new Set<string>();
  for (const k of perms) {
    const p = byKey.get(k);
    if (p && (!p.feature || features.has(p.feature))) out.add(k);
  }
  return out;
}

export const loadOrgContext = cache(async (slug: string): Promise<OrgContext> => {
  const user = await requireUser();
  const h = await headers();
  return resolveOrgContext(slug, user, { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, userAgent: h.get("user-agent") });
});

/** The guard's core, without Next.js request objects (used by loadOrgContext and by tests). */
export async function resolveOrgContext(slug: string, user: SessionUser, request: OrgContext["request"]): Promise<OrgContext> {
  // 1. Resolve the organisation. RLS only shows organisations the user is an active member of.
  const org = await withUser(user.id, async (tx) => (await tx.select().from(schema.organisations).where(eq(schema.organisations.slug, slug)))[0]);
  if (org) {
    if (org.status !== "active") throw new ForbiddenError("This organisation is suspended. Please contact OceanX support.");
    return withTenant(org.id, user.id, async (tx) => {
      const member = (await tx.select().from(schema.organisationMembers).where(and(eq(schema.organisationMembers.orgId, org.id), eq(schema.organisationMembers.userId, user.id))))[0];
      if (!member || member.status !== "active") throw new ForbiddenError("Your access to this organisation is suspended.");
      const roleRows = await tx.select({ id: schema.roles.id, key: schema.roles.key, name: schema.roles.name })
        .from(schema.memberRoles).innerJoin(schema.roles, eq(schema.roles.id, schema.memberRoles.roleId))
        .where(eq(schema.memberRoles.memberId, member.id));
      const permRows = roleRows.length
        ? await tx.select({ k: schema.rolePermissions.permissionKey }).from(schema.rolePermissions).where(inArray(schema.rolePermissions.roleId, roleRows.map((r) => r.id)))
        : [];
      const { features, planKey, planName } = await loadFeatures(tx, org.id, org.type);
      const approvalsRequired = await loadApprovalsRequired(tx, org.id);
      return {
        user, org: toOrg(org), memberId: member.id, departmentId: member.departmentId, roles: roleRows,
        permissions: filterByFeatures(permRows.map((r) => r.k), features), features, planKey, planName, approvalsRequired, support: null, request,
      };
    });
  }
  // A suspended member cannot see the organisation row; tell them clearly instead of "not found".
  const suspended = await withUser(user.id, async (tx) => (await tx.execute(sql`
    select 1 from organisation_members m where m.user_id = ${user.id} and m.status = 'suspended'
      and m.org_id = (select id from organisations_by_slug(${slug}))`)).rows.length > 0);
  if (suspended) throw new ForbiddenError("Your access to this organisation is suspended.");
  // 2. Not a member: platform staff may view with an active support access grant (read-only, logged).
  const support = await withPlatform(user.id, async (tx) => {
    const staff = (await tx.select().from(schema.platformStaff).where(eq(schema.platformStaff.userId, user.id)))[0];
    if (!staff) return null;
    const o = (await tx.select().from(schema.organisations).where(eq(schema.organisations.slug, slug)))[0];
    if (!o) return null;
    const grant = (await tx.select().from(schema.supportAccessGrants).where(and(
      eq(schema.supportAccessGrants.orgId, o.id), eq(schema.supportAccessGrants.staffUserId, user.id),
      isNull(schema.supportAccessGrants.revokedAt), gt(schema.supportAccessGrants.expiresAt, new Date()))))[0];
    return grant ? { org: o, grant } : null;
  });
  if (!support) throw new NotFoundError("Organisation not found, or you are not a member.");
  const { org: o, grant } = support;
  const { features, planKey, planName, approvalsRequired } = await withTenant(o.id, user.id, async (tx) => ({ ...(await loadFeatures(tx, o.id, o.type)), approvalsRequired: await loadApprovalsRequired(tx, o.id) }));
  return {
    user, org: toOrg(o), memberId: null, departmentId: null, roles: [],
    permissions: filterByFeatures(SUPPORT_PERMISSIONS, features), features, planKey, planName, approvalsRequired,
    support: { grantId: grant.id, expiresAt: grant.expiresAt }, request,
  };
}

async function loadApprovalsRequired(tx: { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> }, orgId: string) {
  const r = await tx.execute(sql`select approvals_required(${orgId}) as a`);
  return (r.rows[0] as { a: boolean }).a !== false;
}

function toOrg(o: typeof schema.organisations.$inferSelect) {
  return { id: o.id, slug: o.slug, name: o.name, type: o.type, status: o.status, isDemo: o.isDemo, logoFileId: o.logoFileId, baseCurrency: o.baseCurrency, timeZone: o.timeZone, country: o.country };
}

/** The guard. Throws ForbiddenError if the permission (or any of a list) is missing. Support mode is read-only. */
export async function requireOrg(slug: string, permission?: string | string[], opts: { write?: boolean } = {}): Promise<OrgContext> {
  const ctx = await loadOrgContext(slug);
  if (opts.write && ctx.support) throw new ForbiddenError("Support access is read-only.");
  if (permission) {
    const list = Array.isArray(permission) ? permission : [permission];
    if (!list.some((p) => ctx.permissions.has(p))) throw new ForbiddenError();
  }
  return ctx;
}

export function hasFeature(ctx: Pick<OrgContext, "features">, f: FeatureKey) { return ctx.features.has(f); }
export function can(ctx: Pick<OrgContext, "permissions">, p: string) { return ctx.permissions.has(p); }

/** Organisations the signed-in user belongs to (for the switcher). */
export async function myOrganisations(userId: string): Promise<(OrgSummary & { memberStatus: string })[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx.select({ o: schema.organisations, m: schema.organisationMembers })
      .from(schema.organisationMembers).innerJoin(schema.organisations, eq(schema.organisations.id, schema.organisationMembers.orgId))
      .where(eq(schema.organisationMembers.userId, userId)).orderBy(schema.organisations.name);
    return rows.map(({ o, m }) => ({ ...toOrg(o), memberStatus: m.status }));
  });
}

export async function isPlatformStaff(userId: string) {
  return withPlatform(userId, async (tx) => (await tx.select().from(schema.platformStaff).where(eq(schema.platformStaff.userId, userId)))[0] ?? null);
}
