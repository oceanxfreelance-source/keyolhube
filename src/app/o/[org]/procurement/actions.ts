"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { ValidationError } from "@/lib/errors";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import type { CouncilStage } from "@/db/schema";
import { addQuotation, addReference, cancelRfq, createRfq, inviteSuppliers, removeReference, selectQuotation, setCouncilStage, withdrawQuotation } from "@/modules/procurement/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}`, "layout");
const arr = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []);
export async function createRfqAction(slug: string, requestId: string, _p: ActionResult, fd: FormData) {
  let to = "";
  const o = formToObject(fd);
  const r = await act(async () => { const id = await createRfq(await loadOrgContext(slug), requestId, { ...o, supplierIds: arr(o.supplierIds) }); rv(slug); to = `/o/${slug}/procurement/rfq/${id}`; });
  if (to) redirect(to);
  return r;
}
export async function inviteAction(slug: string, rfqId: string, _p: ActionResult, fd: FormData) { return act(async () => { await inviteSuppliers(await loadOrgContext(slug), rfqId, arr(formToObject(fd).supplierIds) as string[]); rv(slug); return "Suppliers added."; }); }
export async function quotationAction(slug: string, rfqId: string, _p: ActionResult, fd: FormData) {
  return act(async () => {
    let data: unknown;
    try { data = JSON.parse(String(fd.get("payload") ?? "{}")); } catch { throw new ValidationError("The form could not be read."); }
    await addQuotation(await loadOrgContext(slug), rfqId, data); rv(slug); return "Quotation recorded.";
  });
}
export async function withdrawAction(slug: string, id: string, _p: ActionResult, fd: FormData) { return act(async () => { await withdrawQuotation(await loadOrgContext(slug), id, String(fd.get("reason") ?? "")); rv(slug); return "Quotation removed."; }); }
export async function selectAction(slug: string, rfqId: string, _p: ActionResult, fd: FormData) { return act(async () => { await selectQuotation(await loadOrgContext(slug), rfqId, formToObject(fd)); rv(slug); return "Selection recorded."; }); }
export async function cancelRfqAction(slug: string, rfqId: string, _p: ActionResult, fd: FormData) { return act(async () => { await cancelRfq(await loadOrgContext(slug), rfqId, String(fd.get("reason") ?? "")); rv(slug); return "RFQ cancelled."; }); }
export async function referenceAction(slug: string, requestId: string, _p: ActionResult, fd: FormData) { return act(async () => { await addReference(await loadOrgContext(slug), requestId, formToObject(fd)); rv(slug); return "Reference recorded."; }); }
export async function removeReferenceAction(slug: string, id: string, _p: ActionResult, fd: FormData) { return act(async () => { await removeReference(await loadOrgContext(slug), id, String(fd.get("reason") ?? "")); rv(slug); return "Reference removed."; }); }
export async function stageAction(slug: string, requestId: string, _p: ActionResult, fd: FormData) { return act(async () => { await setCouncilStage(await loadOrgContext(slug), requestId, String(fd.get("stage")) as CouncilStage, String(fd.get("note") ?? "")); rv(slug); return "Stage updated."; }); }
