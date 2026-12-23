import Link from "next/link";
import { Building2 } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listSuppliers } from "@/modules/suppliers/service";
import { supplierPerformance } from "@/modules/suppliers/performance";
import { GradeBadge } from "./ScoreParts";
import { Card, EmptyState, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { saveSupplierAction } from "./actions";
import { supplierFields } from "./fields";

export const metadata = { title: "Suppliers" };

export default async function Suppliers({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string; status?: string }> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Suppliers" description="Your supplier register. Bank details are encrypted and only visible to people allowed to see them." crumbs={[{ label: "Overview", href: base }, { label: "Suppliers" }]} />;
  if (!can(ctx, "suppliers.view") || !ctx.features.has("suppliers")) return <>{header}<Card><EmptyState title="You do not have access to suppliers" /></Card></>;
  const rows = await listSuppliers(ctx, { q: sp.q?.slice(0, 100), status: ["active", "inactive", "blocked"].includes(sp.status ?? "") ? sp.status : undefined });
  const perf = await supplierPerformance(ctx, {});
  const score = new Map(perf.rows.map((r) => [r.supplierId, r]));
  const manage = can(ctx, "suppliers.manage") && !ctx.support;
  return (
    <>
      {header}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className={manage ? "lg:col-span-2" : "lg:col-span-3"}>
          <form method="get" className="flex gap-2 mb-3">
            <input name="q" defaultValue={sp.q} placeholder="Search name, code or category" className="input" aria-label="Search" />
            <select name="status" defaultValue={sp.status ?? ""} className="input w-36" aria-label="Status"><option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="blocked">Blocked</option></select>
            <button className="btn">Filter</button>
          </form>
          <Card pad={false}>
            {rows.length === 0 ? <EmptyState icon={<Building2 size={20} />} title="No suppliers" /> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Code</th><th>Name</th><th>Category</th><th>Contact</th><th>Bank</th><th><Link className="link" href={`${base}/suppliers/performance`}>Score (12 months)</Link></th><th>Status</th></tr></thead>
                <tbody>{rows.map((s) => (
                  <tr key={s.id}><td className="font-medium"><Link className="link" href={`${base}/suppliers/${s.id}`}>{s.code}</Link></td><td>{s.name}</td><td>{s.category ?? "—"}</td>
                    <td className="text-[12.5px]">{s.contactPerson ?? ""}{s.email ? <><br />{s.email}</> : null}</td><td className="text-[12.5px] num">{s.bankAccountHint ?? "—"}</td><td>{score.get(s.id) ? <GradeBadge grade={score.get(s.id)!.grade} score={score.get(s.id)!.score} /> : <span className="text-[12px] text-ink-3">No activity</span>}</td><td><StatusBadge status={s.status === "blocked" ? "suspended" : s.status} label={s.status} /></td></tr>))}</tbody></table></div>
            )}
          </Card>
        </div>
        {manage && <Card title="Add supplier"><GenericForm idPrefix="sup" cols={1} action={saveSupplierAction.bind(null, ctx.org.slug, null)} submit="Add supplier" fields={supplierFields()} /></Card>}
      </div>
    </>
  );
}
