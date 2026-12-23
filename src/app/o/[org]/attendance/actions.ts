"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { addOfficeNetwork, checkIn, checkOut, removeOfficeNetwork, renewPrintedQr, saveCheckinRules, setAttendance } from "@/modules/attendance/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => { revalidatePath(`/o/${slug}/attendance`); revalidatePath(`/o/${slug}`); };
export async function checkInAction(slug: string, code?: string | null): Promise<ActionResult> {
  return act(async () => { const r = await checkIn(await loadOrgContext(slug), code); rv(slug); return `Checked in · ${r.time}${r.status === "late" ? " (late)" : ""}`; });
}
export async function checkOutAction(slug: string, code?: string | null): Promise<ActionResult> {
  return act(async () => { const r = await checkOut(await loadOrgContext(slug), code); rv(slug); return `Checked out · ${r.time}`; });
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
