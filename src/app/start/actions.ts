"use server";
import { redirect } from "next/navigation";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { requireUser } from "@/modules/access/context";
import { acceptInvitation } from "@/modules/members/service";
import { createOrganisation } from "@/modules/organisations/service";
import type { ActionResult } from "@/ui/forms";

export async function createOrgAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  let slug = "";
  const r = await act(async () => { const o = await createOrganisation(await requireUser(), formToObject(fd)); slug = o.slug; });
  if (r?.ok && slug) redirect(`/o/${slug}`);
  return r;
}
export async function acceptInviteAction(token: string): Promise<ActionResult> {
  let slug = "";
  const r = await act(async () => { slug = await acceptInvitation(await requireUser(), token); });
  if (r?.ok && slug) redirect(`/o/${slug}`);
  return r;
}
