"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { addTask, completeExit, decideResignation, removeTask, resign, saveInterview, setTask, startExit, withdrawResignation } from "@/modules/hr/exits";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}`, "layout");
export async function resignAction(slug: string, _p: ActionResult, fd: FormData) {
  let id = "";
  const r = await act(async () => { id = await resign(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Sent to HR."; });
  if (r?.ok && id) redirect(`/o/${slug}/leaving/${id}`);
  return r;
}
export async function startExitAction(slug: string, employeeId: string, _p: ActionResult, fd: FormData) {
  let id = "";
  const r = await act(async () => { id = await startExit(await loadOrgContext(slug), employeeId, formToObject(fd)); rv(slug); return "Started."; });
  if (r?.ok && id) redirect(`/o/${slug}/leaving/${id}`);
  return r;
}
export async function decideResignationAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const o = formToObject(fd); await decideResignation(await loadOrgContext(slug), id, o); rv(slug); return o.decision === "accept" ? "Accepted. The clearance checklist has started." : "Declined. They have been told why."; });
}
export async function withdrawAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await withdrawResignation(await loadOrgContext(slug), id); rv(slug); return "Withdrawn."; });
}
export async function taskAction(slug: string, taskId: string, done: boolean): Promise<ActionResult> {
  return act(async () => { await setTask(await loadOrgContext(slug), taskId, { done: done ? "1" : "0" }); rv(slug); return done ? "Done." : "Re-opened."; });
}
export async function addTaskAction(slug: string, exitId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await addTask(await loadOrgContext(slug), exitId, formToObject(fd)); rv(slug); return "Added."; });
}
export async function removeTaskAction(slug: string, taskId: string): Promise<ActionResult> {
  return act(async () => { await removeTask(await loadOrgContext(slug), taskId); rv(slug); return "Removed."; });
}
export async function interviewAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveInterview(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Thank you. Your answers have been sent to HR."; });
}
export async function completeAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => { await completeExit(await loadOrgContext(slug), id); rv(slug); return "Completed. They are recorded as left, and their certificate is ready."; });
}
