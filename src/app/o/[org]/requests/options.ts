import "server-only";
import type { OrgContext } from "@/modules/access/context";
import { listActivityCodes, listProjects } from "@/modules/budgets/service";
import { listDepartments } from "@/modules/departments/service";

export async function requestOptions(ctx: OrgContext) {
  const [codes, depts, projects] = await Promise.all([
    ctx.features.has("activity_codes") ? listActivityCodes(ctx) : Promise.resolve([]),
    ctx.features.has("departments") ? listDepartments(ctx) : Promise.resolve([]),
    ctx.features.has("projects") ? listProjects(ctx) : Promise.resolve([]),
  ]);
  return {
    codes: codes.filter((c) => c.active).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
    departments: depts.filter((d) => d.active).map((d) => ({ value: d.id, label: d.name })),
    projects: projects.filter((p) => p.status === "active").map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })),
  };
}
