import Link from "next/link";
import { Award, Gauge, ThumbsDown, Trophy } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { supplierPerformance } from "@/modules/suppliers/performance";
import { METRICS, MIN_EVENTS } from "@/modules/suppliers/score";
import { Card, EmptyState, Money, PageHeader, StatCard, StatusBadge } from "@/ui/core";
import { GradeBadge, Pct, Stars } from "../ScoreParts";

export const metadata = { title: "Supplier Performance" };

export default async function SupplierPerformance({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Supplier Performance" description="Scorecards calculated from what you record: delivery dates, rejected goods, invoice matching, quotations and staff ratings." crumbs={[{ label: "Suppliers", href: `${base}/suppliers` }, { label: "Performance" }]} />;
  if (!can(ctx, "suppliers.view") || !ctx.features.has("suppliers")) return <>{header}<Card><EmptyState title="You do not have access to suppliers" /></Card></>;
  const { period, rows, grades, avg, totalSuppliers } = await supplierPerformance(ctx, sp);
  const council = ctx.org.type === "council";
  const scored = rows.filter((r) => r.score != null);
  const best = scored[0];
  const attention = scored.filter((r) => r.grade === "C" || r.grade === "D").length;
  const cols = council ? METRICS.filter((m) => m.key === "price" || m.key === "response" || m.key === "ratings") : METRICS;
  const exportHref = can(ctx, "reports.view") && ctx.features.has("reports") ? `${base}/reports/supplier-performance?from=${period.from}&to=${period.to}` : null;
  return (
    <>
      {header}
      <form method="get" className="flex flex-wrap items-end gap-2 mb-5">
        <label className="text-[12.5px] text-ink-2">From<input type="date" name="from" defaultValue={period.from} className="input mt-1 w-44" /></label>
        <label className="text-[12.5px] text-ink-2">To<input type="date" name="to" defaultValue={period.to} className="input mt-1 w-44" /></label>
        <button className="btn">Show</button>
        {exportHref && <Link className="btn btn-ghost ml-auto" href={exportHref}>Export report</Link>}
      </form>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatCard label="Average score" value={avg == null ? "—" : `${avg}/100`} hint={`${scored.length} of ${totalSuppliers} suppliers scored`} icon={Gauge} />
        <StatCard label="Top supplier" value={best ? best.name : "—"} hint={best ? `Grade ${best.grade} · ${best.score}/100` : "No scores yet"} icon={Trophy} tone="green" />
        <StatCard label="Grades" value={<span className="text-[0.8em]">A {grades.A} · B {grades.B} · C {grades.C} · D {grades.D}</span>} hint="A 85+, B 70+, C 55+, D below" icon={Award} tone="violet" />
        <StatCard label="Need attention" value={attention} hint="Suppliers graded C or D" icon={ThumbsDown} tone={attention ? "red" : "teal"} />
      </div>
      <Card pad={false} title="Ranking" description={`${period.from} to ${period.to}. A supplier is scored once it has at least ${MIN_EVENTS} recorded events. Hover a figure to see how many it is based on.`}>
        {rows.length === 0 ? <EmptyState icon={<Award size={20} />} title="No supplier activity in this period">{council ? "Scores appear once you invite suppliers to quote and record their quotations." : "Scores appear once you issue purchase orders, receive goods, enter invoices or compare quotations."}</EmptyState> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th className="w-10">#</th><th>Supplier</th><th>Score</th>{cols.map((m) => <th key={m.key} className="text-right" title={m.help}>{m.label}</th>)}{!council && <th className="text-right">Orders</th>}{!council && <th className="text-right">Spend</th>}{council && <th className="text-right">Selected</th>}</tr></thead>
            <tbody>{rows.map((r, i) => {
              const ms = Object.fromEntries(r.measures.map((m) => [m.key, m]));
              return (
                <tr key={r.supplierId}>
                  <td className="text-ink-3 num">{r.score != null ? i + 1 : ""}</td>
                  <td><Link className="link font-medium" href={`${base}/suppliers/${r.supplierId}?from=${period.from}&to=${period.to}#scorecard`}>{r.name}</Link><div className="text-[11.5px] text-ink-3">{r.code}{r.category ? ` · ${r.category}` : ""}{r.status !== "active" && <span className="ml-1.5"><StatusBadge status={r.status === "blocked" ? "suspended" : r.status} label={r.status} /></span>}</div></td>
                  <td><GradeBadge grade={r.grade} score={r.score} /></td>
                  {cols.map((m) => <td key={m.key} className="text-right">{m.key === "ratings" ? <Stars value={r.raw.ratingAvg} /> : <Pct rate={ms[m.key]!.rate} sample={ms[m.key]!.sample} />}</td>)}
                  {!council && <td className="text-right num">{r.orders}</td>}
                  {!council && <td className="text-right"><Money v={r.spend} /></td>}
                  {council && <td className="text-right num">{r.wins}</td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Card>
      <p className="mt-4 text-[12.5px] text-ink-3 max-w-3xl">How the score works: {METRICS.filter((m) => !council || cols.includes(m)).map((m) => `${m.label.toLowerCase()} (${m.weight})`).join(", ")}. Only measures with data count, and their weights are scaled to 100. Nothing here is typed in by hand except staff ratings, which cannot be edited once given.</p>
    </>
  );
}
