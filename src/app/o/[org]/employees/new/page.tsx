import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { employeeFormOptions } from "@/modules/hr/service";
import { Card, PageHeader } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { saveEmployeeAction } from "../actions";
import { employeeFields } from "../fields";

export const metadata = { title: "Add employee" };

export default async function NewEmployee({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!ctx.features.has("hr") || !can(ctx, "hr.manage") || ctx.support) notFound();
  const base = `/o/${ctx.org.slug}`;
  const opts = await employeeFormOptions(ctx);
  return (
    <>
      <PageHeader title="Add employee" description="Only the number, name, nationality, employment type and joining date are required. You can add the rest later." crumbs={[{ label: "Employees", href: `${base}/employees` }, { label: "Add" }]} />
      <Card><GenericForm idPrefix="emp" cols={3} action={saveEmployeeAction.bind(null, ctx.org.slug, null)} submit="Add employee" fields={employeeFields(opts, {}, can(ctx, "hr.salary"))} /></Card>
    </>
  );
}
