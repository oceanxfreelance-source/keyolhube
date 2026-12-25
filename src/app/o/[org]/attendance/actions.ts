"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { addOfficeNetwork, cancelAmendment, checkIn, checkOut, decideAmendment, removeOfficeNetwork, renewPrintedQr, requestAmendment, saveCheckinRules, saveOfficeHours, setAttendance, startScan } from "@/modules/attendance/service";
import { safeMessage } from "@/lib/errors";
import { addShiftTemplate, copyPreviousWeek, saveRosterWeek, saveShift, setShiftActive } from "@/modules/attendance/roster";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => { revalidatePath(`/o/${slug}/attendance`); revalidatePath(`/o/${slug}`); };
export async function checkInAction(slug: string, code?: string | null, pass?: string | null): Promise<ActionResult> {
  return act(async () => { const r = await checkIn(await loadOrgContext(slug), code, pass); rv(slug); return `Checked in · ${r.time}${r.status === "late" ? " (late)" : ""}`; });
}
export async function checkOutAction(slug: string, code?: string | null, pass?: string | null): Promise<ActionResult> {
  return act(async () => { const r = await checkOut(await loadOrgContext(slug), code, pass); rv(slug); return `Checked out · ${r.time}`; });
}
export async function setAttendanceAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await setAttendance(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Attendance saved."; });
}
const rs = (slug: string) => { revalidatePath(`/o/${slug}/settings/attendance`); rv(slug); };
export async function checkinRulesAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveCheckinRules(await loadOrgContext(slug), formToObject(fd)); rs(slug); return "Check-in rules saved."; });
}
export async function addNetworkAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await addOfficeNetwork(await loadOrgContext(slug), formToObject(fd)); rs(slug); return "Office network added."; });
}
export async function removeNetworkAction(slug: string, ip: string): Promise<ActionResult> {
  return act(async () => { await removeOfficeNetwork(await loadOrgContext(slug), ip); rs(slug); return "Removed."; });
}
export async function renewQrAction(slug: string): Promise<ActionResult> {
  return act(async () => { await renewPrintedQr(await loadOrgContext(slug)); rs(slug); return "New printed code made. Print it and replace the old poster."; });
}
export async function officeHoursAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveOfficeHours(await loadOrgContext(slug), formToObject(fd)); rs(slug); return "Office hours and overtime rules saved."; });
}
export async function requestAmendmentAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await requestAmendment(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Correction sent for approval."; });
}
export async function decideAmendmentAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const o = formToObject(fd); await decideAmendment(await loadOrgContext(slug), id, o); rv(slug); return o.decision === "approve" ? "Approved and applied." : "Rejected."; });
}
export async function cancelAmendmentAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await cancelAmendment(await loadOrgContext(slug), id); rv(slug); return "Cancelled."; });
}
export async function startScanAction(slug: string): Promise<{ ok: true; pass: string } | { ok: false; message: string }> {
  try { return { ok: true, pass: await startScan(await loadOrgContext(slug)) }; } catch (e) { return { ok: false, message: safeMessage(e) }; }
}

const rvRoster = (slug: string) => revalidatePath(`/o/${slug}/attendance`);
export async function saveRosterAction(slug: string, week: string, cells: Record<string, string>): Promise<ActionResult> {
  return act(async () => { const n = await saveRosterWeek(await loadOrgContext(slug), week, cells); rvRoster(slug); return n ? `Roster saved · ${n} change${n === 1 ? "" : "s"}. Staff have been notified.` : "No changes."; });
}
export async function copyWeekAction(slug: string, week: string): Promise<ActionResult> {
  return act(async () => { const n = await copyPreviousWeek(await loadOrgContext(slug), week); rvRoster(slug); return `Copied ${n} shifts from last week.`; });
}
export async function saveShiftAction(slug: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async () => { await saveShift(await loadOrgContext(slug), null, formToObject(fd)); rvRoster(slug); return "Shift added."; });
}
export async function shiftTemplateAction(slug: string, key: string): Promise<ActionResult> {
  return act(async () => { const n = await addShiftTemplate(await loadOrgContext(slug), key); rvRoster(slug); return n ? `Added ${n} shifts.` : "You already have these shifts."; });
}
export async function shiftActiveAction(slug: string, id: string, active: boolean): Promise<ActionResult> {
  return act(async () => { await setShiftActive(await loadOrgContext(slug), id, active); rvRoster(slug); return active ? "Shift restored." : "Shift retired."; });
}
