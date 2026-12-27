"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { deletePost, saveDhivehiDetails, savePost } from "@/modules/hr/council-letter";
import type { ActionResult } from "@/ui/forms";

const rv = (slug: string) => revalidatePath(`/o/${slug}/employees`, "layout");
export async function dhivehiDetailsAction(slug: string, id: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await saveDhivehiDetails(await loadOrgContext(slug), id, formToObject(fd)); rv(slug); return "Saved."; });
}
export async function postAction(slug: string, id: string, postId: string | null, _p: ActionResult, fd: FormData) {
  return act(async () => { await savePost(await loadOrgContext(slug), id, postId, formToObject(fd)); rv(slug); return postId ? "Post updated." : "Post added."; });
}
export async function deletePostAction(slug: string, postId: string): Promise<ActionResult> {
  return act(async () => { await deletePost(await loadOrgContext(slug), postId); rv(slug); return "Post removed."; });
}
