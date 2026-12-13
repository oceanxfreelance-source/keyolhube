"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import {
  convertQuote, createDoc, deleteDraft, draftCreditNote, issueDoc, recordReceipt, saveCustomer, saveProduct, saveTaxRate, saveTaxSettings,
  setCustomerActive, setQuoteStatus, updateDoc, voidDoc, voidReceipt,
} from "@/modules/sales/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => { revalidatePath(`/o/${slug}/sales`, "layout"); revalidatePath(`/o/${slug}/customers`, "layout"); };
const payload = (fd: FormData) => { try { return JSON.parse(String(fd.get("payload") ?? "{}")); } catch { return {}; } };

export async function saveDocAction(slug: string, kind: "quote" | "invoice", id: string | null, _p: ActionResult, fd: FormData) {
  let to = "";
  const r = await act(async () => {
    const ctx = await loadOrgContext(slug);
    if (id) { await updateDoc(ctx, id, payload(fd)); rv(slug); to = `/o/${slug}/sales/${id}`; return; }
    const nid = await createDoc(ctx, kind, payload(fd)); rv(slug); to = `/o/${slug}/sales/${nid}`;
  });
  if (to) redirect(to);
  return r;
}
export async function issueAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { const n = await issueDoc(await loadOrgContext(slug), id); rv(slug); return `Issued as ${n}.`; });
}
export async function deleteDraftAction(slug: string, id: string): Promise<ActionResult> {
  let kind = "";
  const r = await act(async () => { kind = await deleteDraft(await loadOrgContext(slug), id); rv(slug); });
  if (kind) redirect(`/o/${slug}/sales?tab=${kind === "quote" ? "quotes" : kind === "credit_note" ? "credit_notes" : "invoices"}`);
  return r;
}
export async function quoteStatusAction(slug: string, id: string, to: "sent" | "accepted" | "declined"): Promise<ActionResult> {
  return act(async () => { await setQuoteStatus(await loadOrgContext(slug), id, to); rv(slug); return `Quote marked ${to}.`; });
}
export async function convertAction(slug: string, id: string): Promise<ActionResult> {
  let to = "";
  const r = await act(async () => { const nid = await convertQuote(await loadOrgContext(slug), id, new Date().toISOString().slice(0, 10)); rv(slug); to = `/o/${slug}/sales/${nid}`; });
  if (to) redirect(to);
  return r;
}
export async function creditNoteAction(slug: string, invoiceId: string): Promise<ActionResult> {
  let to = "";
  const r = await act(async () => { const nid = await draftCreditNote(await loadOrgContext(slug), invoiceId); rv(slug); to = `/o/${slug}/sales/${nid}/edit`; });
  if (to) redirect(to);
  return r;
}
export async function voidAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await voidDoc(await loadOrgContext(slug), id, String(fd.get("reason") ?? "")); rv(slug); return "Voided."; });
}
export async function receiptAction(slug: string, invoiceId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await recordReceipt(await loadOrgContext(slug), invoiceId, formToObject(fd)); rv(slug); return "Receipt recorded."; });
}
export async function voidReceiptAction(slug: string, receiptId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await voidReceipt(await loadOrgContext(slug), receiptId, String(fd.get("reason") ?? "")); rv(slug); return "Receipt voided."; });
}
export async function saveCustomerAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  let created = "";
  const r = await act(async () => { const cid = await saveCustomer(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); if (!id) created = cid; return "Customer saved."; });
  if (created) redirect(`/o/${slug}/customers/${created}`);
  return r;
}
export async function customerActiveAction(slug: string, id: string, active: boolean): Promise<ActionResult> {
  return act(async () => { await setCustomerActive(await loadOrgContext(slug), id, active); rv(slug); return active ? "Customer reactivated." : "Customer deactivated."; });
}
export async function saveProductAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  let created = false;
  const r = await act(async () => { await saveProduct(await loadOrgContext(slug), id, formToObject(fd)); revalidatePath(`/o/${slug}/products`, "layout"); created = !id; return "Saved."; });
  if (created) redirect(`/o/${slug}/products`);
  return r;
}
export async function taxSettingsAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveTaxSettings(await loadOrgContext(slug), formToObject(fd)); revalidatePath(`/o/${slug}/settings/tax`); return "Tax settings saved."; });
}
export async function taxRateAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveTaxRate(await loadOrgContext(slug), id, formToObject(fd)); revalidatePath(`/o/${slug}/settings/tax`); return id ? "Rate updated." : "Rate added."; });
}
