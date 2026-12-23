"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { addAllowance, adjustLeave, revealEmployeeBank, saveEmployee, setEmployeeBank, setEmployeeStatus, stopAllowance, addDeduction, stopDeduction, setEmployeeOvertime } from "@/modules/hr/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}/employees`, "layout");
export async function saveEmployeeAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  let created = "";
  const r = await act(async () => { const eid = await saveEmployee(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); if (!id) created = eid; return "Employee saved."; });
  if (created) redirect(`/o/${slug}/employees/${created}`);
  return r;
}
export async function employeeStatusAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await setEmployeeStatus(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Status updated."; });
}
export async function employeeBankAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await setEmployeeBank(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Bank details saved (encrypted)."; });
}
export async function revealEmployeeBankAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const b = await revealEmployeeBank(await loadOrgContext(slug), id);
    if (!b) return { ok: true, message: "No bank details recorded." };
    return { ok: true, message: "Shown below. This view was recorded in the audit log.", data: { bankName: b.bankName, accountName: b.accountName, accountNumber: b.accountNumber } };
  });
}
export async function allowanceAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await addAllowance(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Allowance added."; });
}
export async function stopAllowanceAction(slug: string, allowanceId: string): Promise<ActionResult> {
  return act(async () => { await stopAllowance(await loadOrgContext(slug), allowanceId); rv(slug); return "Allowance stopped."; });
}
export async function adjustLeaveAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await adjustLeave(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); revalidatePath(`/o/${slug}/leave`); return "Leave balance adjusted."; });
}

export async function deductionAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await addDeduction(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Recurring deduction added. It will appear on each payslip automatically."; });
}
export async function stopDeductionAction(slug: string, deductionId: string): Promise<ActionResult> {
  return act(async () => { await stopDeduction(await loadOrgContext(slug), deductionId); rv(slug); return "Deduction stopped."; });
}
export async function overtimeAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await setEmployeeOvertime(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Overtime arrangement saved. It applies from the next payroll calculation."; });
}
