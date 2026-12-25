// Shift rosters. Shifts are defined once; the roster gives each employee a shift or an off day per
// date. Weeks run Sunday to Saturday, as the Maldivian working week does. Attendance managers edit
// the roster; everyone sees their own. People whose roster changes are notified.
import "server-only";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { schema, withTenant, type Tx } from "@/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { parse, text, uuid } from "@/lib/validation";
import { audit } from "@/modules/audit/audit";
import { can, type OrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { notifyMembers } from "@/modules/notifications/notify";
import { todayIn } from "@/modules/hr/service";
import { toMinutes, type RosterDay } from "./rules";

const SH = schema.shifts, R = schema.rosterEntries, E = schema.employees;
export type Shift = typeof SH.$inferSelect;
export const SHIFT_COLORS = ["blue", "green", "amber", "violet", "rose", "slate"] as const;

const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** The Sunday on or before a date. */
export const weekStart = (d: string) => addDays(d, -new Date(`${d}T00:00:00Z`).getUTCDay());
export const shiftHours = (s: Pick<Shift, "startTime" | "endTime" | "breakMinutes">) => {
  let mins = toMinutes(s.endTime.slice(0, 5)) - toMinutes(s.startTime.slice(0, 5)); if (mins <= 0) mins += 1440;
  return (mins - s.breakMinutes) / 60;
};
const toRosterDay = (shift: Shift | undefined | null): RosterDay => (shift ? { start: shift.startTime.slice(0, 5), end: shift.endTime.slice(0, 5), breakMinutes: shift.breakMinutes } : "off");

/** For attendance rules: the roster entries of these employees between two dates. Key: `employeeId:date`. */
export async function rosterDaysTx(tx: Tx, employeeIds: string[], from: string, to: string) {
  const out = new Map<string, RosterDay>();
  if (!employeeIds.length) return out;
  const rows = await tx.select({ e: R.employeeId, d: R.workDate, s: SH }).from(R).leftJoin(SH, eq(SH.id, R.shiftId))
    .where(and(inArray(R.employeeId, employeeIds), gte(R.workDate, from), lte(R.workDate, to)));
  for (const r of rows) out.set(`${r.e}:${r.d}`, toRosterDay(r.s));
  return out;
}
export async function rosterDayTx(tx: Tx, employeeId: string, date: string): Promise<RosterDay> {
  return (await rosterDaysTx(tx, [employeeId], date, date)).get(`${employeeId}:${date}`);
}

// ---------------------------------------------------------------- shifts
const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "24-hour time, e.g. 06:00");
const shiftSchema = z.object({
  code: z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z0-9]{1,4}$/, "1 to 4 letters or digits, e.g. M or N1")),
  name: text(2, 60, "Name"), startTime: hm, endTime: hm,
  breakMinutes: z.coerce.number().int().min(0, "0 to 600").max(600, "0 to 600"),
  color: z.enum(SHIFT_COLORS).optional().default("blue"),
});

export async function listShifts(ctx: OrgContext, includeInactive = false) {
  requireFeature(ctx, "attendance");
  return withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(SH).where(includeInactive ? undefined : eq(SH.active, true)).orderBy(asc(SH.startTime), asc(SH.code)));
}

export async function saveShift(ctx: OrgContext, id: string | null, input: unknown) {
  requireFeature(ctx, "attendance"); requireWrite(ctx, "attendance.manage");
  const d = parse(shiftSchema, input);
  if (d.startTime === d.endTime) throw new ValidationError("Start and end cannot be the same.", { endTime: "Different from start" });
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    try {
      if (id) {
        const [cur] = await tx.select().from(SH).where(eq(SH.id, parse(uuid, id)));
        if (!cur) throw new NotFoundError("Shift not found.");
        await tx.update(SH).set(d).where(eq(SH.id, cur.id));
        await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "shift.updated", subjectType: "shift", subjectId: cur.id, before: { code: cur.code, start: cur.startTime, end: cur.endTime }, after: d, ...ctx.request });
        return cur.id;
      }
      const [row] = await tx.insert(SH).values({ orgId: ctx.org.id, ...d }).returning({ id: SH.id });
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "shift.created", subjectType: "shift", subjectId: row!.id, after: d, ...ctx.request });
      return row!.id;
    } catch (e) {
      if (`${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ""}`.includes("shifts_org_id_code_key")) throw new ValidationError("Another shift uses that code.", { code: "Already used" });
      throw e;
    }
  });
}

