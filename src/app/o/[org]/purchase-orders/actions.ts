"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { ValidationError } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { cancelPo, closePo, createPo, decidePo, draftFromRequest, issuePo, recordReceipt, submitPo, updatePo } from "@/modules/orders/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}`, "layout");
const payload = (fd: FormData) => { try { return JSON.parse(String(fd.get("payload") ?? "{}")); } catch { throw new ValidationError("The form could not be read."); } };

export async function draftPoAction(slug: string, requestId: string) {
  let to = "";
  const r = await act(async () => { const id = await draftFromRequest(await loadOrgContext(slug), requestId); rv(slug); to = `/o/${slug}/purchase-orders/${id}`; });
  if (to) redirect(to);
  return r;
}
export async function savePoAction(slug: string, requestId: string, poId: string | null, _p: ActionResult, fd: FormData) {
  let to = "";
  const r = await act(async () => {
    const ctx = await loadOrgContext(slug);
    if (poId) { await updatePo(ctx, poId, payload(fd)); rv(slug); return "Purchase order saved."; }
    const id = await createPo(ctx, requestId, payload(fd)); rv(slug); to = `/o/${slug}/purchase-orders/${id}`;
  });
  if (to) redirect(to);
  return r;
}
export async function submitPoAction(slug: string, id: string) { return act(async () => { await submitPo(await loadOrgContext(slug), id); rv(slug); return "Sent for approval."; }); }
export async function decidePoAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const approve = fd.get("decision") === "approve"; await decidePo(await loadOrgContext(slug), id, approve, String(fd.get("comment") ?? "")); rv(slug); return approve ? "Approved." : "Sent back to draft."; });
}
export async function issuePoAction(slug: string, id: string) { return act(async () => { await issuePo(await loadOrgContext(slug), id); rv(slug); return "Issued."; }); }
export async function cancelPoAction(slug: string, id: string, _p: ActionResult, fd: FormData) { return act(async () => { await cancelPo(await loadOrgContext(slug), id, String(fd.get("reason") ?? "")); rv(slug); return "Cancelled."; }); }
export async function closePoAction(slug: string, id: string, _p: ActionResult, fd: FormData) { return act(async () => { await closePo(await loadOrgContext(slug), id, String(fd.get("reason") ?? "")); rv(slug); return "Closed."; }); }
export async function receiptAction(slug: string, target: { poId?: string; requestId?: string }, back: string, _p: ActionResult, fd: FormData) {
  let ok = false;
  const r = await act(async () => { await recordReceipt(await loadOrgContext(slug), target, payload(fd)); rv(slug); ok = true; });
  if (ok) redirect(back);
  return r;
}
