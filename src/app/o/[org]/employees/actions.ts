"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { safeMessage, ValidationError } from "@/lib/errors";
import { commitImport, previewImport, type ImportPreview } from "@/modules/hr/import";
import { uploadEmployeePhoto } from "@/modules/files/service";
import { loadOrgContext } from "@/modules/access/context";
import { addAllowance, adjustLeave, revealEmployeeBank, saveEmployee, setEmployeeBank, setEmployeeStatus, stopAllowance, addDeduction, stopDeduction, setEmployeeOvertime, setSupervisorRole } from "@/modules/hr/service";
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
export async function employeePhotoAction(slug: string, id: string, remove: boolean, fd: FormData | null): Promise<ActionResult> {
  return act(async () => {
    const f = fd?.get("photo");
    if (!remove && !(f instanceof File && f.size)) throw new ValidationError("Choose a photo.");
    await uploadEmployeePhoto(await loadOrgContext(slug), id, remove ? null : (f as File)); rv(slug);
    return remove ? "Photo removed." : "Photo updated.";
  });
}
export async function supervisorAction(slug: string, id: string, on: boolean): Promise<ActionResult> {
  return act(async () => { await setSupervisorRole(await loadOrgContext(slug), id, on); rv(slug); revalidatePath(`/o/${slug}/leave`); return on ? "They are now a supervisor." : "Supervisor role removed."; });
}

async function fileBytes(fd: FormData) {
  const f = fd.get("file");
  if (!(f instanceof File) || !f.size) throw new ValidationError("Choose an Excel or CSV file.");
  if (f.size > 5 * 1048576) throw new ValidationError("The file is too large (maximum 5 MB).");
  return Buffer.from(await f.arrayBuffer());
}
export async function previewImportAction(slug: string, fd: FormData): Promise<{ ok: true; preview: ImportPreview } | { ok: false; message: string }> {
  try { return { ok: true, preview: await previewImport(await loadOrgContext(slug), await fileBytes(fd)) }; }
  catch (e) { return { ok: false, message: safeMessage(e) }; }
}
export async function commitImportAction(slug: string, fd: FormData): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await commitImport(await loadOrgContext(slug), await fileBytes(fd)); rv(slug); revalidatePath(`/o/${slug}/departments`);
    return { ok: true, message: `Imported ${r.imported} employee${r.imported === 1 ? "" : "s"}${r.departments ? ` and created ${r.departments} department${r.departments === 1 ? "" : "s"}` : ""}.` };
  } catch (e) { return { ok: false, message: safeMessage(e) }; }
}
