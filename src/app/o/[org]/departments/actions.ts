"use server";
import { revalidatePath } from "next/cache";
import { act } from "@/lib/actions";
import { formToObject } from "@/lib/validation";
import { loadOrgContext } from "@/modules/access/context";
import { saveDepartment } from "@/modules/departments/service";
import type { ActionResult } from "@/ui/forms";

export async function saveDepartmentAction(slug: string, id: string | null, _prev: ActionResult, fd: FormData) {
  return act(async () => {
    const ctx = await loadOrgContext(slug);
    await saveDepartment(ctx, id, formToObject(fd));
    revalidatePath(`/o/${slug}/departments`);
    return id ? "Department updated." : "Department created.";
  });
}
