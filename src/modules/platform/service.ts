// OceanX platform-owner administration. Works on organisation metadata, plans and subscriptions only.
// It cannot read an organisation's records; for support it creates a time-limited, read-only,
// logged support access grant that the organisation's administrators can see.
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withPlatform, withPlatformInOrg } from "@/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { editionAllows, FEATURES, type FeatureKey, type OrgType } from "@/modules/access/catalog";
import { isPlatformStaff, requireUser } from "@/modules/access/context";

export async function requirePlatform(roles: ("owner" | "support" | "billing")[] = ["owner", "support", "billing"]) {
  const user = await requireUser();
  const staff = await isPlatformStaff(user.id);
  if (!staff || !roles.includes(staff.role as "owner")) throw new ForbiddenError("OceanX platform staff only.");
  return { user, role: staff.role as "owner" | "support" | "billing" };
}

export async function platformOverview() {
  const { user } = await requirePlatform();
  return withPlatform(user.id, async (tx) => {
    const orgs = await tx.execute(sql`
      select o.id, o.name, o.slug, o.type, o.status, o.is_demo, o.created_at, p.key as plan_key, p.name as plan_name, s.status as sub_status,
        (select count(*)::int from organisation_members m where m.org_id = o.id and m.status = 'active') as members
      from organisations o left join subscriptions s on s.org_id = o.id left join plans p on p.id = s.plan_id
      order by o.created_at desc`);
    const users = await tx.execute(sql`select count(*)::int as n from users`);
    return {
      orgs: orgs.rows as { id: string; name: string; slug: string; type: OrgType; status: string; is_demo: boolean; created_at: Date; plan_key: string | null; plan_name: string | null; sub_status: string | null; members: number }[],
      userCount: Number((users.rows[0] as { n: number }).n),
    };
  });
}

export async function platformOrg(orgId: string) {
  const { user } = await requirePlatform();
  return withPlatform(user.id, async (tx) => {
    const [org] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, parse(uuid, orgId)));
    if (!org) throw new NotFoundError();
    const [sub] = await tx.select().from(schema.subscriptions).where(eq(schema.subscriptions.orgId, org.id));
    const overrides = await tx.select().from(schema.orgFeatureOverrides).where(eq(schema.orgFeatureOverrides.orgId, org.id));
    const grants = await tx.select({ g: schema.supportAccessGrants, staffName: schema.users.name }).from(schema.supportAccessGrants)
      .leftJoin(schema.users, eq(schema.users.id, schema.supportAccessGrants.staffUserId))
      .where(eq(schema.supportAccessGrants.orgId, org.id)).orderBy(desc(schema.supportAccessGrants.createdAt));
    const plans = await tx.select().from(schema.plans).orderBy(schema.plans.sortOrder);
    const members = await tx.execute(sql`select count(*)::int as n from organisation_members where org_id = ${org.id} and status = 'active'`);
    return { org, sub, overrides, grants, plans, memberCount: Number((members.rows[0] as { n: number }).n) };
  });
}

export async function setOrgStatus(orgId: string, status: "active" | "suspended", reason: string) {
  const { user } = await requirePlatform(["owner"]);
  if (reason.trim().length < 5) throw new ValidationError("Give a reason (at least 5 characters).");
  return withPlatformInOrg(user.id, parse(uuid, orgId), async (tx) => {
    const [org] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, orgId));
    if (!org) throw new NotFoundError();
    if (org.status === status) return;
    await tx.update(schema.organisations).set({ status }).where(eq(schema.organisations.id, orgId));
    const entry = { actorUserId: user.id, actorKind: "platform_staff" as const, action: status === "suspended" ? "platform.organisation_suspended" : "platform.organisation_activated", subjectType: "organisation", subjectId: orgId, before: { status: org.status }, after: { status }, comment: reason };
    await audit(tx, { ...entry, orgId }); // visible to the organisation
    await audit(tx, { ...entry, orgId: null }); // platform log
  });
}

