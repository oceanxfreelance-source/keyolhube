import Link from "next/link";
import { DoorOpen } from "lucide-react";
import { orgPage } from "@/lib/page";
import { todayIn } from "@/modules/hr/service";
import { EXIT_KIND_LABEL, EXIT_STATUS_LABEL, exitTone as tone, leavingOverview } from "@/modules/hr/exits";
import { Avatar, Card, EmptyState, PageHeader, SectionHead, StatusBadge, formatDate } from "@/ui/core";
import { ResignForm } from "./LeavingForms";

export const metadata = { title: "Leaving" };

export default async function LeavingPage({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`, tz = ctx.org.timeZone, today = todayIn(tz);
  const header = <PageHeader title="Leaving" description="Resignation, clearance and the experience certificate, all in the app." crumbs={[{ label: ctx.org.name, href: base }, { label: "Leaving" }]} />;
  if (!ctx.features.has("hr")) return <>{header}<Card><EmptyState title="Not part of your plan" /></Card></>;
  const d = await leavingOverview(ctx);
  const current = d.mine.find((r) => r.x.status === "requested" || r.x.status === "in_progress") ?? d.mine.find((r) => r.x.status === "completed");
  const suggested = (() => { const t = new Date(`${today}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 30); return t.toISOString().slice(0, 10); })();
  const row = (r: (typeof d.open)[number] | (typeof d.past)[number], progress?: { done: number; total: number }) => (
    <Link key={r.x.id} href={`${base}/leaving/${r.x.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2/60">
      <Avatar name={r.name} size={38} src={r.photoFileId ? `/api/orgs/${ctx.org.slug}/files/${r.photoFileId}` : null} />
      <span className="flex-1 min-w-0"><span className="block font-medium text-[14px] truncate">{r.name}</span>
        <span className="block text-[12px] text-ink-3 truncate">{EXIT_KIND_LABEL[r.x.kind]} · last day {formatDate(r.x.lastWorkingDay ?? r.x.proposedLastDay, "UTC")}{r.jobTitle ? ` · ${r.jobTitle}` : ""}</span></span>
      {progress && progress.total > 0 && <span className="w-28 max-sm:hidden"><span className="block text-[11px] text-ink-3 text-right num">{progress.done}/{progress.total} cleared</span>
        <span className="block h-1.5 rounded-full bg-surface-2 overflow-hidden mt-1"><span className="block h-full bg-success grow-x" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></span></span>}
      <StatusBadge status={tone(r.x.status)} label={EXIT_STATUS_LABEL[r.x.status]} />
    </Link>);
  return (
    <div className="space-y-6">
      {header}
      {d.me && (current ? <Link href={`${base}/leaving/${current.x.id}`} className="card p-4 flex items-center gap-3 hover:border-accent rise">
          <span className="size-10 rounded-xl bg-warning-soft text-warning grid place-items-center"><DoorOpen size={19} /></span>
          <span className="flex-1"><span className="block font-semibold text-[14px]">My {EXIT_KIND_LABEL[current.x.kind].toLowerCase()}</span><span className="block text-[12.5px] text-ink-3">{EXIT_STATUS_LABEL[current.x.status]} · last day {formatDate(current.x.lastWorkingDay ?? current.x.proposedLastDay, "UTC")}</span></span>
          <span className="link text-[13px]">Open</span></Link>
        : d.me.status !== "terminated" && !d.hr && <Card title="Resign" description="Send your resignation to HR here instead of on paper. HR confirms your last day, then your clearance happens in the app." className="max-w-xl rise">
          <ResignForm slug={ctx.org.slug} minDate={today} suggested={suggested} /></Card>)}
      {(d.hr || d.open.length > 0 || d.past.length > 0) && <div>
        <SectionHead title={d.hr ? "Leaving now" : "My team"} count={d.open.length} />
        {d.open.length === 0 ? <div className="card"><EmptyState icon={<DoorOpen size={22} />} title="Nobody is leaving">{d.hr ? "Resignations from the app appear here. To start a termination or contract end, open the employee and use Leaving." : "When someone in your team resigns it appears here."}</EmptyState></div>
          : <div className="card divide-y divide-line overflow-hidden">{d.open.map((r) => row(r, r.progress))}</div>}
      </div>}
      {d.past.length > 0 && <div><SectionHead title="Left" count={d.past.length} /><div className="card divide-y divide-line overflow-hidden">{d.past.map((r) => row(r))}</div></div>}
      {d.me && !current && d.hr && d.me.status !== "terminated" && <details className="card p-4 max-w-xl"><summary className="cursor-pointer text-[13.5px] font-medium">Resign yourself</summary><div className="mt-3"><ResignForm slug={ctx.org.slug} minDate={today} suggested={suggested} /></div></details>}
    </div>
  );
}
