import { FolderKanban } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listProjects } from "@/modules/budgets/service";
import { listDepartments } from "@/modules/departments/service";
import { Card, EmptyState, formatDate, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { saveProjectAction } from "../budgets/actions";

export const metadata = { title: "Projects" };
export default async function Projects({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ edit?: string }> }) {
  const ctx = await orgPage((await params).org);
  const [projects, depts] = await Promise.all([listProjects(ctx), listDepartments(ctx)]);
  const { edit } = await searchParams;
  const editing = projects.find((p) => p.id === edit);
  const manage = can(ctx, "projects.manage") && !ctx.support;
  const base = `/o/${ctx.org.slug}`;
  return (
    <>
      <PageHeader title="Projects" description="Projects can have their own budget lines and purchase requests." crumbs={[{ label: "Overview", href: base }, { label: "Projects" }]} />
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <Card className="lg:col-span-2" pad={false} title={`${projects.length} project${projects.length === 1 ? "" : "s"}`}>
          {projects.length === 0 ? <EmptyState icon={<FolderKanban size={20} />} title="No projects yet" /> : (
            <table className="table"><thead><tr><th>Code</th><th>Name</th><th>Department</th><th>Dates</th><th>Status</th>{manage && <th />}</tr></thead>
              <tbody>{projects.map((p) => (
                <tr key={p.id}><td className="font-semibold">{p.code}</td><td>{p.name}</td><td className="text-[12.5px]">{depts.find((d) => d.id === p.departmentId)?.name ?? "—"}</td>
                  <td className="text-[12.5px] whitespace-nowrap">{p.startDate ? formatDate(p.startDate, ctx.org.timeZone) : "—"} – {p.endDate ? formatDate(p.endDate, ctx.org.timeZone) : "—"}</td>
                  <td><StatusBadge status={p.status === "active" ? "active" : p.status === "on_hold" ? "pending" : "cancelled"} label={p.status.replace("_", " ")} /></td>
                  {manage && <td className="text-right"><a className="link text-[13px]" href={`${base}/projects?edit=${p.id}`}>Edit</a></td>}</tr>
              ))}</tbody></table>
          )}
        </Card>
        {manage && (
          <Card title={editing ? `Edit ${editing.code}` : "Add project"}>
            <GenericForm key={editing?.id ?? "new"} idPrefix="pr" cols={1} action={saveProjectAction.bind(null, ctx.org.slug, editing?.id ?? null)} resetOnSuccess={!editing} submit={editing ? "Save" : "Add project"} fields={[
              { name: "code", label: "Code", defaultValue: editing?.code }, { name: "name", label: "Name", defaultValue: editing?.name },
              { name: "description", label: "Description", type: "textarea", defaultValue: editing?.description },
              { name: "departmentId", label: "Department", type: "select", defaultValue: editing?.departmentId ?? "", options: [{ value: "", label: "None" }, ...depts.map((d) => ({ value: d.id, label: d.name }))] },
              { name: "startDate", label: "Start", type: "date", defaultValue: editing?.startDate }, { name: "endDate", label: "End", type: "date", defaultValue: editing?.endDate },
              { name: "status", label: "Status", type: "select", defaultValue: editing?.status ?? "active", options: [["active", "Active"], ["on_hold", "On hold"], ["completed", "Completed"], ["cancelled", "Cancelled"]].map(([value, label]) => ({ value: value!, label: label! })) },
            ]} />
          </Card>
        )}
      </div>
    </>
  );
}