const subSchema = z.object({
  planId: uuid,
  status: z.enum(["trial", "active", "past_due", "cancelled"]),
  currentPeriodEnd: z.union([z.literal(""), z.iso.date()]).optional().transform((v) => v || null),
  notes: z.string().trim().max(500).optional().transform((v) => v || null),
});

export async function setSubscription(orgId: string, input: unknown) {
  const { user } = await requirePlatform(["owner", "billing"]);
  const data = parse(subSchema, input);
  return withPlatformInOrg(user.id, parse(uuid, orgId), async (tx) => {
    const [org] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, orgId));
    const [plan] = await tx.select().from(schema.plans).where(eq(schema.plans.id, data.planId));
    if (!org || !plan) throw new NotFoundError();
    const edition = org.type === "council" ? "council" : "business";
    if (plan.edition !== "any" && plan.edition !== edition) throw new ValidationError(`The ${plan.name} plan is not available for this organisation type.`);
    const [cur] = await tx.select().from(schema.subscriptions).where(eq(schema.subscriptions.orgId, orgId));
    await tx.update(schema.subscriptions).set({ planId: data.planId, status: data.status, currentPeriodEnd: data.currentPeriodEnd, notes: data.notes, updatedAt: new Date() }).where(eq(schema.subscriptions.orgId, orgId));
    const entry = { actorUserId: user.id, actorKind: "platform_staff" as const, action: "platform.subscription_changed", subjectType: "subscription", subjectId: orgId,
      before: cur ? { planId: cur.planId, status: cur.status } : null, after: { planId: data.planId, plan: plan.key, status: data.status } };
    await audit(tx, { ...entry, orgId });
    await audit(tx, { ...entry, orgId: null });
  });
}

const overrideSchema = z.object({
  feature: z.string().refine((f) => f in FEATURES, "Unknown feature"),
  mode: z.enum(["plan", "on", "off"]),
  reason: z.string().trim().max(300).optional().default(""),
});

export async function setFeatureOverride(orgId: string, input: unknown) {
  const { user } = await requirePlatform(["owner"]);
  const data = parse(overrideSchema, input);
  return withPlatformInOrg(user.id, parse(uuid, orgId), async (tx) => {
    const [org] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, orgId));
    if (!org) throw new NotFoundError();
    if (data.mode === "on" && !editionAllows(org.type, data.feature as FeatureKey))
      throw new ValidationError(`${FEATURES[data.feature as FeatureKey]} can never be enabled for a ${org.type === "council" ? "council" : "non-council organisation"}.`);
    if (data.mode !== "plan" && data.reason.length < 5) throw new ValidationError("Give a reason for the override.");
    await tx.delete(schema.orgFeatureOverrides).where(and(eq(schema.orgFeatureOverrides.orgId, orgId), eq(schema.orgFeatureOverrides.featureKey, data.feature)));
    if (data.mode !== "plan") await tx.insert(schema.orgFeatureOverrides).values({ orgId, featureKey: data.feature, enabled: data.mode === "on", reason: data.reason, setBy: user.id });
    const entry = { actorUserId: user.id, actorKind: "platform_staff" as const, action: "platform.feature_override", subjectType: "organisation", subjectId: orgId, after: { feature: data.feature, mode: data.mode }, comment: data.reason || null };
    await audit(tx, { ...entry, orgId });
    await audit(tx, { ...entry, orgId: null });
  });
}

const grantSchema = z.object({ reason: text(10, 300, "Reason"), hours: z.coerce.number().int().min(1).max(72) });

export async function createSupportGrant(orgId: string, input: unknown) {
  const { user } = await requirePlatform(["owner", "support"]);
  const data = parse(grantSchema, input);
  return withPlatformInOrg(user.id, parse(uuid, orgId), async (tx) => {
    const [g] = await tx.insert(schema.supportAccessGrants).values({ orgId, staffUserId: user.id, reason: data.reason, grantedBy: user.id, expiresAt: new Date(Date.now() + data.hours * 36e5) }).returning();
    const entry = { actorUserId: user.id, actorKind: "platform_staff" as const, action: "platform.support_access_granted", subjectType: "support_access_grant", subjectId: g!.id, after: { hours: data.hours, expiresAt: g!.expiresAt }, comment: data.reason };
    await audit(tx, { ...entry, orgId });
    await audit(tx, { ...entry, orgId: null });
  });
}

