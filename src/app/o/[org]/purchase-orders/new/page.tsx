import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { getRequest } from "@/modules/requests/service";
import { listSuppliers } from "@/modules/suppliers/service";
import { Card, EmptyState, PageHeader } from "@/ui/core";
import { savePoAction } from "../actions";
import { PoForm } from "../PoForm";

export default async function NewPo({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ request?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (ctx.org.type === "council" || !ctx.features.has("purchase_orders")) notFound();
  const rid = (await searchParams).request ?? "";
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="New purchase order" crumbs={[{ label: "Purchase orders", href: `${base}/purchase-orders` }, { label: "New" }]} />;
  if (!can(ctx, "po.manage") || ctx.support || !/^[0-9a-f-]{36}$/.test(rid)) return <>{header}<Card><EmptyState title="Open an approved purchase request and choose “Create purchase order”." /></Card></>;
  const { r, items } = await getRequest(ctx, rid);
  const suppliers = await listSuppliers(ctx, { status: "active" });
  return (
    <>{header}
      <Card title={`For ${r.number} · ${r.title}`}>
        <PoForm action={savePoAction.bind(null, ctx.org.slug, r.id, null)} submit="Create draft purchase order" suppliers={suppliers.map((s) => ({ value: s.id, label: s.name }))}
          initial={{ supplierId: "", deliveryDate: r.requiredDate ?? "", deliveryAddress: "", paymentTerms: "", terms: "", notes: "", taxAmount: "", lines: items.map((i) => ({ requestItemId: i.id, description: i.description, quantity: String(Number(i.quantity)), unit: i.unit, unitPrice: i.unitPrice })) }} />
      </Card>
    </>
  );
}