export async function setShiftActive(ctx: OrgContext, id: string, active: boolean) {
  requireFeature(ctx, "attendance"); requireWrite(ctx, "attendance.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [s] = await tx.update(SH).set({ active }).where(eq(SH.id, parse(uuid, id))).returning();
    if (!s) throw new NotFoundError("Shift not found.");
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: active ? "shift.restored" : "shift.retired", subjectType: "shift", subjectId: s.id, after: { code: s.code }, ...ctx.request });
  });
}

/** Ready-made shifts for each kind of workplace, so a new roster takes one click. */
export const SHIFT_TEMPLATES = {
  resort: { label: "Resort or guest house", shifts: [
    { code: "M", name: "Morning", startTime: "06:00", endTime: "14:00", breakMinutes: 30, color: "amber" },
    { code: "E", name: "Evening", startTime: "14:00", endTime: "22:00", breakMinutes: 30, color: "violet" },
    { code: "N", name: "Night", startTime: "22:00", endTime: "06:00", breakMinutes: 30, color: "slate" },
    { code: "S", name: "Split (F&B)", startTime: "07:00", endTime: "21:00", breakMinutes: 300, color: "rose" },
  ] },
  fitness: { label: "Fitness or recreation centre", shifts: [
    { code: "O", name: "Opening", startTime: "05:30", endTime: "13:30", breakMinutes: 30, color: "amber" },
    { code: "C", name: "Closing", startTime: "14:00", endTime: "22:00", breakMinutes: 30, color: "violet" },
    { code: "W", name: "Weekend", startTime: "08:00", endTime: "16:00", breakMinutes: 30, color: "green" },
  ] },
  council: { label: "Council or government office", shifts: [
    { code: "D", name: "Office day", startTime: "08:00", endTime: "14:00", breakMinutes: 0, color: "blue" },
    { code: "DT", name: "Duty (weekend)", startTime: "08:00", endTime: "14:00", breakMinutes: 0, color: "green" },
    { code: "N", name: "Night duty", startTime: "20:00", endTime: "08:00", breakMinutes: 60, color: "slate" },
  ] },
} as const;
export type ShiftTemplate = keyof typeof SHIFT_TEMPLATES;

export async function addShiftTemplate(ctx: OrgContext, key: string) {
  requireFeature(ctx, "attendance"); requireWrite(ctx, "attendance.manage");
  const t = SHIFT_TEMPLATES[key as ShiftTemplate];
  if (!t) throw new ValidationError("Choose a set of shifts.");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const have = new Set((await tx.select({ c: SH.code }).from(SH)).map((x) => x.c));
    const add = t.shifts.filter((s) => !have.has(s.code));
    if (add.length) await tx.insert(SH).values(add.map((s) => ({ orgId: ctx.org.id, ...s })));
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "shift.template_added", subjectType: "organisation", subjectId: ctx.org.id, after: { template: key, added: add.map((s) => s.code) }, ...ctx.request });
    return add.length;
  });
}

// ---------------------------------------------------------------- the roster
export type RosterWeek = {
  start: string; days: string[]; editable: boolean; shifts: Shift[];
  employees: { id: string; name: string; no: string; department: string | null; jobTitle: string | null }[];
  cells: Record<string, string>; // `employeeId:date` -> shift id, or "off"
  hours: Record<string, number>; // rostered hours per employee
};

export async function rosterWeek(ctx: OrgContext, start: string, departmentId?: string): Promise<RosterWeek> {
  requireFeature(ctx, "attendance");
  const s = weekStart(/^\d{4}-\d{2}-\d{2}$/.test(start) ? start : todayIn(ctx.org.timeZone));
  const days = Array.from({ length: 7 }, (_, i) => addDays(s, i));
  const manage = can(ctx, "attendance.manage");
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const shifts = await tx.select().from(SH).orderBy(asc(SH.startTime), asc(SH.code));
    const where = [lte(E.joinDate, days[6]!)];
    if (!manage) {
      if (!ctx.memberId) return { start: s, days, editable: false, shifts, employees: [], cells: {}, hours: {} };
      where.push(eq(E.memberId, ctx.memberId));
    }
    if (departmentId) where.push(eq(E.departmentId, parse(uuid, departmentId)));
    const emps = (await tx.select({ id: E.id, name: E.fullName, no: E.employeeNo, jobTitle: E.jobTitle, left: E.terminationDate, department: schema.departments.name })
      .from(E).leftJoin(schema.departments, eq(schema.departments.id, E.departmentId)).where(and(...where)).orderBy(asc(schema.departments.name), asc(E.fullName)))
      .filter((e) => !e.left || e.left >= days[0]!);
    const rows = emps.length ? await tx.select().from(R).where(and(inArray(R.employeeId, emps.map((e) => e.id)), gte(R.workDate, days[0]!), lte(R.workDate, days[6]!))) : [];
    const cells: Record<string, string> = {}, hours: Record<string, number> = {};
    const byId = new Map(shifts.map((x) => [x.id, x]));
    for (const r of rows) {
      cells[`${r.employeeId}:${r.workDate}`] = r.shiftId ?? "off";
      const sh = r.shiftId ? byId.get(r.shiftId) : null;
      if (sh) hours[r.employeeId] = (hours[r.employeeId] ?? 0) + shiftHours(sh);
    }
    return { start: s, days, editable: manage && !ctx.support, shifts, employees: emps.map(({ left: _l, ...e }) => e), cells, hours };
  });
}

