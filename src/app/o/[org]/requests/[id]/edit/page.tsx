import { notFound, redirect } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { getRequest } from "@/modules/requests/service";
import { EDITABLE } from "@/modules/requests/workflow";
import { PageHeader } from "@/ui/core";
import { saveRequestAction } from "../../actions";
import { requestOptions } from "../../options";
import { RequestForm } from "../../RequestForm";

export default async function EditRequest({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`;
  const d = await getRequest(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  if (!EDITABLE.includes(d.r.status) || d.r.requesterMemberId !== ctx.memberId || ctx.support) redirect(`${base}/requests/${id}`);
  const opts = await requestOptions(ctx);
  const r = d.r;
  return (
    <>
      <PageHeader title={`Edit ${r.number}`} crumbs={[{ label: "Purchase requests", href: `${base}/requests` }, { label: r.number, href: `${base}/requests/${id}` }, { label: "Edit" }]} />
      <RequestForm action={saveRequestAction.bind(null, ctx.org.slug, r.id)} currency={r.currency} budgetsOn={ctx.features.has("budgets")} approvalsRequired={ctx.approvalsRequired} {...opts}
        initial={{ title: r.title, description: r.description ?? "", departmentId: r.departmentId ?? "", activityCodeId: r.activityCodeId ?? "", projectId: r.projectId ?? "", category: r.category ?? "", priority: r.priority, requiredDate: r.requiredDate ?? "", justification: r.justification ?? "", notes: r.notes ?? "",
          items: d.items.map((i) => ({ description: i.description, quantity: i.quantity, unit: i.unit, unitPrice: i.unitPrice })) }} />
    </>
  );
}
