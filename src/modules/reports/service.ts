// HR reports, computed from live data. Every report runs inside the tenant's row-level security,
// so it can only ever see the organisation's own data. Salary figures need hr.salary.
import { sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { add, m } from "@/lib/money";
import type { OrgType } from "@/modules/access/catalog";
import type { OrgContext } from "@/modules/access/context";
import { requireFeature } from "@/modules/access/guards";
import { daysUntil, serviceMonths } from "@/modules/hr/days";

export type ColKind = "text" | "money" | "number" | "percent" | "date";
export type Column = { key: string; label: string; kind: ColKind };
export type Cell = string | number | null;
export type ReportResult = { columns: Column[]; rows: Record<string, Cell>[]; totals?: Record<string, Cell>; note?: string; link?: { col: string; path: (r: Record<string, Cell>) => string } };
export type ReportParams = { year?: string; from?: string; to?: string };
type Def = { key: string; title: string; description: string; perms: string[][]; types?: OrgType[]; feature?: string; params: ("year" | "range")[]; run: (tx: Tx, ctx: OrgContext, p: Required<ReportParams>) => Promise<ReportResult> };

const rows = async <T,>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)).rows as T[];
const pct = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10);
const sum = (rs: Record<string, Cell>[], k: string) => add(...rs.map((r) => String(r[k] ?? "0")));
const nsum = (rs: Record<string, Cell>[], k: string) => rs.reduce((a, r) => a + Number(r[k] ?? 0), 0);
const todayIn = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const empLink = { col: "name", path: (r: Record<string, Cell>) => `/employees/${r.id}` };
const TYPE = { permanent: "Permanent", contract: "Fixed-term", part_time: "Part time", intern: "Intern", casual: "Casual" } as Record<string, string>;

type EmpRow = { id: string; employee_no: string; full_name: string; dept: string | null; job_title: string | null; nationality: string; gender: string | null; employment_type: string; join_date: string; status: string; termination_date: string | null; basic_salary: string; pension_enrolled: boolean; allowances: string; pensionable_allowances: string; passport_expiry: string | null; work_permit_expiry: string | null; visa_expiry: string | null; contract_end: string | null; probation_end: string | null };
const employees = (tx: Tx) => rows<EmpRow>(tx, sql`
  select e.id, e.employee_no, e.full_name, d.name as dept, e.job_title, e.nationality, e.gender, e.employment_type, e.join_date::text, e.status, e.termination_date::text, e.basic_salary::text, e.pension_enrolled,
    e.passport_expiry::text, e.work_permit_expiry::text, e.visa_expiry::text, e.contract_end::text, e.probation_end::text,
    coalesce((select sum(a.amount) from employee_allowances a where a.employee_id = e.id and a.active), 0)::text as allowances,
    coalesce((select sum(a.amount) from employee_allowances a where a.employee_id = e.id and a.active and a.pensionable), 0)::text as pensionable_allowances
  from employees e left join departments d on d.id = e.department_id order by e.full_name`);

