import "server-only";
import { redirect } from "next/navigation";
import { UnauthenticatedError, ValidationError, safeMessage } from "./errors";
import type { ActionResult } from "@/ui/forms";

/** Run a server action body and turn errors into a safe ActionResult. */
export async function act(fn: () => Promise<string | ActionResult | void>): Promise<ActionResult> {
  try {
    const r = await fn();
    if (typeof r === "string") return { ok: true, message: r };
    return r ?? { ok: true, message: "Saved." };
  } catch (e) {
    if (e instanceof UnauthenticatedError) redirect("/sign-in");
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
    return { ok: false, message: safeMessage(e), fields: e instanceof ValidationError ? e.fields : undefined };
  }
}
