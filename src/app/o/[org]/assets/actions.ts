"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { fmt } from "@/lib/money";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { disposeAsset, logAssetEvent, registerAsset, setAssetStatus, transferAsset, updateAsset } from "@/modules/assets/service";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}/assets`, "layout");
export async function registerAssetAction(slug: string, _p: ActionResult, fd: FormData) {
  let id = "";
  const r = await act(async () => { id = await registerAsset(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Asset registered."; });
  if (id) redirect(`/o/${slug}/assets/${id}`);
  return r;
}
export async function updateAssetAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await updateAsset(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Asset updated."; });
}
export async function transferAssetAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await transferAsset(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Move recorded."; });
}
export async function assetStatusAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await setAssetStatus(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Status changed."; });
}
export async function assetLogAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await logAssetEvent(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Added to the history."; });
}
export async function disposeAssetAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => {
    const ctx = await loadOrgContext(slug);
    const r = await disposeAsset(ctx, id, formToObject(fd)); rv(slug);
    const g = Number(r.gainLoss);
    return `Disposal recorded. Net book value was ${fmt(r.netBookValue, ctx.org.baseCurrency)}; ${g === 0 ? "no gain or loss" : g > 0 ? `gain of ${fmt(r.gainLoss, ctx.org.baseCurrency)}` : `loss of ${fmt(r.gainLoss.replace("-", ""), ctx.org.baseCurrency)}`}.`;
  });
}