export const REPORTS: Def[] = [
  {
    key: "headcount", title: "Headcount and diversity", description: "Current employees by department: Maldivian and expatriate, women and men, employment type.",
    perms: [["reports.view"], ["hr.view"]], feature: "hr", params: [],
    async run(tx) {
      const by = new Map<string, Record<string, Cell>>();
      for (const e of (await employees(tx)).filter((x) => x.status !== "terminated")) {
        const k = e.dept ?? "No department";
        const r = by.get(k) ?? { department: k, total: 0, local: 0, expat: 0, female: 0, male: 0, permanent: 0, other: 0 };
        r.total = Number(r.total) + 1; r[e.nationality === "MV" ? "local" : "expat"] = Number(r[e.nationality === "MV" ? "local" : "expat"]) + 1;
        if (e.gender) r[e.gender] = Number(r[e.gender]) + 1;
        r[e.employment_type === "permanent" ? "permanent" : "other"] = Number(r[e.employment_type === "permanent" ? "permanent" : "other"]) + 1;
        by.set(k, r);
      }
      const rs = [...by.values()].sort((a, b) => Number(b.total) - Number(a.total)).map((r) => ({ ...r, localShare: pct(Number(r.local), Number(r.total)) }));
      const t = Object.fromEntries(["total", "local", "expat", "female", "male", "permanent", "other"].map((k) => [k, nsum(rs, k)]));
      return { columns: [{ key: "department", label: "Department", kind: "text" }, { key: "total", label: "Employees", kind: "number" }, { key: "local", label: "Maldivian", kind: "number" }, { key: "expat", label: "Expatriate", kind: "number" }, { key: "localShare", label: "Maldivian %", kind: "percent" }, { key: "female", label: "Women", kind: "number" }, { key: "male", label: "Men", kind: "number" }, { key: "permanent", label: "Permanent", kind: "number" }, { key: "other", label: "Other contracts", kind: "number" }],
        rows: rs, totals: { department: "Total", ...t, localShare: pct(t.local!, t.total!) }, note: "Gender counts include only employees whose gender is recorded." };
    },
  },
  {
    key: "employee-register", title: "Employee register", description: "Every current employee with their job, department, nationality and length of service.",
    perms: [["reports.view"], ["hr.view"]], feature: "hr", params: [],
    async run(tx, ctx) {
      const today = todayIn(ctx.org.timeZone);
      const rs = (await employees(tx)).filter((e) => e.status !== "terminated").map((e) => {
        const mo = serviceMonths(e.join_date, today);
        return { id: e.id, no: e.employee_no, name: e.full_name, job: e.job_title ?? "—", department: e.dept ?? "—", type: TYPE[e.employment_type] ?? e.employment_type, nationality: e.nationality === "MV" ? "Maldivian" : `Expatriate (${e.nationality})`, joined: e.join_date, service: `${Math.floor(mo / 12)} yr ${mo % 12} mo`, status: e.status === "on_notice" ? "Serving notice" : "Active" };
      });
      return { columns: [{ key: "no", label: "No.", kind: "text" }, { key: "name", label: "Name", kind: "text" }, { key: "job", label: "Job title", kind: "text" }, { key: "department", label: "Department", kind: "text" }, { key: "type", label: "Type", kind: "text" }, { key: "nationality", label: "Nationality", kind: "text" }, { key: "joined", label: "Joined", kind: "date" }, { key: "service", label: "Service", kind: "text" }, { key: "status", label: "Status", kind: "text" }], rows: rs, link: empLink };
    },
  },
  {
    key: "expiring-documents", title: "Expiring documents and dates", description: "Work permits, passports, visas, contracts and probation periods that end within 90 days or have already passed.",
    perms: [["reports.view"], ["hr.view"]], feature: "hr", params: [],
    async run(tx, ctx) {
      const today = todayIn(ctx.org.timeZone);
      const out: Record<string, Cell>[] = [];
      for (const e of (await employees(tx)).filter((x) => x.status !== "terminated")) {
        const add1 = (what: string, d: string | null) => { if (!d) return; const n = daysUntil(d, today); if (n <= 90) out.push({ id: e.id, name: e.full_name, no: e.employee_no, what, date: d, days: n, state: n < 0 ? "Expired" : n <= 30 ? "Urgent" : "Coming up" }); };
        add1("Work permit", e.work_permit_expiry); add1("Passport", e.passport_expiry); add1("Visa", e.visa_expiry); add1("Contract", e.contract_end);
        if (e.probation_end && e.probation_end >= today) add1("Probation", e.probation_end);
      }
      out.sort((a, b) => Number(a.days) - Number(b.days));
      return { columns: [{ key: "name", label: "Employee", kind: "text" }, { key: "no", label: "No.", kind: "text" }, { key: "what", label: "What", kind: "text" }, { key: "date", label: "Date", kind: "date" }, { key: "days", label: "Days left", kind: "number" }, { key: "state", label: "", kind: "text" }], rows: out, link: empLink, note: "Negative days mean the date has passed." };
    },
  },
  {
    key: "leave-taken", title: "Leave taken", description: "Approved leave days per employee and leave type for a year.",
    perms: [["reports.view"], ["hr.view", "leave.approve"]], feature: "hr", params: ["year"],
    async run(tx, _ctx, p) {
      const types = await rows<{ id: string; code: string; name: string }>(tx, sql`select id, code, name from leave_types where active order by sort_order, name`);
      const data = await rows<{ employee_id: string; leave_type_id: string; days: string }>(tx, sql`select employee_id, leave_type_id, sum(days)::text as days from leave_requests where status = 'approved' and extract(year from start_date) = ${Number(p.year)} group by employee_id, leave_type_id`);
      const emps = await employees(tx);
      const rs = emps.filter((e) => data.some((d) => d.employee_id === e.id)).map((e) => {
        const r: Record<string, Cell> = { id: e.id, name: e.full_name, department: e.dept ?? "—" };
        let total = 0;
        for (const t of types) { const v = Number(data.find((d) => d.employee_id === e.id && d.leave_type_id === t.id)?.days ?? 0); r[t.code] = v || null; total += v; }
        r.total = total; return r;
      });
      return { columns: [{ key: "name", label: "Employee", kind: "text" }, { key: "department", label: "Department", kind: "text" }, ...types.map((t) => ({ key: t.code, label: t.name.replace(/ leave$/i, ""), kind: "number" as const })), { key: "total", label: "Total days", kind: "number" }],
        rows: rs, totals: { name: "Total", ...Object.fromEntries([...types.map((t) => t.code), "total"].map((k) => [k, nsum(rs, k)])) }, link: empLink, note: "Working days (Sunday to Thursday, excluding public holidays). Leave is counted in the year it starts." };
    },
  },
  {
    key: "leave-balances", title: "Leave balances", description: "Annual and sick leave entitlement, taken, pending and remaining for every current employee.",
    perms: [["reports.view"], ["hr.view"]], feature: "hr", params: ["year"],
    async run(tx, ctx, p) {
      const y = Number(p.year), today = todayIn(ctx.org.timeZone), asOf = today < `${y}-12-31` ? today : `${y}-12-31`;
      const types = await rows<{ id: string; code: string; days_per_year: string; min_service_months: number }>(tx, sql`select id, code, days_per_year::text, min_service_months from leave_types where code in ('ANNUAL', 'SICK') and active`);
      const used = await rows<{ employee_id: string; leave_type_id: string; status: string; days: string }>(tx, sql`select employee_id, leave_type_id, status, sum(days)::text as days from leave_requests where status in ('approved','pending') and extract(year from start_date) = ${y} group by 1, 2, 3`);
      const adj = await rows<{ employee_id: string; leave_type_id: string; days: string }>(tx, sql`select employee_id, leave_type_id, sum(days)::text as days from leave_adjustments where year = ${y} group by 1, 2`);
      const get = (arr: { employee_id: string; leave_type_id: string; days: string; status?: string }[], e: string, t: string, s?: string) => Number(arr.find((x) => x.employee_id === e && x.leave_type_id === t && (!s || x.status === s))?.days ?? 0);
      const rs = (await employees(tx)).filter((e) => e.status !== "terminated").map((e) => {
        const r: Record<string, Cell> = { id: e.id, name: e.full_name, department: e.dept ?? "—" };
        for (const t of types) {
          const k = t.code.toLowerCase();
          const ent = serviceMonths(e.join_date, asOf) >= t.min_service_months ? Number(t.days_per_year) : 0;
          const a = get(adj, e.id, t.id), taken = get(used, e.id, t.id, "approved"), pend = get(used, e.id, t.id, "pending");
          r[`${k}Ent`] = ent + a; r[`${k}Taken`] = taken; r[`${k}Pending`] = pend || null; r[`${k}Left`] = ent + a - taken - pend;
        }
        return r;
      });
      return { columns: [{ key: "name", label: "Employee", kind: "text" }, { key: "department", label: "Department", kind: "text" }, { key: "annualEnt", label: "Annual: entitled", kind: "number" }, { key: "annualTaken", label: "Taken", kind: "number" }, { key: "annualPending", label: "Pending", kind: "number" }, { key: "annualLeft", label: "Left", kind: "number" }, { key: "sickEnt", label: "Sick: entitled", kind: "number" }, { key: "sickTaken", label: "Taken", kind: "number" }, { key: "sickLeft", label: "Left", kind: "number" }],
        rows: rs, link: empLink, note: "Entitlement includes adjustments such as carry-over. Annual leave starts after 12 months of service." };
    },
  },
  {
    key: "joiners-leavers", title: "Joiners, leavers and turnover", description: "Who joined and who left in a period, and the turnover rate.",
    perms: [["reports.view"], ["hr.view"]], feature: "hr", params: ["range"],
    async run(tx, _ctx, p) {
      const emps = await employees(tx);
      const rs: Record<string, Cell>[] = [];
      for (const e of emps) {
        if (e.join_date >= p.from && e.join_date <= p.to) rs.push({ id: e.id, name: e.full_name, department: e.dept ?? "—", event: "Joined", date: e.join_date, reason: null });
        if (e.termination_date && e.termination_date >= p.from && e.termination_date <= p.to) rs.push({ id: e.id, name: e.full_name, department: e.dept ?? "—", event: "Left", date: e.termination_date, reason: null });
      }
      const reasons = await rows<{ id: string; r: string | null }>(tx, sql`select id, termination_reason as r from employees where termination_date between ${p.from} and ${p.to}`);
      for (const r of rs) if (r.event === "Left") r.reason = reasons.find((x) => x.id === r.id)?.r ?? null;
      rs.sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const atStart = emps.filter((e) => e.join_date < p.from && (!e.termination_date || e.termination_date >= p.from)).length;
      const atEnd = emps.filter((e) => e.join_date <= p.to && (!e.termination_date || e.termination_date > p.to)).length;
      const left = rs.filter((r) => r.event === "Left").length, joined = rs.length - left;
      const turnover = pct(left, (atStart + atEnd) / 2);
      return { columns: [{ key: "date", label: "Date", kind: "date" }, { key: "event", label: "", kind: "text" }, { key: "name", label: "Employee", kind: "text" }, { key: "department", label: "Department", kind: "text" }, { key: "reason", label: "Reason for leaving", kind: "text" }], rows: rs, link: empLink,
        note: `${joined} joined, ${left} left. Headcount ${atStart} at the start and ${atEnd} at the end. Turnover ${turnover ?? 0}% (leavers ÷ average headcount).` };
    },
  },
  {
    key: "salary-cost", title: "Monthly salary cost", description: "Basic salary, allowances and the employer's pension contribution by department.",
    perms: [["reports.view"], ["hr.salary"]], feature: "hr", params: [],
    async run(tx) {
      const by = new Map<string, Record<string, Cell>>();
      for (const e of (await employees(tx)).filter((x) => x.status !== "terminated")) {
        const k = e.dept ?? "No department";
        const r = by.get(k) ?? { department: k, people: 0, basic: "0", allowances: "0", pension: "0" };
        const pensionable = add(e.basic_salary, e.pensionable_allowances);
        r.people = Number(r.people) + 1; r.basic = add(String(r.basic), e.basic_salary); r.allowances = add(String(r.allowances), e.allowances);
        if (e.pension_enrolled) r.pension = add(String(r.pension), m(pensionable).times("0.07").toFixed(2));
        by.set(k, r);
      }
      const rs = [...by.values()].map((r) => ({ ...r, total: add(String(r.basic), String(r.allowances), String(r.pension)) })).sort((a, b) => m(String(b.total)).cmp(String(a.total)));
      return { columns: [{ key: "department", label: "Department", kind: "text" }, { key: "people", label: "Employees", kind: "number" }, { key: "basic", label: "Basic salaries", kind: "money" }, { key: "allowances", label: "Allowances", kind: "money" }, { key: "pension", label: "Employer pension (7%)", kind: "money" }, { key: "total", label: "Monthly cost", kind: "money" }],
        rows: rs, totals: { department: "Total", people: nsum(rs, "people"), basic: sum(rs, "basic"), allowances: sum(rs, "allowances"), pension: sum(rs, "pension"), total: sum(rs, "total") }, note: "Before overtime and one-off payments. Pension is 7% of basic salary plus pensionable allowances for enrolled employees." };
    },
  },
];

