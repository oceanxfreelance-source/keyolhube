import Link from "next/link";
import { notFound } from "next/navigation";
import { BarChart3, ChevronRight } from "lucide-react";
import { orgPage } from "@/lib/page";
import { availableReports } from "@/modules/reports/service";
import { Card, EmptyState, PageHeader } from "@/ui/core";

export const metadata = { title: "Reports" };

export default async function Reports({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!ctx.features.has("reports")) notFound();
  const base = `/o/${ctx.org.slug}`;
  const list = availableReports(ctx);
  return (
    <>
      <PageHeader title="Reports & analytics" description="Live figures from your budgets, requests, orders and payments. Export to Excel, CSV or PDF." crumbs={[{ label: "Overview", href: base }, { label: "Reports" }]} />
      {list.length === 0 ? <Card><EmptyState icon={<BarChart3 size={20} />} title="No reports available to your role" /></Card> : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {list.map((r) => (
            <Link key={r.key} href={`${base}/reports/${r.key}`} className="card p-5 hover:border-line-strong transition-colors group">
              <div className="flex items-start justify-between gap-2"><h2 className="font-semibold">{r.title}</h2><ChevronRight size={16} className="text-ink-3 group-hover:text-accent" /></div>
              <p className="text-[13px] text-ink-2 mt-1">{r.description}</p>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
