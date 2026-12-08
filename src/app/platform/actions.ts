"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { createSupportGrant, revokeSupportGrant, setFeatureOverride, setOrgStatus, setSubscription, updatePlan } from "@/modules/platform/service";
import type { ActionResult } from "@/ui/forms";

const arr = (fd: FormData, k: string) => fd.getAll(k).filter((v): v is string => typeof v === "string");

export async function statusAction(orgId: string, status: "active" | "suspended", _p: ActionResult, fd: FormData) {
  return act(async () => { await setOrgStatus(orgId, status, String(fd.get("reason") ?? "")); revalidatePath(`/platform`, "layout"); return status === "suspended" ? "Organisation suspended." : "Organisation activated."; });
}
export async function subscriptionAction(orgId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await setSubscription(orgId, formToObject(fd)); revalidatePath(`/platform`, "layout"); return "Subscription saved."; });
}
export async function overrideAction(orgId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await setFeatureOverride(orgId, formToObject(fd)); revalidatePath(`/platform/orgs/${orgId}`); return "Feature setting saved."; });
}
export async function grantAction(orgId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await createSupportGrant(orgId, formToObject(fd)); revalidatePath(`/platform/orgs/${orgId}`); return "Support access opened. It is visible in the organisation's audit log."; });
}
export async function revokeGrantAction(orgId: string, grantId: string) {
  return act(async () => { await revokeSupportGrant(orgId, grantId); revalidatePath(`/platform/orgs/${orgId}`); return "Support access closed."; });
}
export async function planAction(planId: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await updatePlan(planId, { name: fd.get("name"), maxUsers: fd.get("maxUsers") ?? "", active: fd.get("active"), features: arr(fd, "features") }); revalidatePath(`/platform/plans`); return "Plan saved."; });
}
