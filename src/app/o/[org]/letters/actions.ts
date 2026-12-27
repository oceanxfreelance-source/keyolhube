"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { cancelLetterRequest, declineLetterRequest, issueLetterRequest, requestLetter } from "@/modules/hr/letter-requests";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => { revalidatePath(`/o/${slug}/letters`); revalidatePath(`/o/${slug}/me`); };
export async function requestLetterAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await requestLetter(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Sent to HR. You'll get a notification when your letter is ready."; });
}
export async function cancelLetterAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await cancelLetterRequest(await loadOrgContext(slug), id); rv(slug); return "Cancelled."; });
}
export async function issueLetterAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => {
    const f = fd.get("signed");
    await issueLetterRequest(await loadOrgContext(slug), id, { reference: fd.get("reference") ?? undefined, signed: f instanceof File && f.size ? f : null });
    rv(slug); return "Issued. They can download it in the app now.";
  });
}
export async function declineLetterAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await declineLetterRequest(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Declined. They have been told why."; });
}
