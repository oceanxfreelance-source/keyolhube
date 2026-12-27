// Personal files: HR's view of every employee's file, with how complete each one is.
import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import { ForbiddenError } from "@/lib/errors";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature } from "@/modules/access/guards";
import { EMPLOYEE_FILE, FILE_TYPE, isCore } from "./file-catalog";

export const canSeeFiles = (ctx: OrgContext) => can(ctx, "hr.manage") || can(ctx, "hr.view");

export async function personalFiles(ctx: OrgContext) {
  requireFeature(ctx, "hr");
  if (!canSeeFiles(ctx)) throw new ForbiddenError("Only HR can see personal files.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const E = schema.employees, A = schema.attachments;
    const emps = await tx.select({ id: E.id, name: E.fullName, employeeNo: E.employeeNo, jobTitle: E.jobTitle, nationality: E.nationality, status: E.status, photoFileId: E.photoFileId, department: schema.departments.name })
      .from(E).leftJoin(schema.departments, eq(schema.departments.id, E.departmentId)).orderBy(E.employeeNo);
    const files = emps.length ? await tx.select({ employeeId: A.subjectId, kind: A.kind, at: A.createdAt }).from(A).where(and(eq(A.subjectType, "employee"), inArray(A.subjectId, emps.map((e) => e.id)))) : [];
    const types = EMPLOYEE_FILE.flatMap((s) => s.types);
    return emps.map((e) => {
      const mine = files.filter((f) => f.employeeId === e.id);
      const kinds = new Set(mine.map((f) => f.kind ?? ""));
      const core = types.filter((t) => isCore(t.core, e.nationality === "MV"));
      const missing = core.filter((t) => !kinds.has(t.key)).map((t) => t.label);
      const sections = EMPLOYEE_FILE.map((s) => ({ key: s.key, n: mine.filter((f) => FILE_TYPE.get(f.kind ?? "")?.section === s.key).length }));
      const last = mine.reduce<Date | null>((d, f) => (!d || f.at > d ? f.at : d), null);
      return { ...e, documents: mine.length, coreTotal: core.length, coreDone: core.length - missing.length, missing, sections, last };
    });
  });
}
