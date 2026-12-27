import Link from "next/link";
import { notFound } from "next/navigation";
import { orgPage } from "@/lib/page";
import { NotFoundError } from "@/lib/errors";
import { can } from "@/modules/access/context";
import { attachmentsFor } from "@/modules/attachments/service";
import { EMPLOYEE_STATUS_LABEL, EMPLOYMENT_TYPE_LABEL, employeeFormOptions, getEmployee, supervisorInfo, LEAVE_STATUS_LABEL, OVERTIME_POLICY_LABEL, leaveBalances, listLeave, listLeaveTypes, todayIn } from "@/modules/hr/service";
import { daysUntil, serviceMonths } from "@/modules/hr/days";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, formatDate, Money, Notice, PageHeader, StatusBadge } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { RevealBank } from "@/ui/RevealBank";
import { LETTER_PURPOSE_LABEL } from "@/modules/hr/letters";
import { Receipt, FileText } from "lucide-react";
import { adjustLeaveAction, allowanceAction, employeeBankAction, employeeStatusAction, revealEmployeeBankAction, saveEmployeeAction, stopAllowanceAction, deductionAction, stopDeductionAction, overtimeAction, supervisorAction } from "../actions";
import { employeeFields } from "../fields";
import { PhotoPicker } from "./PhotoPicker";
import { EmployeeFile } from "./EmployeeFile";
import { hasSettlementFor } from "@/modules/hr/settlement";
import { exitForEmployee, EXIT_STATUS_LABEL } from "@/modules/hr/exits";
import { StartExitForm } from "../../leaving/LeavingForms";
import { ServiceRecord } from "./ServiceRecord";
import { listPosts } from "@/modules/hr/council-letter";
import { getLetterhead } from "@/modules/documents/letterhead";

const tone = (s: string) => (s === "active" ? "active" : s === "on_notice" ? "pending" : "cancelled");
const leaveTone = (s: string) => (s === "approved" ? "approved" : s === "pending" ? "pending" : s === "rejected" ? "rejected" : "cancelled");

function Expiry({ date, today, tz }: { date: string | null; today: string; tz: string }) {
  if (!date) return <>—</>;
  const d = daysUntil(date, today);
  return <span className="inline-flex items-center gap-2">{formatDate(date, tz)}{d < 0 ? <Badge tone="red">Expired</Badge> : d <= 60 ? <Badge tone="amber">{`In ${d} days`}</Badge> : null}</span>;
}

const monthName = (d: string) => new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d.slice(0, 7)}-01T00:00:00Z`));
function nextMonths(tz: string) {
  const now = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  return Array.from({ length: 13 }, (_, i) => { const x = new Date(`${now}-01T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + i - 1); const v = x.toISOString().slice(0, 7); return { value: v, label: monthName(v) }; }).slice(1);
}

