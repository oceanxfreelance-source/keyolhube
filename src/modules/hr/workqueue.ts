// HR work queue: everything waiting on the signed-in person, in one place on the overview, so HR work
// is done in the system instead of on paper. Each queue shows only to people who can act on it.
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { schema, withTenant } from "@/db";
import { can, type OrgContext } from "@/modules/access/context";
import { hrAccess, mayDecide, todayIn } from "./service";
import { LETTER_KIND_LABEL } from "./letter-requests";

export type QueueItem = { id: string; name: string; what: string; at: Date | string; href: string };
export type Queue = { key: "leave" | "letters" | "corrections" | "overtime" | "advances" | "leaving" | "payroll" | "settlements"; label: string; count: number; href: string; oldest: Date | null; items: QueueItem[] };

export async function hrWorkQueue(ctx: OrgContext): Promise<Queue[]> {
  if (!ctx.features.has("hr") || ctx.support) return [];
  const base = `/o/${ctx.org.slug}`;
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const a = await hrAccess(tx, ctx);
    const E = schema.employees, out: Queue[] = [];
    const oldest = (xs: { at: Date | string }[]) => xs.length ? xs.map((x) => new Date(x.at)).sort((p, q) => +p - +q)[0]! : null;

    if (can(ctx, "leave.approve") || can(ctx, "leave.approve_team")) {
      const L = schema.leaveRequests;
      const rows = (await tx.select({ id: L.id, employeeId: L.employeeId, name: E.fullName, days: L.days, start: L.startDate, type: schema.leaveTypes.name, at: L.createdAt })
        .from(L).innerJoin(E, eq(E.id, L.employeeId)).innerJoin(schema.leaveTypes, eq(schema.leaveTypes.id, L.leaveTypeId)).where(eq(L.status, "pending")).orderBy(asc(L.createdAt)))
        .filter((r) => mayDecide(ctx, a, r.employeeId));
      out.push({ key: "leave", label: "Leave to approve", count: rows.length, href: `${base}/leave?tab=approvals`, oldest: oldest(rows),
        items: rows.slice(0, 4).map((r) => ({ id: r.id, name: r.name, what: `${Number(r.days)} day${Number(r.days) === 1 ? "" : "s"} ${r.type.toLowerCase()} from ${dm(r.start)}`, at: r.at, href: `${base}/leave?tab=approvals` })) });
    }
    if (can(ctx, "hr.manage")) {
      const R = schema.letterRequests;
      const rows = await tx.select({ id: R.id, name: E.fullName, kind: R.kind, at: R.createdAt }).from(R).innerJoin(E, eq(E.id, R.employeeId)).where(eq(R.status, "pending")).orderBy(asc(R.createdAt));
      out.push({ key: "letters", label: "Letters to issue", count: rows.length, href: `${base}/letters?tab=requests`, oldest: oldest(rows),
        items: rows.slice(0, 4).map((r) => ({ id: r.id, name: r.name, what: LETTER_KIND_LABEL[r.kind].split(",")[0]!.split(" (")[0]!, at: r.at, href: `${base}/letters?tab=requests` })) });
    }
    if (ctx.features.has("attendance") && (can(ctx, "attendance.manage") || a.reports.length)) {
      const M = schema.attendanceAmendments;
      const rows = (await tx.select({ id: M.id, employeeId: M.employeeId, name: E.fullName, date: M.workDate, at: M.createdAt }).from(M).innerJoin(E, eq(E.id, M.employeeId)).where(eq(M.status, "pending")).orderBy(asc(M.createdAt)))
        .filter((r) => r.employeeId !== a.me?.id && (can(ctx, "attendance.manage") || a.reports.includes(r.employeeId)));
      out.push({ key: "corrections", label: "Time corrections", count: rows.length, href: `${base}/attendance?tab=corrections`, oldest: oldest(rows),
        items: rows.slice(0, 4).map((r) => ({ id: r.id, name: r.name, what: `Times for ${dm(r.date)}`, at: r.at, href: `${base}/attendance?tab=corrections` })) });
    }
    {
      // Leaving: resignations for HR to accept, and clearance items waiting on this person.
      const X = schema.exits, T = schema.exitTasks, hr = can(ctx, "hr.manage"), pay = can(ctx, "payroll.prepare") || can(ctx, "payroll.approve");
      const items: QueueItem[] = [];
      if (hr) for (const r of await tx.select({ id: X.id, name: E.fullName, last: X.proposedLastDay, at: X.submittedAt }).from(X).innerJoin(E, eq(E.id, X.employeeId)).where(eq(X.status, "requested")).orderBy(asc(X.submittedAt)))
        items.push({ id: r.id, name: r.name, what: `Resigned: accept and agree the last day (${dm(r.last)})`, at: r.at, href: `${base}/leaving/${r.id}` });
      if (hr || pay || a.reports.length) {
        const open = await tx.select({ t: T, employeeId: X.employeeId, name: E.fullName, last: X.lastWorkingDay, at: X.decidedAt }).from(T).innerJoin(X, eq(X.id, T.exitId)).innerJoin(E, eq(E.id, X.employeeId))
          .where(and(eq(X.status, "in_progress"), isNull(T.doneAt)));
        const mine = open.filter((o) => o.employeeId !== a.me?.id && (hr || (o.t.owner === "manager" && a.reports.includes(o.employeeId)) || (o.t.owner === "payroll" && pay)));
        const byExit = new Map<string, typeof mine>();
        for (const o of mine) byExit.set(o.t.exitId, [...(byExit.get(o.t.exitId) ?? []), o]);
        for (const [exitId, ts] of byExit) items.push({ id: exitId, name: ts[0]!.name, what: `Clearance: ${ts.length} item${ts.length === 1 ? "" : "s"} to tick, last day ${dm(ts[0]!.last ?? "")}`, at: ts[0]!.at ?? new Date(), href: `${base}/leaving/${exitId}` });
      }
      if (hr) {
        const today = todayIn(ctx.org.timeZone);
        const ready = await tx.select({ id: X.id, name: E.fullName, last: X.lastWorkingDay, at: X.decidedAt }).from(X).innerJoin(E, eq(E.id, X.employeeId))
          .where(and(eq(X.status, "in_progress"), lte(X.lastWorkingDay, today), sql`not exists (select 1 from exit_tasks t where t.exit_id = ${X.id} and t.done_at is null)`));
        for (const r of ready) items.push({ id: `${r.id}-ready`, name: r.name, what: `Cleared: complete the leaving (last day ${dm(r.last!)})`, at: r.at ?? new Date(), href: `${base}/leaving/${r.id}` });
      }
      if (hr || items.length) out.push({ key: "leaving", label: "Leaving", count: items.length, href: `${base}/leaving`, oldest: oldest(items), items: items.slice(0, 4) });
    }
    if (ctx.features.has("attendance") && (can(ctx, "attendance.manage") || a.reports.length)) {
      const O = schema.overtimeClaims;
      const rows = (await tx.select({ id: O.id, employeeId: O.employeeId, name: E.fullName, date: O.workDate, hours: O.hours, at: O.createdAt }).from(O).innerJoin(E, eq(E.id, O.employeeId)).where(eq(O.status, "pending")).orderBy(asc(O.createdAt)))
        .filter((r) => r.employeeId !== a.me?.id && (can(ctx, "attendance.manage") || a.reports.includes(r.employeeId)));
      out.push({ key: "overtime", label: "Overtime claims", count: rows.length, href: `${base}/pay-requests?tab=approve`, oldest: oldest(rows),
        items: rows.slice(0, 4).map((r) => ({ id: r.id, name: r.name, what: `${Number(r.hours)}h overtime on ${dm(r.date)}`, at: r.at, href: `${base}/pay-requests?tab=approve` })) });
    }
    if (ctx.features.has("payroll") && (can(ctx, "payroll.prepare") || can(ctx, "payroll.approve"))) {
      const V = schema.salaryAdvances;
      const adv = (await tx.select({ id: V.id, employeeId: V.employeeId, name: E.fullName, amount: V.amount, at: V.createdAt }).from(V).innerJoin(E, eq(E.id, V.employeeId)).where(eq(V.status, "pending")).orderBy(asc(V.createdAt)))
        .filter((r) => r.employeeId !== a.me?.id);
      out.push({ key: "advances", label: "Salary advances", count: adv.length, href: `${base}/pay-requests?tab=approve`, oldest: oldest(adv),
        items: adv.slice(0, 4).map((r) => ({ id: r.id, name: r.name, what: `Advance of ${ctx.org.baseCurrency} ${Number(r.amount).toLocaleString("en-US")}`, at: r.at, href: `${base}/pay-requests?tab=approve` })) });
    }
    if (ctx.features.has("payroll") && (can(ctx, "payroll.prepare") || can(ctx, "payroll.approve"))) {
      const P = schema.payrollRuns, month = todayIn(ctx.org.timeZone).slice(0, 7);
      const drafts = await tx.select({ id: P.id, period: P.periodStart, people: P.employees, at: P.periodStart }).from(P).where(eq(P.status, "draft")).orderBy(asc(P.periodStart));
      const [thisMonth] = await tx.select({ id: P.id }).from(P).where(and(eq(P.periodStart, `${month}-01`), inArray(P.status, ["draft", "approved", "paid"])));
      const items: QueueItem[] = drafts.map((r) => ({ id: r.id, name: monthName(r.period), what: `${r.people} payslips waiting for approval`, at: r.period, href: `${base}/payroll/${r.id}` }));
      if (!thisMonth && can(ctx, "payroll.prepare")) items.push({ id: "new", name: monthName(`${month}-01`), what: "Not prepared yet", at: `${month}-01`, href: `${base}/payroll` });
      out.push({ key: "payroll", label: "Payroll", count: items.length, href: `${base}/payroll`, oldest: null, items });
      const S = schema.finalSettlements;
      const st = await tx.select({ id: S.id, employeeId: S.employeeId, name: E.fullName, last: S.lastWorkingDay }).from(S).innerJoin(E, eq(E.id, S.employeeId)).where(eq(S.status, "draft")).orderBy(asc(S.lastWorkingDay));
      out.push({ key: "settlements", label: "Final settlements", count: st.length, href: `${base}/payroll`, oldest: null,
        items: st.slice(0, 4).map((r) => ({ id: r.id, name: r.name, what: `Last day ${dm(r.last)}`, at: r.last, href: `${base}/employees/${r.employeeId}/settlement` })) });
    }
    return out;
  });
}
const dm = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));
const monthName = (d: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));
