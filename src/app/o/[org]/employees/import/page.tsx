import { Download } from "lucide-react";
import { loadOrgContext, can } from "@/modules/access/context";
import { Card, EmptyState, PageHeader } from "@/ui/core";
import { commitImportAction, previewImportAction } from "../actions";
import { ImportForm } from "./ImportForm";

export const metadata = { title: "Import employees" };

export default async function ImportEmployees({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  const ctx = await loadOrgContext(org);
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Import employees" description="Move your staff in from Excel, a CSV file, or an export from your current HR system."
    crumbs={[{ label: "Overview", href: base }, { label: "Employees", href: `${base}/employees` }, { label: "Import" }]}
    actions={<a className="btn" href={`${base}/employees/import/template`}><Download size={16} /> Download template</a>} />;
  if (!ctx.features.has("hr") || !can(ctx, "hr.manage") || ctx.support) return <>{header}<Card><EmptyState title="You cannot import employees">Only HR can import employee records.</EmptyState></Card></>;
  return (
    <>
      {header}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2"><ImportForm base={base} preview={previewImportAction.bind(null, ctx.org.slug)} commit={commitImportAction.bind(null, ctx.org.slug)} /></div>
        <Card title="How it works">
          <ol className="list-decimal pl-5 space-y-2 text-[13.5px] text-ink-2">
            <li>Use the template, or your own sheet. Common column names like <i>Emp No</i>, <i>Designation</i>, <i>DOJ</i> or <i>ID Card No</i> are recognised.</li>
            <li>Required: <b>Employee no</b>, <b>Full name</b>, <b>Nationality</b>, <b>Join date</b>.</li>
            <li>Dates as DD/MM/YYYY, or real Excel dates. Nationality as a word (Maldivian, Indian) or code (MV, IN).</li>
            <li>Departments that do not exist yet are created. Supervisors are matched by employee number.</li>
            <li>Every row is checked first. If anything is wrong, nothing is imported and you see exactly which row and column to fix.</li>
            <li>Maldivians are enrolled in pension unless the file says No.</li>
            {!can(ctx, "hr.salary") && <li>You do not have salary access, so leave salary and bank columns empty.</li>}
          </ol>
          <p className="text-[12.5px] text-ink-3 mt-3">Up to 1,000 employees per file. Login accounts are not created; invite people afterwards from Settings.</p>
        </Card>
      </div>
    </>
  );
}