export default async function EmployeePage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org, id } = await params;
  const ctx = await orgPage(org);
  if (!ctx.features.has("hr")) notFound();
  const base = `/o/${ctx.org.slug}`;
  const d = await getEmployee(ctx, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const { employee: e } = d;
  const tz = ctx.org.timeZone, today = todayIn(tz), year = Number(today.slice(0, 4));
  const manage = can(ctx, "hr.manage") && !ctx.support;
  const salary = d.canSalary && !ctx.support;
  const manageHr = manage;
  const council = ctx.org.type === "council" && manage;
  const [posts, lh] = council ? await Promise.all([listPosts(ctx, e.id), getLetterhead(ctx)]) : [[], null];
  const [balances, leave, files, opts, types, sv] = await Promise.all([
    leaveBalances(ctx, e.id, year), listLeave(ctx, { scope: "all", employeeId: e.id }), attachmentsFor(ctx, "employee", e.id),
    manage ? employeeFormOptions(ctx, e.id) : Promise.resolve(null), can(ctx, "leave.manage") ? listLeaveTypes(ctx, true) : Promise.resolve([]), supervisorInfo(ctx, e.id),
  ]);
  const hasSettlement = e.status === "terminated" && manage ? await hasSettlementFor(ctx, e.id) : false;
  const exit = manage || d.isMe ? await exitForEmployee(ctx, e.id) : null;
  const months = serviceMonths(e.joinDate, e.terminationDate ?? today);
  const row = (k: string, v: React.ReactNode) => <div key={k}><dt className="text-ink-3 text-[12px]">{k}</dt><dd className="mt-0.5">{v ?? "—"}</dd></div>;
  return (
    <>
      <PageHeader title={e.fullName} description={[e.jobTitle, d.department, `${e.employeeNo}`].filter(Boolean).join(" · ")} crumbs={[{ label: "Employees", href: `${base}/employees` }, { label: e.employeeNo }]}
        actions={<div className="flex items-center gap-2">{d.isMe && <Badge tone="blue">This is you</Badge>}<StatusBadge status={tone(e.status)} label={EMPLOYEE_STATUS_LABEL[e.status]} /></div>} />
      {e.status === "terminated" && <div className="mb-4"><Notice tone="amber" title={`Left on ${formatDate(e.terminationDate!, tz)}`}>{e.terminationReason}</Notice></div>}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <div className="flex items-center gap-4">
              <PhotoPicker slug={ctx.org.slug} id={e.id} name={e.fullName} src={e.photoFileId ? `/api/orgs/${ctx.org.slug}/files/${e.photoFileId}` : null} editable={!ctx.support && (d.isMe || can(ctx, "hr.manage"))} />
              <div className="min-w-0"><div className="text-[18px] font-semibold tracking-tight">{e.preferredName ? `${e.fullName} (${e.preferredName})` : e.fullName}</div>
                <div className="text-[13px] text-ink-2">{e.jobTitle ?? "No job title"}{d.department ? ` · ${d.department}` : ""}{d.manager ? <> · supervisor <Link className="link" href={`${base}/employees/${d.manager.id}`}>{d.manager.name}</Link></> : null}</div></div>
            </div>
            <dl className="mt-5 grid sm:grid-cols-3 gap-4 text-[13.5px]">
              {row("Employment", EMPLOYMENT_TYPE_LABEL[e.employmentType])}
              {row("Joined", `${formatDate(e.joinDate, tz)} · ${Math.floor(months / 12)} yr ${months % 12} mo`)}
              {row("Probation ends", e.probationEnd ? formatDate(e.probationEnd, tz) : null)}
              {row("Contract ends", <Expiry date={e.contractEnd} today={today} tz={tz} />)}
              {row("Nationality", e.nationality === "MV" ? "Maldivian" : `Expatriate (${e.nationality})`)}
              {row("National ID", e.nationalId)}
              {row("Email", e.email)}{row("Phone", e.phone)}
              {row("Emergency contact", e.emergencyContact ? `${e.emergencyContact}${e.emergencyPhone ? ` · ${e.emergencyPhone}` : ""}` : null)}
            </dl>
          </Card>
          <Card title="Documents and expiry dates" description="Expiring documents also appear on the Employees page.">
            <dl className="grid sm:grid-cols-3 gap-4 text-[13.5px]">
              {row("Passport", e.passportNo)}{row("Passport expiry", <Expiry date={e.passportExpiry} today={today} tz={tz} />)}{row("Visa expiry", <Expiry date={e.visaExpiry} today={today} tz={tz} />)}
              {row("Work permit", e.workPermitNo)}{row("Work permit expiry", <Expiry date={e.workPermitExpiry} today={today} tz={tz} />)}{row("Date of birth", e.dateOfBirth ? formatDate(e.dateOfBirth, tz) : null)}
            </dl>
          </Card>
          <EmployeeFile slug={ctx.org.slug} employeeId={e.id} canEdit={manage} maldivian={e.nationality === "MV"} hasPhoto={!!e.photoFileId} hasSettlement={hasSettlement}
            rows={files.map((f) => ({ id: f.a.id, fileId: f.a.fileId, kind: f.a.kind, label: f.a.label, name: f.name, size: f.size, by: f.by, at: f.a.createdAt.toISOString() }))} />
          <Card title={`Leave ${year}`} description="Working days, Sunday to Thursday, excluding public holidays." pad={false}
            actions={d.isMe ? <Link className="btn btn-sm btn-primary" href={`${base}/leave`}>Request leave</Link> : undefined}>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Type</th><th className="text-right">Entitled</th><th className="text-right">Adjusted</th><th className="text-right">Taken</th><th className="text-right">Pending</th><th className="text-right">Left</th></tr></thead>
              <tbody>{balances.map((b) => <tr key={b.typeId}><td>{b.name}{!b.eligible && <span className="block text-[11.5px] text-ink-3">{b.reason}</span>}</td><td className="text-right num">{b.remaining == null ? "No limit" : b.entitled}</td><td className="text-right num">{b.adjusted || "—"}</td><td className="text-right num">{b.taken || "—"}</td><td className="text-right num">{b.pending || "—"}</td><td className="text-right num font-semibold">{b.remaining ?? "—"}</td></tr>)}</tbody></table></div>
            {types.length > 0 && !ctx.support && <details className="px-5 py-4 border-t border-line"><summary className="cursor-pointer text-[13px] link">Adjust a balance (opening balance, carry-over, correction)</summary><div className="mt-3">
              <GenericForm idPrefix="adj" cols={3} resetOnSuccess action={adjustLeaveAction.bind(null, ctx.org.slug, e.id)} submit="Save adjustment" fields={[
                { name: "leaveTypeId", label: "Leave type", type: "select", options: types.map((t) => ({ value: t.id, label: t.name })) },
                { name: "year", label: "Year", type: "number", defaultValue: String(year) },
                { name: "days", label: "Days (+ or -)", placeholder: "e.g. 5 or -2" },
                { name: "reason", label: "Reason", full: true, placeholder: "e.g. 6 days carried over from last year" },
              ]} /></div></details>}
          </Card>
          <Card title="Leave history" pad={false}>
            {leave.length === 0 ? <p className="p-5 text-[13px] text-ink-3">No leave recorded.</p> : (
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Type</th><th>From</th><th>To</th><th className="text-right">Days</th><th>Status</th></tr></thead>
                <tbody>{leave.map((l) => <tr key={l.id}><td>{l.type}</td><td>{formatDate(l.startDate, tz)}</td><td>{formatDate(l.endDate, tz)}</td><td className="text-right num">{Number(l.days)}</td><td><StatusBadge status={leaveTone(l.status)} label={LEAVE_STATUS_LABEL[l.status]} />{l.waitingFor && <div className="text-[11.5px] text-ink-3 mt-1">Waiting for {l.waitingFor}</div>}</td></tr>)}</tbody></table></div>
            )}
          </Card>
          {manage && opts && <Card title="Edit details"><GenericForm idPrefix="emp" cols={3} action={saveEmployeeAction.bind(null, ctx.org.slug, e.id)} submit="Save changes" fields={employeeFields(opts, e, d.canSalary)} /></Card>}
        </div>
        <div className="space-y-6">
          {e.basicSalary != null && <Card title="Pay" description={salary ? "Visible to people with salary access, and to the employee." : "Your pay details."}>
            <dl className="space-y-2 text-[13.5px]">
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Basic salary</dt><dd><Money v={e.basicSalary} c={ctx.org.baseCurrency} /></dd></div>
              {d.allowances.filter((a) => a.active).map((a) => <div key={a.id} className="flex justify-between gap-3"><dt className="text-ink-3">{a.name}{a.pensionable ? " · pensionable" : ""}</dt><dd className="flex items-center gap-2"><Money v={a.amount} />{salary && <ActionButton className="text-[11.5px] link" label="Stop" confirm={`Stop ${a.name}?`} action={stopAllowanceAction.bind(null, ctx.org.slug, a.id)} />}</dd></div>)}
              {d.deductions.map((x) => <div key={x.id} className="flex justify-between gap-3"><dt className="text-ink-3">{x.name}<span className="block text-[11.5px]">deduction · {monthName(x.startMonth)}{x.endMonth ? ` – ${monthName(x.endMonth)}` : " onwards"}</span></dt><dd className="flex items-center gap-2 text-danger"><Money v={`-${x.amount}`} />{salary && <ActionButton className="text-[11.5px] link" label="Stop" confirm={`Stop deducting ${x.name}?`} action={stopDeductionAction.bind(null, ctx.org.slug, x.id)} />}</dd></div>)}
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Pension scheme</dt><dd>{e.pensionEnrolled ? "Enrolled (7% + 7%)" : "Not enrolled"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-3">Bank account</dt><dd className="num">{e.bankAccountHint ?? "Not recorded"}</dd></div>
            </dl>
            {salary && e.hasBankDetails && <div className="mt-3"><RevealBank action={revealEmployeeBankAction.bind(null, ctx.org.slug, e.id)} /></div>}
            {salary && <details className="mt-4"><summary className="cursor-pointer text-[13px] link">Add a recurring allowance</summary><div className="mt-3">
              <GenericForm idPrefix="alw" cols={1} resetOnSuccess action={allowanceAction.bind(null, ctx.org.slug, e.id)} submit="Add allowance" fields={[{ name: "name", label: "Name", placeholder: "e.g. Island allowance" }, { name: "amount", label: "Monthly amount", type: "money" }, { name: "pensionable", label: "Counts towards pension", type: "checkbox" }]} />
            </div></details>}
            {salary && <details className="mt-3"><summary className="cursor-pointer text-[13px] link">Add a recurring deduction (loan, advance…)</summary><div className="mt-3">
              <GenericForm idPrefix="ded" cols={2} resetOnSuccess action={deductionAction.bind(null, ctx.org.slug, e.id)} submit="Add deduction" fields={[
                { name: "name", label: "Name", placeholder: "e.g. Housing loan repayment", full: true }, { name: "amount", label: "Every month", type: "money" },
                { name: "startMonth", label: "First month", type: "select", options: nextMonths(ctx.org.timeZone) },
                { name: "months", label: "Number of months (blank = until stopped)", type: "number", full: true },
              ]} />
            </div></details>}
            {salary && <details className="mt-3"><summary className="cursor-pointer text-[13px] link">{e.hasBankDetails ? "Replace bank details" : "Add bank details"}</summary><div className="mt-3">
              <GenericForm idPrefix="ebank" cols={1} resetOnSuccess action={employeeBankAction.bind(null, ctx.org.slug, e.id)} submit="Save bank details" fields={[{ name: "bankName", label: "Bank", placeholder: "e.g. Bank of Maldives" }, { name: "accountName", label: "Account name" }, { name: "accountNumber", label: "Account number" }]} />
            </div></details>}
          </Card>}
          {e.basicSalary != null && <Card title="Overtime">
            <p className="text-[13px]">{OVERTIME_POLICY_LABEL[e.overtimePolicy]}
              {e.overtimePolicy === "custom" && <> · ×{Number(e.overtimeRateNormal)} working days, ×{Number(e.overtimeRateHoliday)} Fridays and holidays</>}
              {e.overtimePolicy !== "none" && <span className="block text-ink-3 text-[12.5px] mt-1">Hourly base: {e.overtimeHourlyAmount ? <><Money v={e.overtimeHourlyAmount} c={ctx.org.baseCurrency} /> fixed</> : "basic salary ÷ standard monthly hours"}</span>}</p>
            {salary && <details className="mt-3"><summary className="cursor-pointer text-[13px] link">Change overtime rate</summary><div className="mt-3">
              <GenericForm idPrefix="eot" cols={1} action={overtimeAction.bind(null, ctx.org.slug, e.id)} submit="Save overtime" fields={[
                { name: "policy", label: "Overtime", type: "select", defaultValue: e.overtimePolicy, options: Object.entries(OVERTIME_POLICY_LABEL).map(([value, label]) => ({ value, label })) },
                { name: "rateNormal", label: "Own rate on working days (×)", defaultValue: e.overtimeRateNormal ? String(Number(e.overtimeRateNormal)) : "", placeholder: "e.g. 1.25", hint: "Only for own overtime rates." },
                { name: "rateHoliday", label: "Own rate on Fridays and public holidays (×)", defaultValue: e.overtimeRateHoliday ? String(Number(e.overtimeRateHoliday)) : "", placeholder: "e.g. 1.5" },
                { name: "hourlyAmount", label: `Fixed hourly amount (${ctx.org.baseCurrency}, optional)`, type: "money", defaultValue: e.overtimeHourlyAmount ?? "", hint: "Instead of basic salary ÷ standard hours, e.g. a fixed civil service overtime rate." },
              ]} />
            </div></details>}
          </Card>}
          {ctx.features.has("payroll") && (can(ctx, "payroll.prepare") || can(ctx, "payroll.approve")) && <Card title="Leaving" description={e.status === "terminated" ? `Last working day ${formatDate(e.terminationDate!, tz)}.` : "Final pay when they leave: last salary, unused leave, notice pay, loan balances."}>
            <Link className="btn w-full justify-center" href={`${base}/employees/${e.id}/settlement`}><Receipt size={15} /> Final settlement</Link></Card>}
          {d.isMe && e.status === "terminated" && <Link className="btn w-full justify-center" href={`${base}/employees/${e.id}/settlement`}><Receipt size={15} /> My final settlement</Link>}
          {council && <Card title="Service record (Dhivehi)" description="Posts held at the council and their duties, for the Dhivehi service letter.">
            <ServiceRecord slug={ctx.org.slug} employeeId={e.id} nameDv={e.fullNameDv} addressDv={e.addressDv} lastRef={lh?.dvLastRef ?? null} missingDob={!e.dateOfBirth}
              posts={posts.map((p) => ({ id: p.id, titleDv: p.titleDv, appointment: p.appointment, startDate: p.startDate, endDate: p.endDate, dutiesDv: p.dutiesDv }))} />
          </Card>}
          {d.isMe && !manage && <Card title="Letters" description="Ask HR for an employment, salary or service letter. It comes back here in the app, ready to download.">
            <Link className="btn btn-primary w-full justify-center" href={`${base}/letters`}><FileText size={15} /> Ask for a letter</Link></Card>}
          {manage && <Card title="Employment letter" description="A signed-ready letter on the letterhead, confirming employment. Every letter is logged with its reference number.">
            <form method="get" action={`/api/orgs/${ctx.org.slug}/employees/${e.id}/letter`} target="_blank" className="space-y-3">
              <div><label className="label" htmlFor="lt-purpose">What is it for?</label>
                <select id="lt-purpose" name="purpose" className="input" defaultValue="job">{Object.entries(LETTER_PURPOSE_LABEL).filter(([k]) => k === "job" || e.status !== "terminated").map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div><label className="label" htmlFor="lt-to">Addressed to (optional)</label>
                <textarea id="lt-to" name="to" rows={2} maxLength={200} className="input" placeholder={"e.g. The Manager\nBank of Maldives"} />
                <p className="hint">Leave empty for “To whom it may concern”.</p></div>
              <button className="btn w-full justify-center" type="submit"><FileText size={15} /> Download letter</button>
            </form>
          </Card>}
          <Card title="Supervisor and leave approval">
            <div className="text-[13px] space-y-3">
              <div><div className="text-ink-3 text-[12px]">{d.isMe ? "Your leave is approved by" : "Their leave is approved by"}</div>
                {sv.approver.kind === "supervisor" ? <div className="font-medium"><Link className="link" href={`${base}/employees/${sv.approver.employeeId}`}>{sv.approver.name}</Link> <span className="text-ink-3 font-normal">(supervisor)</span></div>
                  : <div><span className="font-medium">HR</span>{sv.approver.supervisor && <span className="block text-[12px] text-warning">{sv.approver.supervisor} is set as supervisor but {sv.approver.reason === "no_account" ? "has no user account yet" : "does not have the Supervisor role yet"}.</span>}</div>}</div>
              <div className="pt-3 border-t border-line"><div className="flex items-center justify-between gap-2"><span className="text-ink-3 text-[12px]">Supervisor role</span>{sv.isSupervisor ? <Badge tone="green">{sv.hasSupervisorRole ? "Supervisor" : "Can approve team leave"}</Badge> : <Badge tone="neutral">Not a supervisor</Badge>}</div>
                {manageHr && (!sv.hasAccount ? <p className="mt-1.5 text-[12px] text-ink-3">To make them a supervisor, invite them first and link their user account on this record.</p>
                  : <div className="mt-2">{sv.hasSupervisorRole
                    ? <ActionButton label="Remove Supervisor role" confirm={`Remove the Supervisor role from ${e.fullName}? Their team's leave will go to HR.`} action={supervisorAction.bind(null, ctx.org.slug, e.id, false)} />
                    : <ActionButton className="btn btn-sm btn-primary" label="Make supervisor" action={supervisorAction.bind(null, ctx.org.slug, e.id, true)} />}</div>)}</div>
              {sv.team.length > 0 && <div className="pt-3 border-t border-line"><div className="text-ink-3 text-[12px] mb-1.5">Supervises {sv.team.length}</div>
                <ul className="space-y-1.5">{sv.team.map((r) => <li key={r.id}><Link className="link" href={`${base}/employees/${r.id}`}>{r.name}</Link>{r.jobTitle && <span className="text-ink-3"> · {r.jobTitle}</span>}</li>)}</ul></div>}
              {manageHr && sv.hasSupervisorRole && sv.team.length === 0 && <p className="text-[12px] text-ink-3">Nobody is assigned to them yet. Open an employee, choose Edit, and set their Supervisor.</p>}
            </div>
          </Card>
          <Card title="User account">{d.account ? <p className="text-[13px]">{d.account.name}<br /><span className="text-ink-3">{d.account.email}</span><br /><span className="text-[12px] text-ink-3">Can sign in, see this record and request leave.</span></p> : <p className="text-[13px] text-ink-3">Not linked. Invite them in Settings → Members, then link the account here to give them self-service.</p>}</Card>
          {(manage || (d.isMe && exit)) && <Card title="Leaving" description={exit ? `${EXIT_STATUS_LABEL[exit.status]}. Clearance and the certificate are in the app.` : "Start a termination, end of contract or retirement, or a resignation given on paper. The clearance checklist runs in the app."}>
            {exit ? <Link className="btn w-full justify-center" href={`${base}/leaving/${exit.id}`}>Open {exit.status === "completed" ? "leaving record" : "clearance"}</Link>
              : e.status !== "terminated" && <details><summary className="btn w-full justify-center cursor-pointer list-none">Start leaving</summary><div className="mt-3"><StartExitForm slug={ctx.org.slug} employeeId={e.id} today={today} /></div></details>}
          </Card>}
          {manage && <Card title="Employment status">
            {e.status !== "terminated" ? <div className="space-y-4">
              {e.status === "active" ? <GenericForm idPrefix="notice" cols={1} action={employeeStatusAction.bind(null, ctx.org.slug, e.id)} submit="Mark as serving notice" fields={[{ name: "status", type: "hidden", value: "on_notice" }]} />
                : <GenericForm idPrefix="active" cols={1} action={employeeStatusAction.bind(null, ctx.org.slug, e.id)} submit="Back to active" fields={[{ name: "status", type: "hidden", value: "active" }]} />}
              <GenericForm idPrefix="term" cols={1} danger action={employeeStatusAction.bind(null, ctx.org.slug, e.id)} submit="Record leaving" fields={[{ name: "status", type: "hidden", value: "terminated" }, { name: "date", label: "Last working day", type: "date" }, { name: "reason", label: "Reason", placeholder: "e.g. Resigned, contract ended" }]} />
            </div> : <GenericForm idPrefix="rehire" cols={1} action={employeeStatusAction.bind(null, ctx.org.slug, e.id)} submit="Re-activate" fields={[{ name: "status", type: "hidden", value: "active" }]} />}
          </Card>}
        </div>
      </div>
    </>
  );
}
