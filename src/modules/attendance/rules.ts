// Office hours and overtime rules. Pure, so they can be tested and shown to HR exactly.
//
// - Late: checking in more than `lateAfterMinutes` after the official start.
// - Early leave: checking out before the official end on a working day.
// - Overtime on a working day: time worked beyond `overtimeAfterHours`.
// - Overtime on a Friday, Saturday or public holiday: every minute worked. Friday and public holidays
//   are paid at the holiday rate; Saturday at the normal overtime rate.
// - Less than `overtimeMinMinutes` of overtime counts as none; the rest is rounded down to
//   `overtimeRoundMinutes` (15 minutes by default), so 1 h 50 min becomes 1.75 h.
import { WEEKEND } from "@/modules/hr/days";

export type HoursRules = { workStart: string; workEnd: string; lateAfterMinutes: number; overtimeAfterHours: string | number; overtimeMinMinutes: number; overtimeRoundMinutes: number };
export const DEFAULT_HOURS: HoursRules = { workStart: "08:00", workEnd: "14:00", lateAfterMinutes: 15, overtimeAfterHours: 6, overtimeMinMinutes: 30, overtimeRoundMinutes: 15 };

export const toMinutes = (t: string) => { const [h, m] = t.split(":"); return Number(h) * 60 + Number(m); };
export const hhmm = (mins: number) => `${Math.floor(mins / 60)}h${mins % 60 ? ` ${String(mins % 60).padStart(2, "0")}m` : ""}`;

export type DayFigures = { workedMinutes: number; lateMinutes: number; earlyLeaveMinutes: number; overtimeHours: string; holiday: boolean; offDay: boolean; late: boolean; overnight: boolean };

/** A rostered day: a shift (start and end, end before start = past midnight) or "off". */
export type RosterDay = { start: string; end: string; breakMinutes: number } | "off" | null | undefined;
export const isOvernight = (r: RosterDay) => !!r && r !== "off" && toMinutes(r.end) <= toMinutes(r.start);

// On a rostered shift: late and early leave are measured against the shift, and overtime is time
// worked beyond the shift's length. A rostered off day is the employee's rest day (paid like a
// Friday). Without a roster entry, the office hours and the Friday/Saturday weekend apply.
export function dayFigures(date: string, checkIn: string | null, checkOut: string | null, rules: HoursRules, isPublicHoliday = false, roster?: RosterDay): DayFigures {
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
  const shift = roster && roster !== "off" ? roster : null;
  const offDay = roster === "off" || isPublicHoliday || (!roster && WEEKEND.includes(wd));
  const holiday = isPublicHoliday || roster === "off" || (!roster && wd === 5);
  const overnight = isOvernight(roster);
  const start = toMinutes(shift ? shift.start : rules.workStart);
  const end = toMinutes(shift ? shift.end : rules.workEnd) + (overnight ? 1440 : 0);
  const inM = checkIn ? toMinutes(checkIn) : null;
  let outM = checkOut ? toMinutes(checkOut) : null;
  if (outM != null && inM != null && outM < inM && overnight) outM += 1440;
  const lateMinutes = !offDay && inM != null ? Math.max(0, inM - start) : 0;
  const late = lateMinutes > rules.lateAfterMinutes;
  const earlyLeaveMinutes = !offDay && outM != null ? Math.max(0, end - outM) : 0;
  const workedMinutes = inM != null && outM != null && outM > inM ? outM - inM : 0;
  const normal = shift ? end - start : Math.round(Number(rules.overtimeAfterHours) * 60);
  let ot = offDay ? workedMinutes : Math.max(0, workedMinutes - normal);
  if (ot < rules.overtimeMinMinutes) ot = 0;
  const step = Math.max(1, rules.overtimeRoundMinutes);
  ot = Math.floor(ot / step) * step;
  return { workedMinutes: shift && workedMinutes ? Math.max(0, workedMinutes - (offDay ? 0 : shift.breakMinutes)) : workedMinutes, lateMinutes: late ? lateMinutes : 0, earlyLeaveMinutes, overtimeHours: (ot / 60).toFixed(2), holiday, offDay, late, overnight };
}
