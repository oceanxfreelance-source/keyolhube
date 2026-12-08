import "server-only";
import { notFound, redirect } from "next/navigation";
import { ForbiddenError, NotFoundError, UnauthenticatedError } from "./errors";
import { loadOrgContext, requireUser, type OrgContext } from "@/modules/access/context";

/** Load the organisation context for a page, turning access errors into navigation. */
export async function orgPage(slug: string): Promise<OrgContext> {
  try {
    return await loadOrgContext(slug);
  } catch (e) {
    if (e instanceof UnauthenticatedError) redirect(`/sign-in?next=/o/${encodeURIComponent(slug)}`);
    if (e instanceof NotFoundError) notFound();
    if (e instanceof ForbiddenError) redirect(`/start?notice=${encodeURIComponent(e.message)}`);
    throw e;
  }
}
export async function userPage(next?: string) {
  try { return await requireUser(); } catch (e) {
    if (e instanceof UnauthenticatedError) redirect(`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ""}`);
    throw e;
  }
}
