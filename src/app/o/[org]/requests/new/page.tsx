import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { Card, EmptyState, PageHeader } from "@/ui/core";
import { saveRequestAction } from "../actions";
import { requestOptions } from "../options";
import { RequestForm } from "../RequestForm";

export const metadata = { title: "New purchase request" };

export default async function NewRequest({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="New purchase request" crumbs={[{ label: "Purchase requests", href: `${base}/requests` }, { label: "New" }]} />;
  if (!can(ctx, "requests.create") || ctx.support || !ctx.features.has("purchase_requests")) return <>{header}<Card><EmptyState title="You cannot create purchase requests" /></Card></>;
  const opts = await requestOptions(ctx);
  return (
    <>{header}
      <RequestForm action={saveRequestAction.bind(null, ctx.org.slug, null)} currency={ctx.org.baseCurrency} budgetsOn={ctx.features.has("budgets")} approvalsRequired={ctx.approvalsRequired} {...opts}
        initial={{ title: "", description: "", departmentId: "", activityCodeId: "", projectId: "", category: "", priority: "normal", requiredDate: "", justification: "", notes: "", items: [{ description: "", quantity: "1", unit: "each", unitPrice: "" }] }} />
    </>
  );
}
