"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { addSettlementLine, approveSettlement, cancelSettlement, markSettlementPaid, recalculateSettlement, removeSettlementLine, startSettlement } from "@/modules/hr/settlement";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string, emp: string) => { revalidatePath(`/o/${slug}/employees/${emp}`, "layout"); revalidatePath(`/o/${slug}/payroll`); revalidatePath(`/o/${slug}/employees`); };

export async function startSettlementAction(slug: string, emp: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async () => { await startSettlement(await loadOrgContext(slug), emp, formToObject(fd)); rv(slug, emp); return "Settlement prepared from the records."; });
}
export async function recalcSettlementAction(slug: string, emp: string, id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async () => { await recalculateSettlement(await loadOrgContext(slug), id, formToObject(fd)); rv(slug, emp); return "Recalculated."; });
}
export async function addLineAction(slug: string, emp: string, id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async () => { await addSettlementLine(await loadOrgContext(slug), id, formToObject(fd)); rv(slug, emp); return "Line added."; });
}
export async function removeLineAction(slug: string, emp: string, id: string, index: number): Promise<ActionResult> {
  return act(async () => { await removeSettlementLine(await loadOrgContext(slug), id, index); rv(slug, emp); return "Line removed."; });
}
export async function approveSettlementAction(slug: string, emp: string, id: string): Promise<ActionResult> {
  return act(async () => { await approveSettlement(await loadOrgContext(slug), id); rv(slug, emp); return "Settlement approved."; });
}
export async function paySettlementAction(slug: string, emp: string, id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async () => { await markSettlementPaid(await loadOrgContext(slug), id, formToObject(fd)); rv(slug, emp); return "Marked paid."; });
}
export async function cancelSettlementAction(slug: string, emp: string, id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  return act(async () => { await cancelSettlement(await loadOrgContext(slug), id, formToObject(fd)); rv(slug, emp); return "Settlement cancelled."; });
}
