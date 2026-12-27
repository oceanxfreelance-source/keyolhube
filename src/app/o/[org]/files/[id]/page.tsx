import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { attachmentsFor } from "@/modules/attachments/service";
import { getEmployee, EMPLOYEE_STATUS_LABEL } from "@/modules/hr/service";
import { canSeeFiles } from "@/modules/hr/personal-files";
import { hasSettlementFor } from "@/modules/hr/settlement";
import { Avatar, PageHeader, StatusBadge, formatDate } from "@/ui/core";
import { EmployeeFile } from "../../employees/[id]/EmployeeFile";

export default async function PersonalFilePage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (!ctx.features.has("hr") || !canSeeFiles(ctx)) notFound();
  const base = `/o/${ctx.org.slug}`;
  const d = await getEmployee(ctx, id).catch(() => null);
  if (!d) notFound();
  const e = d.employee;
  const manage = can(ctx, "hr.manage") && !ctx.support;
  const [files, settled] = await Promise.all([attachmentsFor(ctx, "employee", e.id), e.status === "terminated" ? hasSettlementFor(ctx, e.id) : false]);
  return (
    <div className="space-y-6">
      <PageHeader title={`Personal file: ${e.fullName}`} crumbs={[{ label: "Personal files", href: `${base}/files` }, { label: e.employeeNo }]}
        actions={<Link href={`${base}/files`} className="btn btn-sm"><ArrowLeft size={14} /> All files</Link>} />
      <section className="card p-4 flex items-center gap-3 rise">
        <Avatar name={e.fullName} size={48} src={e.photoFileId ? `/api/orgs/${ctx.org.slug}/files/${e.photoFileId}` : null} />
        <div className="flex-1 min-w-0"><Link className="font-semibold link" href={`${base}/employees/${e.id}`}>{e.fullName}</Link>
          <div className="text-[12.5px] text-ink-3">{[e.employeeNo, e.jobTitle, d.department, e.nationality === "MV" ? "Maldivian" : e.nationality, `joined ${formatDate(e.joinDate, "UTC")}`].filter(Boolean).join(" · ")}</div></div>
        <StatusBadge status={e.status === "terminated" ? "terminated" : "active"} label={EMPLOYEE_STATUS_LABEL[e.status]} />
      </section>
      <EmployeeFile slug={ctx.org.slug} employeeId={e.id} canEdit={manage} maldivian={e.nationality === "MV"} hasPhoto={!!e.photoFileId} hasSettlement={settled}
        rows={files.map((f) => ({ id: f.a.id, fileId: f.a.fileId, kind: f.a.kind, label: f.a.label, name: f.name, size: f.size, by: f.by, at: f.a.createdAt.toISOString() }))} />
    </div>
  );
}
