"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { act } from "@/lib/actions";
import { ValidationError } from "@/lib/errors";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { uploadLogo } from "@/modules/files/service";
import { inviteMember, revokeInvitation, setMemberStatus, updateMember } from "@/modules/members/service";
import { updateProfile, updateSettings } from "@/modules/organisations/service";
import { createRole, deleteRole, updateRole } from "@/modules/roles/service";
import type { ActionResult } from "@/ui/forms";

const ctxOf = (slug: string) => loadOrgContext(slug);
const arr = (fd: FormData, k: string) => fd.getAll(k).filter((v): v is string => typeof v === "string");

export async function saveProfileAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await updateProfile(await ctxOf(slug), formToObject(fd)); revalidatePath(`/o/${slug}`, "layout"); return "Profile saved."; });
}
export async function saveSettingsAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => { await updateSettings(await ctxOf(slug), formToObject(fd)); revalidatePath(`/o/${slug}/settings`); return "Settings saved."; });
}
export async function uploadLogoAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => {
    const f = fd.get("logo");
    if (!(f instanceof File) || f.size === 0) throw new ValidationError("Choose an image file.");
    await uploadLogo(await ctxOf(slug), f);
    revalidatePath(`/o/${slug}`, "layout");
    return "Logo updated.";
  });
}
export async function inviteAction(slug: string, _p: ActionResult, fd: FormData) {
  return act(async () => {
    const h = await headers();
    const origin = process.env.BETTER_AUTH_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
    const { link } = await inviteMember(await ctxOf(slug), { email: fd.get("email"), roleIds: arr(fd, "roleIds"), departmentId: fd.get("departmentId") ?? "" }, origin);
    revalidatePath(`/o/${slug}/settings/members`);
    return { ok: true, message: "Invitation created. Send this link to the person (valid for 7 days, one use):", data: { link } };
  });
}
export async function revokeInviteAction(slug: string, id: string) {
  return act(async () => { await revokeInvitation(await ctxOf(slug), id); revalidatePath(`/o/${slug}/settings/members`); return "Invitation revoked."; });
}
export async function updateMemberAction(slug: string, memberId: string, _p: ActionResult, fd: FormData) {
  return act(async () => {
    await updateMember(await ctxOf(slug), memberId, { roleIds: arr(fd, "roleIds"), departmentId: fd.get("departmentId") ?? "", jobTitle: fd.get("jobTitle") ?? "" });
    revalidatePath(`/o/${slug}/settings/members`);
    return "Member updated.";
  });
}
export async function memberStatusAction(slug: string, memberId: string, status: "active" | "suspended") {
  return act(async () => { await setMemberStatus(await ctxOf(slug), memberId, status); revalidatePath(`/o/${slug}/settings/members`); return status === "suspended" ? "Member suspended." : "Member reactivated."; });
}
export async function saveRoleAction(slug: string, roleId: string | null, _p: ActionResult, fd: FormData) {
  return act(async () => {
    const input = { name: fd.get("name"), description: fd.get("description") ?? "", permissions: arr(fd, "permissions") };
    const ctx = await ctxOf(slug);
    if (roleId) await updateRole(ctx, roleId, input); else await createRole(ctx, input);
    revalidatePath(`/o/${slug}/settings/roles`);
    return roleId ? "Role saved." : "Role created.";
  });
}
export async function deleteRoleAction(slug: string, roleId: string) {
  return act(async () => { await deleteRole(await ctxOf(slug), roleId); revalidatePath(`/o/${slug}/settings/roles`); return "Role deleted."; });
}
