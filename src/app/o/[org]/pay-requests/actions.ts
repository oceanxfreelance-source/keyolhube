"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { cancelPayRequest, claimOvertime, decideAdvance, decideOvertime, requestAdvance } from "@/modules/hr/pay-requests";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}`, "layout");
export async function claimOvertimeAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await claimOvertime(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Sent for approval. You'll get a notification when it is decided."; });
}
export async function requestAdvanceAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await requestAdvance(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Sent for approval. You'll get a notification when it is decided."; });
}
export async function decideOvertimeAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const o = formToObject(fd); await decideOvertime(await loadOrgContext(slug), id, o); rv(slug); return o.decision === "approve" ? "Approved. The hours are on their attendance and will be paid with payroll." : "Not approved. They have been told why."; });
}
export async function decideAdvanceAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const o = formToObject(fd); await decideAdvance(await loadOrgContext(slug), id, o); rv(slug); return o.decision === "approve" ? "Approved. Repayments will be deducted on the payslips." : "Not approved. They have been told why."; });
}
export async function cancelPayRequestAction(slug: string, kind: "overtime" | "advance", id: string): Promise<ActionResult> {
  return act(async () => { await cancelPayRequest(await loadOrgContext(slug), kind, id); rv(slug); return "Cancelled."; });
}
