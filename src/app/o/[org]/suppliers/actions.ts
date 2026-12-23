"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { rateSupplier } from "@/modules/suppliers/performance";
import { revealBankDetails, saveSupplier, setBankDetails, setSupplierStatus } from "@/modules/suppliers/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}/suppliers`, "layout");
export async function saveSupplierAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  let created = "";
  const r = await act(async () => { const sid = await saveSupplier(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); if (!id) created = sid; return "Supplier saved."; });
  if (created) redirect(`/o/${slug}/suppliers/${created}`);
  return r;
}
export async function bankAction(slug: string, id: string, _p: ActionResult, fd: FormData) { return act(async () => { await setBankDetails(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Bank details saved (encrypted)."; }); }
export async function statusAction(slug: string, id: string, status: "active" | "inactive" | "blocked", _p: ActionResult, fd: FormData) {
  return act(async () => { await setSupplierStatus(await loadOrgContext(slug), id, status, String(fd.get("reason") ?? "")); rv(slug); return "Status changed."; });
}
export async function revealAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const b = await revealBankDetails(await loadOrgContext(slug), id);
    if (!b) return { ok: true, message: "No bank details recorded." };
    return { ok: true, message: "Shown below. This view was recorded in the audit log.", data: { bankName: b.bankName, accountName: b.accountName, accountNumber: b.accountNumber, swift: b.swift ?? "" } };
  });
}
export async function rateSupplierAction(slug: string, target: { poId?: string; requestId?: string }, _p: ActionResult, fd: FormData) {
  return act(async () => {
    await rateSupplier(await loadOrgContext(slug), target, formToObject(fd));
    rv(slug);
    revalidatePath(target.poId ? `/o/${slug}/purchase-orders/${target.poId}` : `/o/${slug}/requests/${target.requestId}`);
    return "Thank you. Your rating was saved.";
  });
}
