import Link from "next/link";
import { notFound } from "next/navigation";
import { Paperclip } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { documentsOverview } from "@/modules/attachments/service";
import { Attachments } from "@/ui/Attachments";
import { Card, EmptyState, formatDate, PageHeader } from "@/ui/core";

export const metadata = { title: "Documents" };
const LINK: Record<string, string> = { supplier: "suppliers", purchase_request: "requests", rfq: "procurement/rfq", purchase_order: "purchase-orders", invoice: "invoices", asset: "assets" };

export default async function Documents({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!ctx.features.has("documents")) notFound();
  const q = (await searchParams).q ?? "";
  const base = `/o/${ctx.org.slug}`;
  const d = await documentsOverview(ctx, q);
  return (
    <>
      <PageHeader title="Documents" description="Your organisation's document library (policies, contracts, templates) and every file attached to records you can see." crumbs={[{ label: "Overview", href: base }, { label: "Documents" }]} />
      <form method="get" className="mb-4 flex gap-2 max-w-md"><input name="q" defaultValue={q} placeholder="Search file names" aria-label="Search documents" className="input" /><button className="btn btn-sm">Search</button></form>
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2">
          <Card title="Files on records" description="Quotations, invoices, delivery notes and other attachments. Opening a file follows the same permissions as the record." pad={false}>
            {d.records.length === 0 ? <EmptyState icon={<Paperclip size={20} />} title={q ? "No matching files" : "No files attached to records yet"} /> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>File</th><th>On</th><th>Type</th><th>Uploaded</th><th>By</th></tr></thead>
                <tbody>{d.records.map((r) => { const path = LINK[r.a.subjectType]; return <tr key={r.a.id}>
                  <td><a className="link break-all" href={`/api/orgs/${ctx.org.slug}/files/${r.a.fileId}`} target="_blank" rel="noopener">{r.a.label || r.name}</a></td>
                  <td>{path ? <Link className="link" href={`${base}/${path}/${r.a.subjectId}`}>{r.subjectLabel}</Link> : r.subjectLabel}</td>
                  <td className="text-[12.5px]">{r.a.kind.replace(/_/g, " ")}</td><td className="text-[12.5px]">{formatDate(r.a.createdAt, ctx.org.timeZone)}</td><td>{r.by}</td></tr>; })}</tbody></table></div>
            )}
          </Card>
        </div>
        <Attachments slug={ctx.org.slug} type="document" subjectId={ctx.org.id} rows={d.library} title="Library" canUpload={can(ctx, "documents.manage") && !ctx.support}
          kinds={[{ value: "policy", label: "Policy" }, { value: "contract", label: "Contract" }, { value: "template", label: "Template" }, { value: "certificate", label: "Certificate / licence" }, { value: "other", label: "Other" }]} />
      </div>
    </>
  );
}
