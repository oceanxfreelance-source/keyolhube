import { Network } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listDepartments } from "@/modules/departments/service";
import { listMembers } from "@/modules/members/service";
import { Badge, Card, EmptyState, PageHeader, StatusBadge } from "@/ui/core";
import { saveDepartmentAction } from "./actions";
import { DepartmentForm } from "./DepartmentForm";

export const metadata = { title: "Departments" };

export default async function Departments({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ edit?: string }> }) {
  const ctx = await orgPage((await params).org);
  const { edit } = await searchParams;
  const depts = await listDepartments(ctx);
  const manage = can(ctx, "departments.manage") && !ctx.support;
  const members = can(ctx, "members.view") ? (await listMembers(ctx)).members.filter((m) => m.status === "active").map((m) => ({ id: m.id, name: m.name })) : [];
  const editing = depts.find((d) => d.id === edit);
  const base = `/o/${ctx.org.slug}`;
  return (
    <>
      <PageHeader title="Departments" description="Your organisation's structure. Departments are used for budgets, purchase requests and department-head approvals." crumbs={[{ label: "Overview", href: base }, { label: "Departments" }]} />
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <Card className="lg:col-span-2" pad={false} title={`${depts.length} department${depts.length === 1 ? "" : "s"}`}>
          {depts.length === 0 ? (
            <EmptyState icon={<Network size={20} />} title="No departments yet">{manage ? "Add your first department using the form." : "An administrator has not added departments yet."}</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Code</th><th>Name</th><th>Head</th><th className="text-right">Members</th><th>Status</th>{manage && <th />}</tr></thead>
                <tbody>
                  {depts.map((d) => (
                    <tr key={d.id}>
                      <td className="font-semibold num">{d.code}</td>
                      <td>{d.name}{d.parentId && <span className="text-ink-3 text-[12px]"> · under {depts.find((p) => p.id === d.parentId)?.code}</span>}</td>
                      <td>{d.headName ?? <span className="text-ink-3">Not set</span>}</td>
                      <td className="text-right num">{d.members}</td>
                      <td><StatusBadge status={d.active ? "active" : "cancelled"} label={d.active ? "Active" : "Inactive"} /></td>
                      {manage && <td className="text-right"><a className="link text-[13px]" href={`${base}/departments?edit=${d.id}`}>Edit</a></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {manage && (
          <Card title={editing ? `Edit ${editing.code}` : "Add department"} actions={editing ? <a href={`${base}/departments`} className="link text-[13px]">Cancel</a> : <Badge tone="neutral">Audited</Badge>}>
            <DepartmentForm key={editing?.id ?? "new"} action={saveDepartmentAction.bind(null, ctx.org.slug, editing?.id ?? null)} dept={editing} members={members} departments={depts} />
          </Card>
        )}
      </div>
    </>
  );
}
