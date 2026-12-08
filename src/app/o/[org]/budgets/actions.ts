"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { createLine, createYear, decideAdjustment, decideTransfer, requestAdjustment, requestTransfer, saveActivityCode, saveProject, setLineStatus, setYearStatus, updateLine } from "@/modules/budgets/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => { revalidatePath(`/o/${slug}/budgets`, "layout"); };
export async function createYearAction(slug: string, _p: ActionResult, fd: FormData) { return act(async () => { await createYear(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Financial year created."; }); }
export async function yearStatusAction(slug: string, id: string, status: "planning" | "open" | "closed") { return act(async () => { await setYearStatus(await loadOrgContext(slug), id, status); rv(slug); return "Saved."; }); }
export async function createLineAction(slug: string, _p: ActionResult, fd: FormData) { return act(async () => { await createLine(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Budget line added."; }); }
export async function updateLineAction(slug: string, id: string, _p: ActionResult, fd: FormData) { return act(async () => { await updateLine(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Saved."; }); }
export async function lineStatusAction(slug: string, id: string, status: "open" | "frozen" | "closed", _p: ActionResult, fd: FormData) { return act(async () => { await setLineStatus(await loadOrgContext(slug), id, status, String(fd.get("reason") ?? "")); rv(slug); return "Status changed."; }); }
export async function adjustmentAction(slug: string, lineId: string, _p: ActionResult, fd: FormData) { return act(async () => { await requestAdjustment(await loadOrgContext(slug), lineId, formToObject(fd)); rv(slug); return "Change requested. Another person with budget approval rights must approve it."; }); }
export async function transferAction(slug: string, _p: ActionResult, fd: FormData) { return act(async () => { await requestTransfer(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Transfer requested. Another person with budget approval rights must approve it."; }); }
export async function decideAdjustmentAction(slug: string, id: string, approve: boolean) { return act(async () => { await decideAdjustment(await loadOrgContext(slug), id, approve); rv(slug); return approve ? "Approved." : "Rejected."; }); }
export async function decideTransferAction(slug: string, id: string, approve: boolean) { return act(async () => { await decideTransfer(await loadOrgContext(slug), id, approve); rv(slug); return approve ? "Approved." : "Rejected."; }); }
export async function saveCodeAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) { return act(async () => { await saveActivityCode(await loadOrgContext(slug), id, formToObject(fd)); revalidatePath(`/o/${slug}/activity-codes`); return id ? "Activity code updated." : "Activity code added."; }); }
export async function saveProjectAction(slug: string, id: string | null, _p: ActionResult, fd: FormData) { return act(async () => { await saveProject(await loadOrgContext(slug), id, formToObject(fd)); revalidatePath(`/o/${slug}/projects`); return id ? "Project updated." : "Project added."; }); }
