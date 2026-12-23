"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { addHoliday, cancelLeave, decideLeave, removeHoliday, requestLeave, saveLeaveType } from "@/modules/hr/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => { revalidatePath(`/o/${slug}/leave`); revalidatePath(`/o/${slug}/employees`, "layout"); revalidatePath(`/o/${slug}`); };
export async function requestLeaveAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await requestLeave(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Leave requested. Your manager has been asked to approve it."; });
}
export async function decideLeaveAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await decideLeave(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Decision saved."; });
}
export async function cancelLeaveAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await cancelLeave(await loadOrgContext(slug), id, "Cancelled"); rv(slug); return "Leave cancelled."; });
}
export async function leaveTypeAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveLeaveType(await loadOrgContext(slug), id, formToObject(fd)); revalidatePath(`/o/${slug}/settings/leave`); rv(slug); return "Leave type saved."; });
}
export async function holidayAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await addHoliday(await loadOrgContext(slug), formToObject(fd)); revalidatePath(`/o/${slug}/settings/leave`); rv(slug); return "Holiday added."; });
}
export async function removeHolidayAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await removeHoliday(await loadOrgContext(slug), id); revalidatePath(`/o/${slug}/settings/leave`); return "Holiday removed."; });
}
