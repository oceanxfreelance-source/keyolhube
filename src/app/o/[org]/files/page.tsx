import Link from "next/link";
import { notFound } from "next/navigation";
import { FolderOpen, Search } from "lucide-react";
import { orgPage } from "@/lib/page";
import { canSeeFiles, personalFiles } from "@/modules/hr/personal-files";
import { Avatar, Card, EmptyState, PageHeader, StatCard, cx, formatDate } from "@/ui/core";

export const metadata = { title: "Personal files" };

export default async function FilesPage({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string; show?: string }> }) {
  const { org } = await params; const sp = await searchParams;
  const ctx = await orgPage(org);
  if (!ctx.features.has("hr") || !canSeeFiles(ctx)) notFound();
  const base = `/o/${ctx.org.slug}`, tz = ctx.org.timeZone;
  const all = await personalFiles(ctx);
  const show = sp.show === "missing" || sp.show === "left" || sp.show === "complete" ? sp.show : "current";
  const q = (sp.q ?? "").trim().toLowerCase();
  const current = all.filter((e) => e.status !== "terminated");
  const rows = (show === "left" ? all.filter((e) => e.status === "terminated") : current)
    .filter((e) => show !== "missing" || e.missing.length > 0).filter((e) => show !== "complete" || e.missing.length === 0)
    .filter((e) => !q || e.name.toLowerCase().includes(q) || e.employeeNo.toLowerCase().includes(q) || (e.jobTitle ?? "").toLowerCase().includes(q));
  const complete = current.filter((e) => e.missing.length === 0).length;
  const docs = current.reduce((t, e) => t + e.documents, 0);
  const link = (s: string) => `${base}/files?show=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  return (
    <div className="space-y-6">
      <PageHeader title="Personal files" description="Every employee's file in one place: documents by section, and what is still missing. No filing cabinet." crumbs={[{ label: ctx.org.name, href: base }, { label: "Personal files" }]} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Files" value={current.length} hint="Current employees" icon={FolderOpen} tone="blue" href={link("current")} />
        <StatCard label="Complete" value={complete} hint="All key documents on file" icon={FolderOpen} tone="green" href={link("complete")} />
        <StatCard label="Missing key documents" value={current.length - complete} hint="ID or passport, CV, contract" icon={FolderOpen} tone={current.length - complete ? "amber" : "green"} href={link("missing")} />
        <StatCard label="Documents stored" value={docs} hint="Scans instead of paper" icon={FolderOpen} tone="violet" />
      </div>
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line">
          <nav className="flex gap-1" aria-label="Show">{([["current", "Current staff"], ["missing", "Missing documents"], ["complete", "Complete"], ["left", "Former staff"]] as const).map(([k, l]) => (
            <Link key={k} href={link(k)} aria-current={show === k ? "page" : undefined} className={cx("px-3 h-8 inline-flex items-center rounded-lg text-[13px]", show === k ? "bg-accent-soft text-accent font-medium" : "text-ink-2 hover:bg-surface-2")}>{l}</Link>))}</nav>
          <form className="ml-auto relative" action={`${base}/files`}><input type="hidden" name="show" value={show} />
            <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" /><input name="q" defaultValue={sp.q ?? ""} placeholder="Search name, number, job" className="input pl-8 h-9 w-64" aria-label="Search files" /></form>
        </div>
        {rows.length === 0 ? <EmptyState icon={<FolderOpen size={22} />} title="No files here">{q ? "Nothing matches your search." : "Nobody in this list."}</EmptyState> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Employee</th><th className="max-md:hidden">Department</th><th>Key documents</th><th className="max-lg:hidden">Missing</th><th className="text-right">Documents</th><th className="max-xl:hidden">Last added</th></tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.id}>
                <td><Link href={`${base}/files/${e.id}`} className="flex items-center gap-2.5 group"><Avatar name={e.name} size={32} src={e.photoFileId ? `/api/orgs/${ctx.org.slug}/files/${e.photoFileId}` : null} />
                  <span className="min-w-0"><span className="block font-medium group-hover:text-accent">{e.name}</span><span className="block text-[11.5px] text-ink-3">{e.employeeNo}{e.jobTitle ? ` · ${e.jobTitle}` : ""}</span></span></Link></td>
                <td className="max-md:hidden text-[13px]">{e.department ?? "—"}</td>
                <td><div className="flex items-center gap-2 min-w-[110px]"><span className="flex-1 h-1.5 rounded-full bg-surface-2 overflow-hidden"><span className={cx("block h-full rounded-full grow-x", e.coreDone === e.coreTotal ? "bg-success" : "bg-warning")} style={{ width: `${(e.coreDone / Math.max(1, e.coreTotal)) * 100}%` }} /></span><span className="text-[12px] num">{e.coreDone}/{e.coreTotal}</span></div></td>
                <td className="max-lg:hidden text-[12.5px]">{e.missing.length ? <span className="text-warning">{e.missing.join(", ")}</span> : <span className="text-success">Nothing</span>}</td>
                <td className="text-right num">{e.documents}</td>
                <td className="max-xl:hidden text-[12.5px] text-ink-3">{e.last ? formatDate(e.last.toISOString().slice(0, 10), tz) : "—"}</td>
              </tr>))}</tbody></table></div>)}
      </Card>
    </div>
  );
}
