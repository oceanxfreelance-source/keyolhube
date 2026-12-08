import { Hash } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listActivityCodes } from "@/modules/budgets/service";
import { listDepartments } from "@/modules/departments/service";
import { Card, EmptyState, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { saveCodeAction } from "../budgets/actions";

export const metadata = { title: "Activity codes" };
export default async function ActivityCodes({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ edit?: string }> }) {
  const ctx = await orgPage((await params).org);
  const [codes, depts] = await Promise.all([listActivityCodes(ctx), listDepartments(ctx)]);
  const { edit } = await searchParams;
  const editing = codes.find((c) => c.id === edit);
  const manage = can(ctx, "activity_codes.manage") && !ctx.support;
  const base = `/o/${ctx.org.slug}`;
  const byId = new Map(codes.map((c) => [c.id, c]));
  return (
    <>
      <PageHeader title="Activity codes" description="Your organisation's own codes for activities and budgets. Any format works (for example ACT-001, 2.3.1 or MAINT-OFFICE). Sub-activities can sit under a parent." crumbs={[{ label: "Overview", href: base }, { label: "Activity codes" }]} />
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <Card className="lg:col-span-2" pad={false} title={`${codes.length} activity code${codes.length === 1 ? "" : "s"}`}>
          {codes.length === 0 ? <EmptyState icon={<Hash size={20} />} title="No activity codes yet" /> : (
            <table className="table"><thead><tr><th>Code</th><th>Name</th><th>Parent</th><th>Department</th><th>Status</th>{manage && <th />}</tr></thead>
              <tbody>{codes.map((c) => (
                <tr key={c.id}><td className="font-semibold num">{c.code}</td><td>{c.name}{c.description && <div className="text-[12px] text-ink-3">{c.description}</div>}</td>
                  <td className="text-[12.5px]">{c.parentId ? byId.get(c.parentId)?.code : "—"}</td><td className="text-[12.5px]">{depts.find((d) => d.id === c.departmentId)?.name ?? "—"}</td>
                  <td><StatusBadge status={c.active ? "active" : "cancelled"} label={c.active ? "Active" : "Inactive"} /></td>
                  {manage && <td className="text-right"><a className="link text-[13px]" href={`${base}/activity-codes?edit=${c.id}`}>Edit</a></td>}</tr>
              ))}</tbody></table>
          )}
        </Card>
        {manage && (
          <Card title={editing ? `Edit ${editing.code}` : "Add activity code"} actions={editing ? <a className="link text-[13px]" href={`${base}/activity-codes`}>Cancel</a> : undefined}>
            <GenericForm key={editing?.id ?? "new"} idPrefix="ac" cols={1} action={saveCodeAction.bind(null, ctx.org.slug, editing?.id ?? null)} resetOnSuccess={!editing} submit={editing ? "Save" : "Add activity code"} fields={[
              { name: "code", label: "Code", defaultValue: editing?.code, placeholder: "e.g. ACT-001" },
              { name: "name", label: "Name", defaultValue: editing?.name, placeholder: "e.g. Office maintenance" },
              { name: "description", label: "Description", type: "textarea", defaultValue: editing?.description },
              { name: "parentId", label: "Parent activity", type: "select", defaultValue: editing?.parentId ?? "", options: [{ value: "", label: "None (top level)" }, ...codes.filter((c) => c.id !== editing?.id).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }))] },
              { name: "departmentId", label: "Department", type: "select", defaultValue: editing?.departmentId ?? "", options: [{ value: "", label: "None" }, ...depts.map((d) => ({ value: d.id, label: `${d.code} · ${d.name}` }))] },
              ...(editing ? [{ name: "active", label: "Active", type: "checkbox" as const, defaultChecked: editing.active }] : []),
            ]} />
          </Card>
        )}
      </div>
    </>
  );
}
