"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { ValidationError } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { cancelRequest, createDelegation, createRequest, decide, deleteWorkflow, moveRequest, revokeDelegation, saveWorkflow, submitRequest, updateRequest } from "@/modules/requests/service";
import type { ActionResult } from "@/ui/forms";

function payload(fd: FormData): unknown {
  try { return JSON.parse(String(fd.get("payload") ?? "{}")); } catch { throw new ValidationError("The form could not be read. Please try again."); }
}
const rv = (slug: string) => { revalidatePath(`/o/${slug}`, "layout"); };

export async function saveRequestAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  let target = "";
  const r = await act(async () => {
    const ctx = await loadOrgContext(slug);
    const data = payload(fd);
    const rid = id ?? await createRequest(ctx, data);
    if (id) await updateRequest(ctx, id, data);
    if (fd.get("intent") === "submit") await submitRequest(ctx, rid);
    rv(slug);
    target = `/o/${slug}/requests/${rid}`;
  });
  if (r?.ok && target) redirect(target);
  return r;
}
export async function submitAction(slug: string, id: string) { return act(async () => { await submitRequest(await loadOrgContext(slug), id); rv(slug); return "Submitted for approval."; }); }
export async function decideAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await decide(await loadOrgContext(slug), id, { decision: fd.get("decision"), comment: fd.get("comment") ?? "" }); rv(slug); return "Decision recorded."; });
}
export async function cancelAction(slug: string, id: string, _p: ActionResult, fd: FormData) { return act(async () => { await cancelRequest(await loadOrgContext(slug), id, String(fd.get("reason") ?? "")); rv(slug); return "Request cancelled."; }); }
export async function moveAction(slug: string, id: string, to: "in_procurement" | "completed") { return act(async () => { await moveRequest(await loadOrgContext(slug), id, to); rv(slug); return "Updated."; }); }
export async function saveWorkflowAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveWorkflow(await loadOrgContext(slug), id, payload(fd)); rv(slug); return id ? "Workflow updated." : "Workflow created."; });
}
export async function deleteWorkflowAction(slug: string, id: string) { return act(async () => { const r = await deleteWorkflow(await loadOrgContext(slug), id); rv(slug); return r === "deleted" ? "Workflow deleted." : "Workflow is in use, so it was deactivated."; }); }
export async function delegationAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await createDelegation(await loadOrgContext(slug), Object.fromEntries(fd)); rv(slug); return "Delegation saved."; });
}
export async function revokeDelegationAction(slug: string, id: string) { return act(async () => { await revokeDelegation(await loadOrgContext(slug), id); rv(slug); return "Delegation revoked."; }); }
