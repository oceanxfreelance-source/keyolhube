"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { loadOrgContext } from "@/modules/access/context";
import { attach, removeAttachment, type SubjectType } from "@/modules/attachments/service";
import type { ActionResult } from "@/ui/forms";

export async function attachAction(slug: string, type: SubjectType, subjectId: string, _p: ActionResult, fd: FormData) {
  return act(async () => {
    await attach(await loadOrgContext(slug), type, subjectId, fd.get("file") as File, { kind: String(fd.get("kind") ?? ""), label: String(fd.get("label") ?? "") });
    revalidatePath(`/o/${slug}`, "layout");
    return "File attached.";
  });
}
export async function removeAttachmentAction(slug: string, id: string) {
  return act(async () => { await removeAttachment(await loadOrgContext(slug), id); revalidatePath(`/o/${slug}`, "layout"); return "Removed."; });
}
