"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { removeLetterheadImage, saveLetterhead, uploadLetterheadImage } from "@/modules/documents/letterhead";
import { removeDhivehiFont, saveDhivehiLetterSettings, uploadDhivehiFont } from "@/modules/hr/council-letter";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}/settings/letterhead`);
export async function letterheadAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveLetterhead(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Saved."; });
}
export async function letterheadImageAction(slug: string, kind: "header" | "footer", _p: ActionResult, fd: FormData) {
  return act(async () => { const f = fd.get("image"); await uploadLetterheadImage(await loadOrgContext(slug), kind, f instanceof File ? f : null); rv(slug); return kind === "header" ? "Letterhead uploaded." : "Footer uploaded."; });
}
export async function removeLetterheadImageAction(slug: string, kind: "header" | "footer"): Promise<ActionResult> {
  return act(async () => { await removeLetterheadImage(await loadOrgContext(slug), kind); rv(slug); return "Removed."; });
}

export async function dhivehiLetterAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveDhivehiLetterSettings(await loadOrgContext(slug), formToObject(fd)); rv(slug); return "Saved."; });
}
export async function dhivehiFontAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { const f = fd.get("font"); await uploadDhivehiFont(await loadOrgContext(slug), f instanceof File ? f : null); rv(slug); return "Font uploaded. Dhivehi letters now use it."; });
}
export async function removeDhivehiFontAction(slug: string): Promise<ActionResult> {
  return act(async () => { await removeDhivehiFont(await loadOrgContext(slug)); rv(slug); return "Removed. Letters use the built-in Thaana font."; });
}
