import Link from "next/link";
import { notFound } from "next/navigation";
import { Tags } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listProducts, salesVisible, taxSettings } from "@/modules/sales/service";
import { Badge, Card, EmptyState, Money, PageHeader } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { saveProductAction } from "../sales/actions";
import { productFields } from "./fields";

export const metadata = { title: "Products & Services" };

export default async function Products({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!salesVisible(ctx)) notFound();
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const rows = await listProducts(ctx, { q: sp.q?.slice(0, 100) });
  const manage = can(ctx, "sales.manage") && !ctx.support;
  const rates = manage ? (await taxSettings(ctx)).rates.filter((r) => r.active) : [];
  return (
    <>
      <PageHeader title="Products & Services" description="What you sell, with a standard price and tax rate. Picking one on an invoice fills in the line." crumbs={[{ label: "Overview", href: base }, { label: "Products & Services" }]} />
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className={manage ? "lg:col-span-2" : "lg:col-span-3"}>
          <form method="get" className="flex gap-2 mb-3"><input name="q" defaultValue={sp.q} placeholder="Search name or code" className="input" aria-label="Search" /><button className="btn">Search</button></form>
          <Card pad={false}>
            {rows.length === 0 ? <EmptyState icon={<Tags size={20} />} title="Nothing here yet">{manage ? "Add what you sell on the right." : null}</EmptyState> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Code</th><th>Name</th><th>Type</th><th>Unit</th><th>Tax</th><th className="text-right">Price</th></tr></thead>
                <tbody>{rows.map(({ p, tax }) => (
                  <tr key={p.id}><td className="font-medium">{manage ? <Link className="link" href={`${base}/products/${p.id}`}>{p.code}</Link> : p.code}</td><td>{p.name}{!p.active && <> <Badge>Inactive</Badge></>}</td>
                    <td>{p.kind === "product" ? "Product" : "Service"}</td><td>{p.unit}</td><td>{tax ?? "Default"}</td><td className="text-right"><Money v={p.unitPrice} /></td></tr>))}</tbody></table></div>
            )}
          </Card>
        </div>
        {manage && <Card title="Add product or service"><GenericForm idPrefix="prd" cols={1} action={saveProductAction.bind(null, ctx.org.slug, null)} submit="Add" fields={productFields(rates)} /></Card>}
      </div>
    </>
  );
}
