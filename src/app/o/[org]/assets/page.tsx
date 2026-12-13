import Link from "next/link";
import { AlertTriangle, Armchair, ShieldCheck, TrendingDown, Wrench } from "lucide-react";
import { orgPage } from "@/lib/page";
import { fmt } from "@/lib/money";
import { can } from "@/modules/access/context";
import { ASSET_STATUS_LABEL, assetFormOptions, listAssets } from "@/modules/assets/service";
import { Card, EmptyState, formatDate, Money, PageHeader, StatCard, StatusBadge } from "@/ui/core";

export const metadata = { title: "Asset inventory" };
const FILTERS = ["active", "in_use", "in_storage", "under_repair", "lost", "disposed", ""] as const;
const TONE: Record<string, string> = { in_use: "approved", in_storage: "submitted", under_repair: "pending", lost: "rejected", disposed: "cancelled" };

export default async function Assets({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string; status?: string; category?: string; dept?: string }> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const header = (actions?: React.ReactNode) => <PageHeader title="Asset inventory" description="Your fixed asset register: what the organisation owns, where it is, who is responsible for it and what it is worth today." crumbs={[{ label: "Overview", href: base }, { label: "Asset inventory" }]} actions={actions} />;
  if (!ctx.features.has("fixed_assets") || !can(ctx, "assets.view")) return <>{header()}<Card><EmptyState title="You do not have access to the asset register" /></Card></>;
  const status = sp.status === undefined ? "active" : (FILTERS as readonly string[]).includes(sp.status) ? sp.status : "active";
  const [{ rows, categories, totals }, opts] = await Promise.all([
    listAssets(ctx, { q: sp.q?.slice(0, 100), status: status || undefined, category: sp.category?.slice(0, 80) || undefined, departmentId: sp.dept || undefined }),
    assetFormOptions(ctx),
  ]);
  const manage = can(ctx, "assets.manage") && !ctx.support;
  const c = ctx.org.baseCurrency;
  const qs = (s: string) => { const u = new URLSearchParams(); u.set("status", s); if (sp.q) u.set("q", sp.q); if (sp.category) u.set("category", sp.category); if (sp.dept) u.set("dept", sp.dept); return `?${u}`; };
  return (
    <>
      {header(manage ? <Link href={`${base}/assets/new`} className="btn btn-primary">Register asset</Link> : undefined)}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Assets held" value={totals.count} hint={`Cost ${fmt(totals.cost, c)}`} icon={Armchair} tone="blue" />
        <StatCard label="Net book value" value={<span className="text-[22px]">{fmt(totals.netBookValue, c)}</span>} hint={`Depreciated ${fmt(totals.accumulated, c)} so far`} icon={TrendingDown} tone="teal" />
        <StatCard label="Under repair / missing" value={`${totals.repairs} / ${totals.missing}`} hint="Assets not available for use" icon={Wrench} tone={totals.missing ? "red" : "amber"} />
        <StatCard label="Warranties ending" value={totals.warrantySoon} hint="Within the next 60 days" icon={totals.warrantySoon ? AlertTriangle : ShieldCheck} tone="violet" />
      </div>
      <div className="flex flex-wrap gap-2 mb-3">
        {FILTERS.map((s) => <Link key={s || "all"} href={qs(s)} className={`btn btn-sm ${status === s ? "btn-primary" : ""}`}>{s === "active" ? "Held" : s ? ASSET_STATUS_LABEL[s as keyof typeof ASSET_STATUS_LABEL] : "All"}</Link>)}
      </div>
      <form method="get" className="flex flex-wrap gap-2 mb-3 justify-end">
        <input type="hidden" name="status" value={status} />
        <select name="category" defaultValue={sp.category ?? ""} className="input w-52" aria-label="Category"><option value="">All categories</option>{categories.map((x) => <option key={x}>{x}</option>)}</select>
        <select name="dept" defaultValue={sp.dept ?? ""} className="input w-48" aria-label="Department"><option value="">All departments</option>{opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <input name="q" defaultValue={sp.q} placeholder="Search tag, name, serial, person" className="input w-64" aria-label="Search" />
        <button className="btn">Search</button>
      </form>
      <Card pad={false}>
        {rows.length === 0 ? <EmptyState icon={<Armchair size={20} />} title="No assets here yet" action={manage ? <Link href={`${base}/assets/new`} className="btn btn-primary">Register the first asset</Link> : undefined}>Register equipment, furniture, vehicles and other things the organisation owns and uses for more than a year.</EmptyState> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Tag</th><th>Asset</th><th>Category</th><th>Department · location</th><th>Acquired</th><th className="text-right">Cost</th><th className="text-right">Book value</th><th>Status</th></tr></thead>
            <tbody>{rows.map((a) => (
              <tr key={a.id}>
                <td className="font-medium whitespace-nowrap"><Link className="link" href={`${base}/assets/${a.id}`}>{a.tag}</Link></td>
                <td>{a.name}{a.custodian && <span className="block text-[12px] text-ink-3">{a.custodian}</span>}</td>
                <td className="text-[12.5px]">{a.category}</td>
                <td className="text-[12.5px]">{a.department ?? "—"}{a.location && <span className="block text-ink-3">{a.location}</span>}</td>
                <td className="text-[12.5px] whitespace-nowrap">{formatDate(a.acquiredOn, ctx.org.timeZone)}</td>
                <td className="text-right"><Money v={a.cost} /></td>
                <td className="text-right"><Money v={a.status === "disposed" ? "0" : a.dep.netBookValue} />{a.dep.fullyDepreciated && a.status !== "disposed" && <span className="block text-[11px] text-ink-3">Fully depreciated</span>}</td>
                <td><StatusBadge status={TONE[a.status] ?? "draft"} label={ASSET_STATUS_LABEL[a.status]} /></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
      <p className="text-[12px] text-ink-3 mt-3">Book value uses straight-line depreciation, counted in whole months since the acquisition date. Amounts in {c}.</p>
    </>
  );
}
