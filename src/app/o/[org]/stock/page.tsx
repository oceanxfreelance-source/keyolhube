import Link from "next/link";
import { AlertTriangle, Boxes, PackageMinus, Wallet } from "lucide-react";
import { orgPage } from "@/lib/page";
import { fmt } from "@/lib/money";
import { can } from "@/modules/access/context";
import { listStockItems, qtyText } from "@/modules/stock/service";
import { Badge, Card, EmptyState, Money, PageHeader, StatCard } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { saveStockItemAction } from "./actions";
import { stockItemFields } from "./fields";

export const metadata = { title: "Stock" };

export default async function Stock({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string; filter?: string; category?: string }> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Stock" description="Everyday supplies the organisation keeps in store: cleaning materials, stationery, guest amenities and spare parts. Record what comes in and what is issued, and see what needs reordering." crumbs={[{ label: "Overview", href: base }, { label: "Stock" }]} />;
  if (!ctx.features.has("stock") || !can(ctx, "stock.view")) return <>{header}<Card><EmptyState title="You do not have access to stock" /></Card></>;
  const filter = ["low", "inactive"].includes(sp.filter ?? "") ? sp.filter! : "";
  const { rows, categories, totals } = await listStockItems(ctx, { q: sp.q?.slice(0, 100), filter, category: sp.category?.slice(0, 80) || undefined });
  const manage = can(ctx, "stock.manage") && !ctx.support;
  const c = ctx.org.baseCurrency;
  const link = (f: string) => { const u = new URLSearchParams(); if (f) u.set("filter", f); if (sp.q) u.set("q", sp.q); if (sp.category) u.set("category", sp.category); const s = u.toString(); return s ? `?${s}` : "?"; };
  return (
    <>
      {header}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Items in store" value={totals.items} hint="Active stock items" icon={Boxes} tone="blue" />
        <StatCard label="Stock value" value={<span className="text-[22px]">{fmt(totals.value, c)}</span>} hint="At average cost" icon={Wallet} tone="teal" />
        <StatCard label="Low stock" value={totals.low} hint="At or below reorder level" icon={AlertTriangle} tone={totals.low ? "red" : "green"} href={totals.low ? `${base}/stock?filter=low` : undefined} />
        <StatCard label="Issued, last 30 days" value={<span className="text-[22px]">{fmt(totals.issuedLast30, c)}</span>} hint="Value used by departments" icon={PackageMinus} tone="violet" />
      </div>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className={manage ? "lg:col-span-2" : "lg:col-span-3"}>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {[["", "Active"], ["low", "Low stock"], ["inactive", "Inactive"]].map(([f, l]) => <Link key={f} href={link(f!)} className={`btn btn-sm ${filter === f ? "btn-primary" : ""}`}>{l}</Link>)}
            <form method="get" className="flex gap-2 ml-auto">
              {filter && <input type="hidden" name="filter" value={filter} />}
              <select name="category" defaultValue={sp.category ?? ""} className="input w-40" aria-label="Category"><option value="">All categories</option>{categories.map((x) => <option key={x}>{x}</option>)}</select>
              <input name="q" defaultValue={sp.q} placeholder="Search code or name" className="input w-48" aria-label="Search" />
              <button className="btn">Search</button>
            </form>
          </div>
          <Card pad={false}>
            {rows.length === 0 ? <EmptyState icon={<Boxes size={20} />} title={filter === "low" ? "Nothing is running low" : "No stock items"}>{filter ? null : "Add the supplies you keep in store, then record deliveries as they arrive."}</EmptyState> : (
              <div className="overflow-x-auto"><table className="table">
                <thead><tr><th>Code</th><th>Item</th><th>Category</th><th className="text-right">On hand</th><th className="text-right">Reorder at</th><th className="text-right">Avg cost</th><th className="text-right">Value</th></tr></thead>
                <tbody>{rows.map((i) => (
                  <tr key={i.id}>
                    <td className="font-medium whitespace-nowrap"><Link className="link" href={`${base}/stock/${i.id}`}>{i.code}</Link></td>
                    <td>{i.name}{i.location && <span className="block text-[12px] text-ink-3">{i.location}</span>}</td>
                    <td className="text-[12.5px]">{i.category ?? "—"}</td>
                    <td className="text-right whitespace-nowrap"><span className={`num font-medium ${i.low ? "text-danger" : ""}`}>{qtyText(i.onHand)}</span> <span className="text-[12px] text-ink-3">{i.unit}</span>{i.low && <div><Badge tone="red">Reorder</Badge></div>}</td>
                    <td className="text-right num text-[12.5px]">{Number(i.reorderLevel) > 0 ? qtyText(i.reorderLevel) : "—"}</td>
                    <td className="text-right"><Money v={i.avgCost} /></td>
                    <td className="text-right"><Money v={i.value} /></td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </Card>
        </div>
        {manage && <Card title="Add stock item" description="Then record the first delivery on the item's page."><GenericForm idPrefix="stk" cols={1} action={saveStockItemAction.bind(null, ctx.org.slug, null)} submit="Add item" fields={stockItemFields()} /></Card>}
      </div>
    </>
  );
}
