"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { removeLetterheadImage, saveLetterhead, uploadLetterheadImage } from "@/modules/documents/letterhead";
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
