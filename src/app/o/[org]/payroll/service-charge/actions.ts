"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { approveServiceCharge, cancelServiceCharge, prepareServiceCharge } from "@/modules/payroll/service-charge";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}/payroll`, "layout");
export async function prepareScAction(slug: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async () => { await prepareServiceCharge(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Shares worked out. Check them, then ask someone to approve."; });
}
export async function approveScAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await approveServiceCharge(await loadOrgContext(slug), id); rv(slug); return "Approved. Staff have been told their share; it will be on this month's payslips."; });
}
export async function cancelScAction(slug: string, id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async () => { await cancelServiceCharge(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Cancelled."; });
}
