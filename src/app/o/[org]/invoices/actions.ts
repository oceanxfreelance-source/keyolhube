"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { ValidationError } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { cancelInvoice, decideInvoice, enterInvoice, recordPayment, rematch, voidPayment } from "@/modules/invoices/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}`, "layout");
const payload = (fd: FormData) => { try { return JSON.parse(String(fd.get("payload") ?? "{}")); } catch { throw new ValidationError("The form could not be read."); } };
const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v)]));

export async function enterInvoiceAction(slug: string, _p: ActionResult, fd: FormData) {
  let to = "";
  const r = await act(async () => { const id = await enterInvoice(await loadOrgContext(slug), payload(fd)); rv(slug); to = `/o/${slug}/invoices/${id}`; });
  if (to) redirect(to);
  return r;
}
export async function decideInvoiceAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const f = form(fd); await decideInvoice(await loadOrgContext(slug), id, f); rv(slug); return f.decision === "approve" ? "Approved for payment." : "Rejected."; });
}
export async function rematchAction(slug: string, id: string) { return act(async () => { await rematch(await loadOrgContext(slug), id); rv(slug); return "Match checked again."; }); }
export async function cancelInvoiceAction(slug: string, id: string, _p: ActionResult, fd: FormData) { return act(async () => { await cancelInvoice(await loadOrgContext(slug), id, String(fd.get("reason") ?? "")); rv(slug); return "Cancelled."; }); }
export async function paymentAction(slug: string, invoiceId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await recordPayment(await loadOrgContext(slug), invoiceId, form(fd)); rv(slug); return "Payment recorded."; });
}
export async function voidPaymentAction(slug: string, paymentId: string, _p: ActionResult, fd: FormData) { return act(async () => { await voidPayment(await loadOrgContext(slug), paymentId, String(fd.get("reason") ?? "")); rv(slug); return "Payment voided."; }); }
