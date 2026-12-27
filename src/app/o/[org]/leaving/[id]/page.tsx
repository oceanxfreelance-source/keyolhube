import { notFound } from "next/navigation";
import Link from "next/link";
import { Award, Check, CheckCircle2, Circle, Download } from "lucide-react";
import { orgPage } from "@/lib/page";
import { fmt } from "@/lib/money";
import { todayIn } from "@/modules/hr/service";
import { exitDetail, EXIT_KIND_LABEL, EXIT_STATUS_LABEL, exitTone as tone } from "@/modules/hr/exits";
import { ActionButton } from "@/ui/ConfirmButton";
import { Avatar, Card, PageHeader, StatusBadge, cx, formatDate, formatDateTime } from "@/ui/core";
import { completeAction, removeTaskAction, taskAction, withdrawAction } from "../actions";
import { AddTaskForm, DecideForm, InterviewForm } from "../LeavingForms";

const AREA = { handover: "Handover", property: "Property to return", money: "Money", hr: "HR" } as const;
const OWNER = { manager: "Supervisor", hr: "HR", payroll: "Payroll" } as const;
const ANSWER = { yes: "Yes", maybe: "Maybe", no: "No" } as const;

export default async function ExitPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  const base = `/o/${ctx.org.slug}`, slug = ctx.org.slug, tz = ctx.org.timeZone, today = todayIn(tz);
  const d = await exitDetail(ctx, id).catch(() => null);
  if (!d) notFound();
  const { x, e, tasks } = d;
  const done = tasks.filter((t) => t.doneAt).length;
  const steps = [
    { label: x.kind === "resignation" ? "Resigned" : "Started", on: true, at: x.submittedAt },
    { label: "Accepted by HR", on: x.status === "in_progress" || x.status === "completed", at: x.decidedAt },
    { label: `Clearance ${tasks.length ? `${done}/${tasks.length}` : ""}`, on: x.status === "completed" || (tasks.length > 0 && done === tasks.length), at: null },
    { label: "Left", on: x.status === "completed", at: x.completedAt },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={d.self ? `My ${EXIT_KIND_LABEL[x.kind].toLowerCase()}` : `${e.name}: ${EXIT_KIND_LABEL[x.kind].toLowerCase()}`} crumbs={[{ label: "Leaving", href: `${base}/leaving` }, { label: e.employeeNo }]}
        actions={<StatusBadge status={tone(x.status)} label={EXIT_STATUS_LABEL[x.status]} />} />
      <section className="card p-5 rise">
        <div className="flex items-center gap-3">
          <Avatar name={e.name} size={46} src={e.photoFileId ? `/api/orgs/${slug}/files/${e.photoFileId}` : null} />
          <div className="flex-1 min-w-0"><Link href={`${base}/employees/${e.id}`} className="font-semibold text-[15px] link">{e.name}</Link><div className="text-[12.5px] text-ink-3">{e.jobTitle ?? ""}{e.jobTitle ? " · " : ""}joined {formatDate(e.joinDate, "UTC")}</div></div>
          <div className="text-right"><div className="text-[11.5px] text-ink-3">{x.lastWorkingDay ? "Last working day" : "Proposed last day"}</div><div className="font-semibold">{formatDate(x.lastWorkingDay ?? x.proposedLastDay, "UTC")}</div></div>
        </div>
        <ol className="mt-5 grid grid-cols-4 gap-2">{steps.map((s, i) => (
          <li key={i} className="text-center"><div className={cx("h-1.5 rounded-full", s.on ? "bg-success" : "bg-surface-2")} />
            <div className={cx("mt-2 text-[12px] font-medium", s.on ? "text-ink" : "text-ink-3")}>{s.label}</div>{s.at && <div className="text-[11px] text-ink-3">{formatDate(s.at.toISOString().slice(0, 10), tz)}</div>}</li>))}</ol>
      </section>

      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {x.status === "requested" && d.hr && !d.self && <Card title="Accept the resignation" description="Agree the last working day. Accepting starts the clearance checklist and marks them as serving notice."><DecideForm slug={slug} id={x.id} proposed={x.proposedLastDay} /></Card>}
          {x.status === "requested" && !d.hr && <Card><p className="text-[13.5px]">Waiting for HR to accept{d.self ? " your resignation" : ""} and confirm the last working day.</p>
            {d.canWithdraw && <div className="mt-3"><ActionButton label="Withdraw my resignation" confirm="Withdraw your resignation?" action={withdrawAction.bind(null, slug, x.id)} /></div>}</Card>}
          {x.status === "completed" && <section className="card p-5 flex items-center gap-4 rise bg-gradient-to-r from-success-soft/60 to-transparent">
            <span className="size-12 rounded-2xl bg-success text-white grid place-items-center"><Award size={22} /></span>
            <div className="flex-1"><div className="font-semibold">Clearance complete</div><div className="text-[13px] text-ink-2">The experience certificate is on the letterhead, ready to sign and stamp.</div></div>
            <a className="btn btn-primary" href={`/api/orgs/${slug}/exits/${x.id}/certificate`} target="_blank" rel="noopener"><Download size={15} /> Certificate</a>
          </section>}
          {tasks.length > 0 && <Card title="Clearance" description={x.status === "in_progress" ? "Each person ticks their items in the app. No clearance form to carry around." : undefined} pad={false}
            actions={<span className="text-[12.5px] text-ink-3 num">{done} of {tasks.length} done</span>}>
            {(["handover", "property", "money", "hr"] as const).map((area) => { const ts = tasks.filter((t) => t.area === area); if (!ts.length && !(area === "property" && d.hr && x.status === "in_progress")) return null; return (
              <div key={area} className="border-t border-line first:border-t-0 px-4 py-3">
                <div className="text-[11.5px] font-medium uppercase tracking-wide text-ink-3 mb-1.5">{AREA[area]}</div>
                <ul className="space-y-1">{ts.map((t) => (
                  <li key={t.id} className="flex items-center gap-2.5 py-1">
                    {t.doneAt ? <CheckCircle2 size={18} className="text-success shrink-0" /> : <Circle size={18} className="text-ink-3 shrink-0" />}
                    <span className="flex-1 min-w-0"><span className={cx("text-[13.5px]", t.doneAt && "text-ink-2")}>{t.title}</span>
                      <span className="block text-[11.5px] text-ink-3">{t.doneAt ? `Done by ${t.by ?? "—"}, ${formatDateTime(t.doneAt, tz)}` : `${OWNER[t.owner]} confirms`}</span></span>
                    {t.canTick && (t.doneAt ? <ActionButton label="Undo" className="btn btn-sm btn-ghost" action={taskAction.bind(null, slug, t.id, false)} />
                      : <ActionButton label="Mark done" className="btn btn-sm" action={taskAction.bind(null, slug, t.id, true)} />)}
                    {d.hr && !t.doneAt && x.status === "in_progress" && t.area === "property" && <ActionButton label="Remove" className="btn btn-sm btn-ghost" confirm="Remove this item?" action={removeTaskAction.bind(null, slug, t.id)} />}
                  </li>))}</ul>
                {area === "money" && d.owed.length > 0 && <div className="mt-2 rounded-xl bg-warning-soft/60 px-3 py-2 text-[12.5px]"><b>Still being repaid:</b> {d.owed.map((o) => `${o.name}, ${fmt(o.amount)} a month until ${formatDate(o.endMonth!, "UTC").replace(/^\d+ /, "")}`).join("; ")}. Add the balance to the final settlement.</div>}
                {area === "property" && d.hr && x.status === "in_progress" && <div className="mt-2"><AddTaskForm slug={slug} exitId={x.id} /></div>}
              </div>); })}
            {d.hr && x.status === "in_progress" && <div className="border-t border-line px-4 py-3 flex items-center gap-3 flex-wrap">
              <span className="text-[13px] text-ink-2 flex-1">{done === tasks.length ? "Everything is cleared." : `${tasks.length - done} item${tasks.length - done === 1 ? "" : "s"} still to do.`} {x.lastWorkingDay! > today ? `You can complete it from their last working day, ${formatDate(x.lastWorkingDay!, "UTC")}.` : `Completing records them as left on ${formatDate(x.lastWorkingDay!, "UTC")}.`}</span>
              <ActionButton label="Complete leaving" className={cx("btn btn-primary", (done !== tasks.length || x.lastWorkingDay! > today) && "opacity-60")} confirm="Record this person as left and issue the certificate?" action={completeAction.bind(null, slug, x.id)} />
              <Link className="btn" href={`${base}/employees/${e.id}/settlement`}>Final settlement</Link>
            </div>}
          </Card>}
        </div>
        <div className="space-y-6">
          <Card title={x.kind === "resignation" ? "Resignation letter" : "Reason"}>
            <p className="text-[13.5px] whitespace-pre-line">{x.reason}</p>
            <p className="text-[11.5px] text-ink-3 mt-2">Sent {formatDateTime(x.submittedAt, tz)}</p>
            {x.decisionNote && <p className="text-[13px] mt-2 pt-2 border-t border-line"><span className="text-ink-3">HR: </span>{x.decisionNote}</p>}
          </Card>
          {d.self && x.status === "in_progress" && !x.interview && <Card title="Exit interview" description="A few questions about your time here. It takes two minutes."><InterviewForm slug={slug} id={x.id} /></Card>}
          {x.interview && <Card title="Exit interview" description={d.self ? "Thank you. HR has your answers." : `Filled in ${x.interviewAt ? formatDate(x.interviewAt.toISOString().slice(0, 10), tz) : ""}. Only HR sees this.`}>
            <dl className="space-y-2 text-[13px]">
              <div><dt className="text-ink-3 text-[12px]">Main reason</dt><dd>{x.interview.reason}</dd></div>
              {x.interview.liked && <div><dt className="text-ink-3 text-[12px]">Liked</dt><dd>{x.interview.liked}</dd></div>}
              {x.interview.improve && <div><dt className="text-ink-3 text-[12px]">Could do better</dt><dd>{x.interview.improve}</dd></div>}
              <div className="flex gap-6"><div><dt className="text-ink-3 text-[12px]">Recommend us</dt><dd><Check size={12} className="inline" /> {ANSWER[x.interview.recommend]}</dd></div><div><dt className="text-ink-3 text-[12px]">Would come back</dt><dd>{ANSWER[x.interview.returnLater]}</dd></div></div>
            </dl></Card>}
        </div>
      </div>
    </div>
  );
}