export function availableReports(ctx: OrgContext) {
  if (!ctx.features.has("reports")) return [];
  return REPORTS.filter((r) => (!r.types || r.types.includes(ctx.org.type)) && (!r.feature || ctx.features.has(r.feature as never)) && r.perms.every((any) => any.some((p) => ctx.permissions.has(p))));
}

const iso = /^\d{4}-\d{2}-\d{2}$/;
export async function runReport(ctx: OrgContext, key: string, params: ReportParams) {
  requireFeature(ctx, "reports");
  const def = REPORTS.find((r) => r.key === key);
  if (!def || (def.types && !def.types.includes(ctx.org.type))) throw new NotFoundError("Report not found.");
  if (!availableReports(ctx).includes(def)) throw new ForbiddenError("You do not have access to this report.");
  const today = todayIn(ctx.org.timeZone), thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 5 }, (_, i) => String(thisYear + 1 - i)).map((y) => ({ id: y, label: y, start_date: `${y}-01-01`, end_date: `${y}-12-31`, status: y === String(thisYear) ? "open" : "closed" }));
  const year = years.find((y) => y.id === params.year)?.id ?? String(thisYear);
  const from = params.from && iso.test(params.from) ? params.from : `${thisYear}-01-01`;
  const to = params.to && iso.test(params.to) ? params.to : today;
  if (from > to) throw new ValidationError("The start date must be before the end date.");
  const p = { year, from, to };
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => ({ def, result: await def.run(tx, ctx, p), params: p, years, yearLabel: year }));
}
