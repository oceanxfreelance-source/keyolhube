// Departments.
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant } from "@/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { parse, text, uuid } from "@/lib/validation";
import { audit, diff } from "@/modules/audit/audit";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";

export async function listDepartments(ctx: OrgContext) {
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const rows = await tx.select({ d: schema.departments, headName: schema.users.name })
      .from(schema.departments)
      .leftJoin(schema.organisationMembers, eq(schema.organisationMembers.id, schema.departments.headMemberId))
      .leftJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId))
      .orderBy(schema.departments.code);
    const counts = await tx.execute(sql`select department_id, count(*)::int as n from organisation_members where status = 'active' and department_id is not null group by department_id`);
    const n = new Map((counts.rows as { department_id: string; n: number }[]).map((r) => [r.department_id, r.n]));
    return rows.map(({ d, headName }) => ({ ...d, headName, members: n.get(d.id) ?? 0 }));
  });
}

const deptSchema = z.object({
  code: text(1, 32, "Code").transform((v) => v.toUpperCase()),
  name: text(1, 120, "Name"),
  headMemberId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
  parentId: z.union([z.literal(""), uuid]).optional().transform((v) => v || null),
  active: z.preprocess((v) => v === undefined ? true : v === "on" || v === "true" || v === true, z.boolean()),
});

export async function saveDepartment(ctx: OrgContext, id: string | null, input: unknown) {
  requireFeature(ctx, "departments");
  requireWrite(ctx, "departments.manage");
  const data = parse(deptSchema, input);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    if (id) {
      const [cur] = await tx.select().from(schema.departments).where(eq(schema.departments.id, parse(uuid, id)));
      if (!cur) throw new NotFoundError("Department not found.");
      if (data.parentId === cur.id) throw new ValidationError("A department cannot be its own parent.");
      const d = diff(cur as unknown as Record<string, unknown>, data);
      if (!d.changed) return cur.id;
      await tx.update(schema.departments).set({ ...data, updatedAt: new Date() }).where(eq(schema.departments.id, cur.id));
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "department.updated", subjectType: "department", subjectId: cur.id, before: d.before, after: d.after, ...ctx.request });
      return cur.id;
    }
    const [row] = await tx.insert(schema.departments).values({ ...data, orgId: ctx.org.id }).returning();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "department.created", subjectType: "department", subjectId: row!.id, after: data, ...ctx.request });
    return row!.id;
  });
}
