import Link from "next/link";
import { Download, FileText, Inbox } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { getLetterhead } from "@/modules/documents/letterhead";
import { LETTER_KIND_LABEL, LETTER_STATUS_LABEL, letterInbox, letterKindsFor, myLetterRequests } from "@/modules/hr/letter-requests";
import { ActionButton } from "@/ui/ConfirmButton";
import { Avatar, Card, EmptyState, PageHeader, SectionHead, StatusBadge, cx, formatDate } from "@/ui/core";
import { cancelLetterAction } from "./actions";
import { IssueLetterForm, RequestLetterForm } from "./LetterForms";

const tone = (s: string) => (s === "issued" ? "approved" : s === "pending" ? "pending" : s === "declined" ? "rejected" : "cancelled");
const short = (k: keyof typeof LETTER_KIND_LABEL) => LETTER_KIND_LABEL[k].split(",")[0]!;

export default async function LettersPage({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { org } = await params; const sp = await searchParams;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`, tz = ctx.org.timeZone;
  const hr = can(ctx, "hr.manage") && !ctx.support;
  const mine = await myLetterRequests(ctx);
  const inbox = hr ? await letterInbox(ctx) : null;
  const lh = hr && ctx.org.type === "council" ? await getLetterhead(ctx) : null;
  const canAsk = !!mine.me || mine.team.length > 0;
  const tab = sp.tab === "requests" && hr ? "requests" : canAsk ? "mine" : hr ? "requests" : "mine";
  const tabs = [{ key: "mine", label: "My letters", show: canAsk }, { key: "requests", label: `Requests${inbox?.pending.length ? ` (${inbox.pending.length})` : ""}`, show: hr }].filter((t) => t.show);

  return (
    <div className="space-y-6">
      <PageHeader title="Letters" crumbs={[{ label: ctx.org.name, href: base }, { label: "Letters" }]} description="Ask HR for a letter and download it here when it is ready. No paper forms." />
      {tabs.length > 1 && <nav className="flex gap-1 border-b border-line -mt-2" aria-label="Letters">
        {tabs.map((t) => <Link key={t.key} href={`${base}/letters?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={cx("px-3.5 py-2.5 text-[14px] border-b-2 -mb-px whitespace-nowrap", tab === t.key ? "border-accent text-ink font-medium" : "border-transparent text-ink-2 hover:text-ink")}>{t.label}</Link>)}
      </nav>}

      {tab === "mine" && <div className="grid gap-6 lg:grid-cols-[minmax(0,400px)_1fr] items-start">
        <Card title="Ask for a letter" className="rise">
          {canAsk ? <RequestLetterForm slug={ctx.org.slug} kinds={letterKindsFor(ctx.org.type)} me={mine.me} team={mine.team} />
            : <p className="text-[13px] text-ink-3">Your account is not linked to an employee record yet. Ask HR to link it.</p>}
        </Card>
        <div className={mine.rows.length ? "max-lg:order-first" : ""}>
          <SectionHead title="My requests" count={mine.rows.length} />
          {mine.rows.length === 0 ? <div className="card"><EmptyState icon={<FileText size={22} />} title="No letters yet">Letters you ask for appear here, ready to download when HR issues them.</EmptyState></div>
            : <ul className="space-y-2.5">{mine.rows.map(({ r, name, requester }, i) => (
              <li key={r.id} className="card p-4 rise" style={{ "--i": Math.min(i, 8) + 1 } as React.CSSProperties}>
                <div className="flex items-start gap-3">
                  <span className={cx("size-10 rounded-xl grid place-items-center shrink-0", r.status === "issued" ? "bg-success-soft text-success" : "bg-surface-2 text-ink-2")}><FileText size={18} /></span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold text-[14px]">{short(r.kind)}</span><StatusBadge status={tone(r.status)} label={LETTER_STATUS_LABEL[r.status]} /></div>
                    <div className="text-[12.5px] text-ink-3 mt-0.5">{mine.me?.id !== r.employeeId ? `For ${name} · ` : requester && r.requestedBy !== ctx.user.id ? `Asked by ${requester} · ` : ""}Asked {formatDate(r.createdAt.toISOString().slice(0, 10), tz)}{r.decidedAt && r.status !== "cancelled" ? ` · ${r.status === "issued" ? "issued" : "declined"} ${formatDate(r.decidedAt.toISOString().slice(0, 10), tz)}` : ""}{r.reference ? ` · Ref ${r.reference}` : ""}</div>
                    {r.status === "declined" && r.declineReason && <p className="mt-1.5 text-[13px] text-danger">{r.declineReason}</p>}
                  </div>
                  {r.status === "issued" && <a className="btn btn-primary btn-sm shrink-0" href={`/api/orgs/${ctx.org.slug}/letters/${r.id}`} target="_blank" rel="noopener"><Download size={14} /> Download</a>}
                  {r.status === "pending" && <ActionButton label="Cancel" confirm="Cancel this letter request?" action={cancelLetterAction.bind(null, ctx.org.slug, r.id)} />}
                </div>
              </li>))}</ul>}
        </div>
      </div>}

      {tab === "requests" && inbox && <div className="space-y-6">
        <div>
          <SectionHead title="Waiting for HR" count={inbox.pending.length} />
          {inbox.pending.length === 0 ? <div className="card"><EmptyState icon={<Inbox size={22} />} title="Nothing waiting">New letter requests from staff and supervisors appear here.</EmptyState></div>
            : <ul className="grid gap-3 lg:grid-cols-2">{inbox.pending.map(({ r, name, employeeNo, jobTitle, photoFileId, requester }, i) => {
              const preview = r.kind === "service_dv" ? `/api/orgs/${ctx.org.slug}/employees/${r.employeeId}/service-letter`
                : `/api/orgs/${ctx.org.slug}/employees/${r.employeeId}/letter?purpose=${r.kind}${r.addressedTo ? `&to=${encodeURIComponent(r.addressedTo)}` : ""}`;
              return (
                <li key={r.id} className="card p-4 rise" style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
                  <div className="flex items-start gap-3 mb-3">
                    <Avatar name={name} size={40} src={photoFileId ? `/api/orgs/${ctx.org.slug}/files/${photoFileId}` : null} />
                    <div className="flex-1 min-w-0">
                      <Link href={`${base}/employees/${r.employeeId}`} className="font-semibold text-[14px] link">{name}</Link>
                      <div className="text-[12px] text-ink-3">{employeeNo}{jobTitle ? ` · ${jobTitle}` : ""}</div>
                      <div className="text-[13px] font-medium mt-1.5">{LETTER_KIND_LABEL[r.kind]}</div>
                      <div className="text-[12px] text-ink-3">Asked {formatDate(r.createdAt.toISOString().slice(0, 10), tz)}{r.requestedBy !== null && requester ? ` by ${requester}` : ""}</div>
                      {r.addressedTo && <div className="text-[12.5px] mt-1 whitespace-pre-line"><span className="text-ink-3">To: </span>{r.addressedTo}</div>}
                      {r.note && <div className="text-[12.5px] mt-1">“{r.note}”</div>}
                      {r.kind === "service_dv" && <Link href={`${base}/employees/${r.employeeId}`} className="text-[12px] link">Check their service record</Link>}
                    </div>
                  </div>
                  <IssueLetterForm slug={ctx.org.slug} id={r.id} kind={r.kind} previewHref={preview} lastRef={lh?.dvLastRef ?? null} />
                </li>); })}</ul>}
        </div>
        {inbox.done.length > 0 && <div>
          <SectionHead title="Recently done" count={inbox.done.length} />
          <div className="card divide-y divide-line">{inbox.done.map(({ r, name }) => (
            <div key={r.id} className="flex items-center gap-3 px-4 py-3 text-[13px]">
              <div className="flex-1 min-w-0"><span className="font-medium">{name}</span> <span className="text-ink-3">· {short(r.kind)}{r.reference ? ` · ${r.reference}` : ""}</span></div>
              <StatusBadge status={tone(r.status)} label={LETTER_STATUS_LABEL[r.status]} />
              {r.status === "issued" && <a className="btn btn-sm" href={`/api/orgs/${ctx.org.slug}/letters/${r.id}`} target="_blank" rel="noopener" aria-label="Download"><Download size={14} /></a>}
            </div>))}</div>
        </div>}
      </div>}
    </div>
  );
}