/** Save a week. `cells` maps `employeeId:date` to a shift id, "off", or "" (no entry: office hours). */
export async function saveRosterWeek(ctx: OrgContext, start: string, cells: Record<string, string>) {
  requireFeature(ctx, "attendance"); requireWrite(ctx, "attendance.manage");
  const s = weekStart(parse(z.iso.date(), start));
  const days = new Set(Array.from({ length: 7 }, (_, i) => addDays(s, i)));
  const entries = Object.entries(cells).map(([k, v]) => { const [e, d] = k.split(":"); return { e: e!, d: d!, v: v.trim() }; });
  if (entries.length > 7 * 1000) throw new ValidationError("Too many cells.");
  for (const x of entries) {
    if (!days.has(x.d) || !uuid.safeParse(x.e).success) throw new ValidationError("The roster form is out of date. Reload the page.");
    if (x.v && x.v !== "off" && !uuid.safeParse(x.v).success) throw new ValidationError("Unknown shift.");
  }
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const shiftIds = new Set((await tx.select({ id: SH.id }).from(SH).where(eq(SH.active, true))).map((x) => x.id));
    const empIds = [...new Set(entries.map((x) => x.e))];
    const emps = empIds.length ? await tx.select({ id: E.id, memberId: E.memberId }).from(E).where(inArray(E.id, empIds)) : [];
    if (emps.length !== empIds.length) throw new NotFoundError("Employee not found.");
    const before = empIds.length ? await tx.select().from(R).where(and(inArray(R.employeeId, empIds), gte(R.workDate, s), lte(R.workDate, addDays(s, 6)))) : [];
    const cur = new Map(before.map((r) => [`${r.employeeId}:${r.workDate}`, r.shiftId ?? "off"]));
    const changedEmps = new Set<string>(); let changes = 0;
    for (const x of entries) {
      const k = `${x.e}:${x.d}`, old = cur.get(k) ?? "";
      if (old === x.v) continue;
      if (x.v && x.v !== "off" && !shiftIds.has(x.v)) throw new ConflictError("That shift has been retired. Reload the page.");
      if (!x.v) await tx.delete(R).where(and(eq(R.employeeId, x.e), eq(R.workDate, x.d)));
      else await tx.insert(R).values({ orgId: ctx.org.id, employeeId: x.e, workDate: x.d, shiftId: x.v === "off" ? null : x.v, updatedBy: ctx.user.id })
        .onConflictDoUpdate({ target: [R.orgId, R.employeeId, R.workDate], set: { shiftId: x.v === "off" ? null : x.v, updatedBy: ctx.user.id, updatedAt: new Date() } });
      changedEmps.add(x.e); changes++;
    }
    if (changes) {
      await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "roster.saved", subjectType: "organisation", subjectId: ctx.org.id, after: { week: s, changes, employees: changedEmps.size }, ...ctx.request });
      const members = emps.filter((e) => changedEmps.has(e.id) && e.memberId && e.memberId !== ctx.memberId).map((e) => e.memberId!);
      if (members.length) await notifyMembers(tx, ctx.org.id, members, { type: "roster.changed", title: "Your roster has changed", body: `Week starting ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${s}T00:00:00Z`))}. Check your shifts.`, link: `/o/${ctx.org.slug}/attendance?tab=roster&week=${s}` });
    }
    return changes;
  });
}

/** Copy last week's roster into this week for people who have nothing rostered yet. */
export async function copyPreviousWeek(ctx: OrgContext, start: string) {
  requireFeature(ctx, "attendance"); requireWrite(ctx, "attendance.manage");
  const s = weekStart(parse(z.iso.date(), start)), prev = addDays(s, -7);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const last = await tx.select().from(R).where(and(gte(R.workDate, prev), lte(R.workDate, addDays(prev, 6))));
    if (!last.length) throw new ValidationError("Last week has no roster to copy.");
    const already = new Set((await tx.select({ e: R.employeeId }).from(R).where(and(gte(R.workDate, s), lte(R.workDate, addDays(s, 6))))).map((r) => r.e));
    const active = new Set((await tx.select({ id: E.id, left: E.terminationDate }).from(E)).filter((e) => !e.left || e.left >= s).map((e) => e.id));
    const copy = last.filter((r) => !already.has(r.employeeId) && active.has(r.employeeId));
    if (!copy.length) throw new ValidationError("Everyone already has shifts this week.");
    await tx.insert(R).values(copy.map((r) => ({ orgId: ctx.org.id, employeeId: r.employeeId, workDate: addDays(r.workDate, 7), shiftId: r.shiftId, updatedBy: ctx.user.id }))).onConflictDoNothing();
    await audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "roster.copied", subjectType: "organisation", subjectId: ctx.org.id, after: { from: prev, to: s, entries: copy.length }, ...ctx.request });
    return copy.length;
  });
}

/** The signed-in employee's next days. */
export async function myRoster(ctx: OrgContext, days = 14) {
  requireFeature(ctx, "attendance");
  if (!ctx.memberId) return null;
  const from = todayIn(ctx.org.timeZone), to = addDays(from, days - 1);
  return withTenant(ctx.org.id, ctx.user.id, async (tx) => {
    const [me] = await tx.select({ id: E.id }).from(E).where(eq(E.memberId, ctx.memberId!));
    if (!me) return null;
    const rows = await tx.select({ d: R.workDate, s: SH }).from(R).leftJoin(SH, eq(SH.id, R.shiftId)).where(and(eq(R.employeeId, me.id), gte(R.workDate, from), lte(R.workDate, to))).orderBy(asc(R.workDate));
    return rows.map((r) => ({ date: r.d, shift: r.s ? { code: r.s.code, name: r.s.name, start: r.s.startTime.slice(0, 5), end: r.s.endTime.slice(0, 5), color: r.s.color } : null }));
  });
}

export function assertCanSeeRoster(ctx: OrgContext) { if (!ctx.memberId && !can(ctx, "attendance.manage")) throw new ForbiddenError(); }

/** The week's roster as a landscape PDF on the letterhead, for the staff notice board. */
export async function rosterPdf(ctx: OrgContext, start: string, departmentId?: string) {
  const { letterheadDoc, table, GREY } = await import("@/modules/documents/letterhead");
  const w = await rosterWeek(ctx, start, departmentId);
  const byId = new Map(w.shifts.map((x) => [x.id, x]));
  const label = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const s = await letterheadDoc(ctx, { title: `Roster ${w.start}`, landscape: true });
  s.text(`DUTY ROSTER · week of ${label(w.start)} ${w.start.slice(0, 4)}`, s.M, 12, s.bold); s.y -= 20;
  const cell = (e: string, d: string) => { const v = w.cells[`${e}:${d}`]; const sh = v && v !== "off" ? byId.get(v) : null; return sh ? `${sh.code} ${sh.startTime.slice(0, 5)}-${sh.endTime.slice(0, 5)}` : v === "off" ? "OFF" : ""; };
  table(s, [
    { h: "Employee", w: 150, v: (i) => w.employees[i]!.name },
    { h: "Department", w: 90, v: (i) => w.employees[i]!.department ?? "" },
    ...w.days.map((d) => ({ h: label(d), w: 72, v: (i: number) => cell(w.employees[i]!.id, d) })),
    { h: "Hours", w: 40, right: true, v: (i: number) => (w.hours[w.employees[i]!.id] ?? 0).toFixed(1) },
  ], w.employees.length, 7.5);
  s.y -= 10;
  s.text(w.shifts.filter((x) => x.active).map((x) => `${x.code} = ${x.name} ${x.startTime.slice(0, 5)}-${x.endTime.slice(0, 5)}`).join("   ·   "), s.M, 8, s.font, GREY);
  await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "roster.printed", subjectType: "organisation", subjectId: ctx.org.id, after: { week: w.start }, ...ctx.request }));
  return { bytes: await s.doc.save(), filename: `roster-${w.start}.pdf` };
}
