"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { checkIn, checkOut, setAttendance } from "@/modules/attendance/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => { revalidatePath(`/o/${slug}/attendance`); revalidatePath(`/o/${slug}`); };
export async function checkInAction(slug: string): Promise<ActionResult> {
  return act(async () => { const r = await checkIn(await loadOrgContext(slug)); rv(slug); return `Checked in at ${r.time}${r.status === "late" ? " (late)" : ""}.`; });
}
export async function checkOutAction(slug: string): Promise<ActionResult> {
  return act(async () => { const r = await checkOut(await loadOrgContext(slug)); rv(slug); return `Checked out at ${r.time}.`; });
}
export async function setAttendanceAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await setAttendance(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Attendance saved."; });
}
