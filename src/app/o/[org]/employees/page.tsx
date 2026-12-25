import Link from "next/link";
import { CalendarClock, Globe2, LayoutGrid, List, Mail, Phone, FileUp, UserPlus, Users } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { ALERT_LABEL, EMPLOYEE_STATUS_LABEL, EMPLOYMENT_TYPE_LABEL, employeeFormOptions, hrOverview, listEmployees } from "@/modules/hr/service";
import { Avatar, Badge, Card, EmptyState, formatDate, PageHeader, StatCard, StatusBadge } from "@/ui/core";

export const metadata = { title: "Employees" };
const tone = (s: string) => (s === "active" ? "active" : s === "on_notice" ? "pending" : "cancelled");

export default async function Employees({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string; department?: string; status?: string; view?: string }> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const manage = can(ctx, "hr.manage") && !ctx.support;
  const header = <PageHeader title="Employees" description="Your people: personal details, documents, job, pay and leave." crumbs={[{ label: "Overview", href: base }, { label: "Employees" }]}
    actions={manage ? <><Link className="btn" href={`${base}/employees/import`}><FileUp size={16} /> Import</Link><Link className="btn btn-primary" href={`${base}/employees/new`}><UserPlus size={16} /> Add employee</Link></> : undefined} />;
  if (!ctx.features.has("hr")) return <>{header}<Card><EmptyState title="HR is not part of your plan" /></Card></>;
  let rows; try { rows = await listEmployees(ctx, { q: sp.q?.slice(0, 100), departmentId: sp.department || undefined, status: sp.status ?? "current" }); } catch { return <>{header}<Card><EmptyState title="You do not have access to employee records">Ask HR to link your user account to your employee record.</EmptyState></Card></>; }
  const [ov, opts] = await Promise.all([hrOverview(ctx), employeeFormOptions(ctx)]);
  const tz = ctx.org.timeZone;
  const cards = sp.view !== "list";
  const viewHref = (v: string) => { const q = new URLSearchParams(Object.entries({ q: sp.q, department: sp.department, status: sp.status }).filter((x): x is [string, string] => !!x[1])); if (v === "list") q.set("view", "list"); const t = q.toString(); return `${base}/employees${t ? `?${t}` : ""}`; };
  const photo = (id: string | null) => (id ? `/api/orgs/${ctx.org.slug}/files/${id}` : null);
  return (
    <>
      {header}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatCard label="Headcount" value={ov.total} hint={`${ov.newJoiners} joined in the last 30 days`} icon={Users} />
        <StatCard label="Maldivian / expatriate" value={`${ov.locals} / ${ov.expats}`} hint="Current employees" icon={Globe2} tone="teal" />
        <StatCard label="On leave today" value={ov.onLeave.length} hint={ov.onLeave.slice(0, 3).map((x) => x.name).join(", ") || "Nobody"} icon={CalendarClock} tone="violet" href={`${base}/leave?tab=calendar`} />
        <StatCard label="Expiring soon" value={ov.alerts.length} hint="Permits, passports, visas, probation, contracts" icon={CalendarClock} tone={ov.alerts.some((a) => a.days < 0) ? "red" : ov.alerts.length ? "amber" : "green"} />
      </div>
      {ov.alerts.length > 0 && <div className="mb-6"><Card title="Needs attention" description="Documents expiring and dates coming up. Expired items are shown first." pad={false}>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Employee</th><th>What</th><th>Date</th><th className="text-right">When</th></tr></thead>
          <tbody>{ov.alerts.slice(0, 10).map((a, i) => <tr key={i}><td><Link className="link" href={`${base}/employees/${a.employeeId}`}>{a.name}</Link></td><td>{ALERT_LABEL[a.kind]}</td><td>{formatDate(a.date, tz)}</td>
            <td className="text-right"><Badge tone={a.days < 0 ? "red" : a.days <= 14 ? "amber" : "blue"}>{a.days < 0 ? `${-a.days} days ago` : a.days === 0 ? "Today" : `In ${a.days} days`}</Badge></td></tr>)}</tbody></table></div>
      </Card></div>}
      <div className="flex flex-wrap items-center gap-2 mb-4"><form method="get" className="flex flex-wrap gap-2 flex-1">
        {!cards && <input type="hidden" name="view" value="list" />}
        <input name="q" defaultValue={sp.q} placeholder="Search name, number or job title" className="input max-w-sm" aria-label="Search" />
        <select name="department" defaultValue={sp.department ?? ""} className="input w-48" aria-label="Department"><option value="">All departments</option>{opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select name="status" defaultValue={sp.status ?? "current"} className="input w-40" aria-label="Status"><option value="current">Current</option><option value="active">Active</option><option value="on_notice">Serving notice</option><option value="terminated">Left</option><option value="all">Everyone</option></select>
        <button className="btn">Filter</button>
      </form>
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="View">
          <Link href={viewHref("cards")} aria-current={cards ? "page" : undefined} aria-label="Cards" className={`grid place-items-center size-8 rounded-md ${cards ? "bg-accent-soft text-accent" : "text-ink-3 hover:text-ink"}`}><LayoutGrid size={16} /></Link>
          <Link href={viewHref("list")} aria-current={!cards ? "page" : undefined} aria-label="List" className={`grid place-items-center size-8 rounded-md ${!cards ? "bg-accent-soft text-accent" : "text-ink-3 hover:text-ink"}`}><List size={16} /></Link>
        </div>
      </div>
      {cards && rows.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 min-[1700px]:grid-cols-5 gap-4">
          {rows.map((e) => (
            <div key={e.id} className="relative card p-3 flex flex-col hover:shadow-md hover:border-accent/30 transition">
              <div className="flex flex-col items-center text-center pt-3 pb-3">
                <Avatar name={e.fullName} size={64} src={photo(e.photoFileId)} />
                <Link href={`${base}/employees/${e.id}`} className="mt-2.5 font-semibold text-[15px] hover:text-accent after:absolute after:inset-0 after:rounded-[inherit]">{e.fullName}</Link>
                <div className="text-[12.5px] text-ink-3">{e.jobTitle ?? "No job title"} · <span className="num">{e.employeeNo}</span></div>
                <div className="mt-2"><StatusBadge status={tone(e.status)} label={EMPLOYEE_STATUS_LABEL[e.status]} /></div>
              </div>
              <div className="rounded-xl bg-surface-2 px-3 py-2.5 space-y-1.5 text-[12.5px]">
                <div className="flex items-center gap-2 min-w-0"><Mail size={14} className="text-ink-3 shrink-0" />{e.email ? <a href={`mailto:${e.email}`} className="relative z-10 truncate hover:text-accent">{e.email}</a> : <span className="text-ink-3">No email</span>}</div>
                <div className="flex items-center gap-2"><Phone size={14} className="text-ink-3 shrink-0" />{e.phone ? <a href={`tel:${e.phone.replace(/\s+/g, "")}`} className="relative z-10 num hover:text-accent">{e.phone}</a> : <span className="text-ink-3">No phone</span>}</div>
              </div>
              <div className="mt-2 rounded-xl bg-accent-soft/60 px-3 py-2.5 space-y-1.5 text-[12.5px]">
                <div className="flex justify-between gap-2"><span className="text-ink-3">Department</span><span className="font-medium text-right truncate">{e.department ?? "—"}</span></div>
                <div className="flex justify-between gap-2"><span className="text-ink-3">Joined</span><span className="font-medium num">{formatDate(e.joinDate, tz)}</span></div>
                <div className="flex justify-between gap-2"><span className="text-ink-3">Type</span><span className="font-medium">{EMPLOYMENT_TYPE_LABEL[e.employmentType]}{e.nationality !== "MV" && <> · expat</>}</span></div>
              </div>
            </div>
          ))}
        </div>
      ) : <Card pad={false}>
        {rows.length === 0 ? <EmptyState icon={<Users size={20} />} title="No employees yet" action={manage ? <Link className="btn btn-primary" href={`${base}/employees/new`}>Add your first employee</Link> : undefined} /> : (
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Employee</th><th>Job title</th><th>Department</th><th>Type</th><th>Joined</th><th>Nationality</th><th>Status</th></tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.id}>
                <td><Link href={`${base}/employees/${e.id}`} className="flex items-center gap-2.5 group"><Avatar name={e.fullName} size={30} src={photo(e.photoFileId)} /><span><span className="link font-medium">{e.fullName}</span><span className="block text-[11.5px] text-ink-3 num">{e.employeeNo}</span></span></Link></td>
                <td>{e.jobTitle ?? "—"}</td><td>{e.department ?? "—"}</td><td className="text-[12.5px]">{EMPLOYMENT_TYPE_LABEL[e.employmentType]}</td><td className="text-[12.5px]">{formatDate(e.joinDate, tz)}</td>
                <td className="text-[12.5px]">{e.nationality === "MV" ? "Maldivian" : <>Expatriate · {e.nationality}</>}</td>
                <td><StatusBadge status={tone(e.status)} label={EMPLOYEE_STATUS_LABEL[e.status]} /></td>
              </tr>))}</tbody></table></div>
        )}
      </Card>}
    </>
  );
}
