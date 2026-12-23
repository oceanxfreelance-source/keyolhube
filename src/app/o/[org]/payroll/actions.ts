"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { adjustPayslip, approveRun, cancelRun, createRun, markRunPaid, recalculateRun, saveAutoPrepare, savePayrollSettings } from "@/modules/payroll/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}/payroll`, "layout");
export async function createRunAction(slug: string, _p: ActionResult, fd: FormData) {
  let id = "";
  const r = await act(async () => { id = await createRun(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Payroll prepared."; });
  if (id) redirect(`/o/${slug}/payroll/${id}`);
  return r;
}
export async function recalcAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await recalculateRun(await loadOrgContext(slug), id); rv(slug); return "Recalculated from the latest employee, leave and attendance records."; });
}
export async function adjustAction(slug: string, payslipId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await adjustPayslip(await loadOrgContext(slug), payslipId, formToObject(fd)); rv(slug); return "Payslip updated."; });
}
export async function approveAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await approveRun(await loadOrgContext(slug), id); rv(slug); return "Payroll approved. Payslips are now visible to employees."; });
}
export async function paidAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await markRunPaid(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Marked as paid."; });
}
export async function cancelAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await cancelRun(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Payroll cancelled."; });
}
export async function payrollSettingsAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await savePayrollSettings(await loadOrgContext(slug), formToObject(fd)); revalidatePath(`/o/${slug}/settings/payroll`); return "Payroll settings saved."; });
}
export async function autoPrepareAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveAutoPrepare(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Saved."; });
}
