import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { getProduct, salesVisible, taxSettings } from "@/modules/sales/service";
import { Card, PageHeader } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { saveProductAction } from "../../sales/actions";
import { productFields } from "../fields";

export default async function Product({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (!salesVisible(ctx) || !can(ctx, "sales.manage") || ctx.support) notFound();
  const p = await getProduct(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const rates = (await taxSettings(ctx)).rates.filter((r) => r.active || r.id === p.taxRateId);
  const base = `/o/${ctx.org.slug}`;
  return (
    <>
      <PageHeader title={p.name} description="Changes apply to new documents only; issued invoices keep their prices." crumbs={[{ label: "Products & Services", href: `${base}/products` }, { label: p.code }]} />
      <Card className="max-w-2xl"><GenericForm idPrefix="prd" action={saveProductAction.bind(null, ctx.org.slug, p.id)} submit="Save" fields={productFields(rates, p)} /></Card>
    </>
  );
}
