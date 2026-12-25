"use client";
import { useMemo, useState, useTransition } from "react";
import type { ActionResult } from "@/ui/forms";
import { SHIFT_CLASS } from "@/modules/attendance/shift-colors";

type Shift = { id: string; code: string; name: string; startTime: string; endTime: string; breakMinutes: number; color: string; active: boolean };
type Emp = { id: string; name: string; no: string; department: string | null; jobTitle: string | null };
const hours = (s: Shift) => { const t = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)); let m = t(s.endTime) - t(s.startTime); if (m <= 0) m += 1440; return (m - s.breakMinutes) / 60; };

export function RosterGrid({ days, employees, shifts, cells, editable, save, today }: {
  days: string[]; employees: Emp[]; shifts: Shift[]; cells: Record<string, string>; editable: boolean; today: string;
  save: (cells: Record<string, string>) => Promise<ActionResult>;
}) {
  const [val, setVal] = useState<Record<string, string>>(cells);
  const [msg, setMsg] = useState<ActionResult>(null);
  const [pending, start] = useTransition();
  const byId = useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);
  const changed = Object.keys({ ...cells, ...val }).filter((k) => (cells[k] ?? "") !== (val[k] ?? ""));
  const active = shifts.filter((s) => s.active);
  const dayLabel = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const total = (e: string) => days.reduce((t, d) => { const s = byId.get(val[`${e}:${d}`] ?? ""); return t + (s ? hours(s) : 0); }, 0);
  const coverage = (d: string, sid: string) => employees.filter((e) => val[`${e.id}:${d}`] === sid).length;
  let dept: string | null | undefined;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="table min-w-[860px]">
          <thead><tr><th className="sticky left-0 bg-surface z-10 min-w-[180px]">Employee</th>{days.map((d) => <th key={d} className={`text-center ${d === today ? "text-accent" : ""}`}>{dayLabel(d)}</th>)}<th className="text-right">Hours</th></tr></thead>
          <tbody>
            {employees.map((e) => {
              const head = e.department !== dept ? (dept = e.department, <tr key={`d-${e.id}`}><td colSpan={days.length + 2} className="bg-surface-2 text-[11.5px] font-semibold uppercase tracking-wide text-ink-3 py-1.5">{e.department ?? "No department"}</td></tr>) : null;
              return [head, (
                <tr key={e.id}>
                  <td className="sticky left-0 bg-surface z-10"><div className="font-medium text-[13.5px]">{e.name}</div><div className="text-[11.5px] text-ink-3">{e.jobTitle ?? e.no}</div></td>
                  {days.map((d) => {
                    const k = `${e.id}:${d}`, v = val[k] ?? "", s = byId.get(v);
                    const cls = s ? SHIFT_CLASS[s.color] : v === "off" ? "bg-surface-2 text-ink-3" : "text-ink-3";
                    return (
                      <td key={d} className="p-1 text-center">
                        {editable ? (
                          <select aria-label={`${e.name} ${d}`} value={v} onChange={(ev) => setVal({ ...val, [k]: ev.target.value })}
                            className={`w-full min-w-[64px] rounded-md border border-line px-1 py-1.5 text-[12.5px] font-semibold text-center ${cls} ${(cells[k] ?? "") !== v ? "ring-2 ring-accent" : ""}`}>
                            <option value="">—</option>
                            {active.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
                            {s && !s.active && <option value={s.id}>{s.code}</option>}
                            <option value="off">OFF</option>
                          </select>
                        ) : (
                          <span className={`inline-block w-full min-w-[56px] rounded-md px-1 py-1.5 text-[12.5px] font-semibold ${cls}`} title={s ? `${s.name} ${s.startTime.slice(0, 5)}–${s.endTime.slice(0, 5)}` : undefined}>
                            {s ? <>{s.code}<span className="block text-[10.5px] font-normal">{s.startTime.slice(0, 5)}–{s.endTime.slice(0, 5)}</span></> : v === "off" ? "OFF" : "—"}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  <td className="text-right num text-[13px]">{total(e.id) ? total(e.id).toFixed(1) : "—"}</td>
                </tr>
              )];
            })}
          </tbody>
          {active.length > 0 && employees.length > 1 && <tfoot>{active.map((s) => (
            <tr key={s.id} className="text-[12px] text-ink-3"><td className="sticky left-0 bg-surface"><span className={`rounded px-1.5 py-0.5 font-semibold ${SHIFT_CLASS[s.color]}`}>{s.code}</span> on duty</td>
              {days.map((d) => <td key={d} className="text-center num">{coverage(d, s.id) || "·"}</td>)}<td></td></tr>))}</tfoot>}
        </table>
      </div>
      {editable && (
        <div className="flex items-center gap-3 flex-wrap px-5 py-4 border-t border-line">
          <button className="btn btn-primary" disabled={pending || changed.length === 0} onClick={() => start(async () => {
            const out: Record<string, string> = {}; for (const k of changed) out[k] = val[k] ?? "";
            const r = await save(out); setMsg(r);
          })}>{pending ? "Saving…" : changed.length ? `Save ${changed.length} change${changed.length === 1 ? "" : "s"}` : "Saved"}</button>
          {changed.length > 0 && <button className="btn" disabled={pending} onClick={() => { setVal(cells); setMsg(null); }}>Undo changes</button>}
          {msg && <span className={`text-[13px] ${msg.ok ? "text-success" : "text-danger"}`}>{msg.message}</span>}
        </div>
      )}
    </div>
  );
}
