"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { adjustStock, issueStock, qtyText, receiveStock, saveStockItem, setStockItemActive } from "@/modules/stock/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}/stock`, "layout");
export async function saveStockItemAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  let created = "";
  const r = await act(async () => { const sid = await saveStockItem(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); if (!id) created = sid; return "Item saved."; });
  if (created) redirect(`/o/${slug}/stock/${created}`);
  return r;
}
export async function receiveStockAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const mv = await receiveStock(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return `Received. ${qtyText(mv.balanceAfter)} now on hand.`; });
}
export async function issueStockAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const mv = await issueStock(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return `Issued. ${qtyText(mv.balanceAfter)} left on hand.`; });
}
export async function adjustStockAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const mv = await adjustStock(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return `Adjusted. ${qtyText(mv.balanceAfter)} on hand.`; });
}
export async function stockActiveAction(slug: string, id: string, active: boolean): Promise<ActionResult> {
  return act(async () => { await setStockItemActive(await loadOrgContext(slug), id, active); rv(slug); return active ? "Item reactivated." : "Item deactivated."; });
}