export async function revokeSupportGrant(orgId: string, grantId: string) {
  const { user } = await requirePlatform(["owner", "support"]);
  return withPlatformInOrg(user.id, parse(uuid, orgId), async (tx) => {
    const [g] = await tx.update(schema.supportAccessGrants).set({ revokedAt: new Date() })
      .where(and(eq(schema.supportAccessGrants.id, parse(uuid, grantId)), eq(schema.supportAccessGrants.orgId, orgId), isNull(schema.supportAccessGrants.revokedAt), gt(schema.supportAccessGrants.expiresAt, new Date()))).returning();
    if (!g) throw new NotFoundError("No active grant.");
    const entry = { actorUserId: user.id, actorKind: "platform_staff" as const, action: "platform.support_access_revoked", subjectType: "support_access_grant", subjectId: g.id };
    await audit(tx, { ...entry, orgId });
    await audit(tx, { ...entry, orgId: null });
  });
}

export async function listPlans() {
  const { user } = await requirePlatform();
  return withPlatform(user.id, async (tx) => {
    const plans = await tx.select().from(schema.plans).orderBy(schema.plans.sortOrder);
    const pf = await tx.select().from(schema.planFeatures);
    return plans.map((p) => ({ ...p, features: pf.filter((f) => f.planId === p.id).map((f) => f.featureKey) }));
  });
}

const planSchema = z.object({
  name: text(2, 60, "Plan name"),
  maxUsers: z.union([z.literal(""), z.coerce.number().int().min(1).max(100000)]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  active: z.preprocess((v) => v === "on" || v === true || v === "true", z.boolean()),
  features: z.array(z.string()).default([]).transform((a) => [...new Set(a)].filter((f) => f in FEATURES)),
});

export async function updatePlan(planId: string, input: unknown) {
  const { user } = await requirePlatform(["owner"]);
  const data = parse(planSchema, input);
  return withPlatform(user.id, async (tx) => {
    const [p] = await tx.select().from(schema.plans).where(eq(schema.plans.id, parse(uuid, planId)));
    if (!p) throw new NotFoundError();
    const edition: OrgType = p.edition === "council" ? "council" : "business";
    const bad = data.features.filter((f) => p.edition !== "any" && !editionAllows(edition, f as FeatureKey));
    if (bad.length) throw new ValidationError(`Not allowed in a ${p.edition} plan: ${bad.map((f) => FEATURES[f as FeatureKey]).join(", ")}.`);
    const before = (await tx.select().from(schema.planFeatures).where(eq(schema.planFeatures.planId, p.id))).map((f) => f.featureKey).sort();
    await tx.update(schema.plans).set({ name: data.name, maxUsers: data.maxUsers, active: data.active, updatedAt: new Date() }).where(eq(schema.plans.id, p.id));
    await tx.delete(schema.planFeatures).where(eq(schema.planFeatures.planId, p.id));
    if (data.features.length) await tx.insert(schema.planFeatures).values(data.features.map((featureKey) => ({ planId: p.id, featureKey })));
    await audit(tx, { orgId: null, actorUserId: user.id, actorKind: "platform_staff", action: "platform.plan_updated", subjectType: "plan", subjectId: p.id,
      before: { name: p.name, maxUsers: p.maxUsers, active: p.active, features: before }, after: { ...data, features: [...data.features].sort() } });
  });
}

export async function platformAudit(limit = 100) {
  const { user } = await requirePlatform();
  return withPlatform(user.id, (tx) => tx.select({ log: schema.auditLogs, actorName: schema.users.name }).from(schema.auditLogs)
    .leftJoin(schema.users, eq(schema.users.id, schema.auditLogs.actorUserId)).where(isNull(schema.auditLogs.orgId)).orderBy(desc(schema.auditLogs.seq)).limit(limit));
}
