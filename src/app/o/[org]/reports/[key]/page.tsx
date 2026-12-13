import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { runReport, type Cell, type Column } from "@/modules/reports/service";
import { BarList } from "@/ui/charts";
import { Card, EmptyState, Money, Notice, PageHeader } from "@/ui/core";

const CHART: Record<string, { label: string; value: string; title: string }> = { "spend-by-department": { label: "department", value: "spent", title: "Spent, by department" }, "spend-by-supplier": { label: "supplier", value: "ordered", title: "Ordered, top 10 suppliers" }, "council-supplier-spend": { label: "supplier", value: "selected", title: "Selected quotations, top 10 suppliers" } };

function show(c: Column, v: Cell) {
  if (v === null || v === undefined || v === "") return <span className="text-ink-3">—</span>;
  if (c.kind === "money") return <Money v={String(v)} />;
  if (c.kind === "percent") return <span className={Number(v) > 100 ? "text-danger font-medium" : ""}>{v}%</span>;
  if (c.kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${v}T00:00:00Z`));
  return String(v);
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ org: string; key: string }>; searchParams: Promise<{ year?: string; from?: string; to?: string }> }) {
  const { org, key } = await params;
  const ctx = await orgPage(org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  let data;
  try { data = await runReport(ctx, key, sp); } catch (e) {
    if (e instanceof NotFoundError) notFound();
    return <><PageHeader title="Report" crumbs={[{ label: "Reports", href: `${base}/reports` }, { label: "Report" }]} /><Notice tone="red">{(e as Error).message}</Notice></>;
  }
  const { def, result, params: p, years } = data;
  const qs = new URLSearchParams({ ...(def.params.includes("year") ? { year: p.year } : {}), ...(def.params.includes("range") ? { from: p.from, to: p.to } : {}) }).toString();
  const exportUrl = (f: string) => `/api/orgs/${ctx.org.slug}/reports/${def.key}?format=${f}${qs ? `&${qs}` : ""}`;
  const chart = CHART[def.key];
  const right = (c: Column) => c.kind === "money" || c.kind === "number" || c.kind === "percent";
  const cls = (c: Column) => [right(c) ? "text-right num" : "", right(c) || c.kind === "date" || result.link?.col === c.key ? "whitespace-nowrap" : ""].join(" ").trim() || undefined;
  return (
    <>
      <PageHeader title={def.title} description={def.description} crumbs={[{ label: "Reports", href: `${base}/reports` }, { label: def.title }]}
        actions={ctx.permissions.has("reports.export") ? <div className="flex gap-2"><a className="btn btn-sm" href={exportUrl("xlsx")}>Excel</a><a className="btn btn-sm" href={exportUrl("csv")}>CSV</a><a className="btn btn-sm" href={exportUrl("pdf")} target="_blank" rel="noopener">PDF</a></div> : undefined} />
      {def.params.length > 0 && (
        <form className="card p-4 mb-4 flex flex-wrap items-end gap-3" method="get">
          {def.params.includes("year") && <label className="text-[13px]"><span className="block text-ink-2 mb-1">Financial year</span><select name="year" defaultValue={p.year} className="input">{years.map((y) => <option key={y.id} value={y.id}>{y.label}{y.status === "open" ? " (open)" : ""}</option>)}</select></label>}
          {def.params.includes("range") && <><label className="text-[13px]"><span className="block text-ink-2 mb-1">From</span><input type="date" name="from" defaultValue={p.from} className="input" /></label><label className="text-[13px]"><span className="block text-ink-2 mb-1">To</span><input type="date" name="to" defaultValue={p.to} className="input" /></label></>}
          <button className="btn btn-primary btn-sm">Update</button>
        </form>
      )}
      {result.note && <p className="text-[13px] text-ink-2 mb-4">{result.note}</p>}
      {chart && result.rows.length > 0 && <Card title={chart.title} className="mb-4"><BarList currency={ctx.org.baseCurrency} rows={result.rows.slice(0, 10).map((r) => ({ label: String(r[chart.label]), value: String(r[chart.value] ?? "0") }))} /></Card>}
      <Card pad={false}>
        {result.rows.length === 0 ? <EmptyState title="No data for this selection" /> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr>{result.columns.map((c) => <th key={c.key} className={right(c) ? "text-right" : ""}>{c.label}</th>)}</tr></thead>
            <tbody>{result.rows.map((r, i) => <tr key={i}>{result.columns.map((c) => <td key={c.key} className={cls(c)}>{result.link?.col === c.key ? <Link className="link font-medium" href={`${base}${result.link.path(r)}`}>{String(r[c.key])}</Link> : show(c, r[c.key] ?? null)}</td>)}</tr>)}</tbody>
            {result.totals && <tfoot><tr className="font-semibold">{result.columns.map((c) => <td key={c.key} className={right(c) ? "text-right num" : ""}>{result.totals![c.key] === undefined ? "" : show(c, result.totals![c.key]!)}</td>)}</tr></tfoot>}
          </table></div>
        )}
      </Card>
      <p className="text-[12px] text-ink-3 mt-3">Amounts in {ctx.org.baseCurrency}. Figures are live and change as records are updated.</p>
    </>
  );
}
