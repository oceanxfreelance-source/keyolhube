// Leave day counting. Pure. The Maldives working week runs Sunday to Thursday, so Friday and
// Saturday are not counted, and neither are the organisation's public holidays.

export const WEEKEND = [5, 6]; // getUTCDay(): 5 = Friday, 6 = Saturday

const parse = (d: string) => new Date(`${d}T00:00:00Z`);
export const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Working days from start to end inclusive. Half a day when halfDay is set and the leave is one day. */
export function countLeaveDays(start: string, end: string, holidays: Iterable<string> = [], halfDay = false): number {
  const s = parse(start), e = parse(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
  const off = new Set(holidays);
  let n = 0;
  for (const d = new Date(s); d <= e; d.setUTCDate(d.getUTCDate() + 1)) {
    if (WEEKEND.includes(d.getUTCDay()) || off.has(iso(d))) continue;
    n++;
  }
  return halfDay && start === end && n === 1 ? 0.5 : n;
}

/** Whole months of service from join date to a date. */
export function serviceMonths(joinDate: string, on: string): number {
  const j = parse(joinDate), o = parse(on);
  let m = (o.getUTCFullYear() - j.getUTCFullYear()) * 12 + (o.getUTCMonth() - j.getUTCMonth());
  if (o.getUTCDate() < j.getUTCDate()) m--;
  return Math.max(0, m);
}

/** Days until a date (negative when past). */
export function daysUntil(date: string, today: string): number {
  return Math.round((parse(date).getTime() - parse(today).getTime()) / 86400000);
}
