// Small checks used by module functions. They run on the server, after requireOrg().
import { ForbiddenError } from "@/lib/errors";
import type { FeatureKey } from "./catalog";

type Ctx = { permissions: Set<string>; features: Set<FeatureKey>; support: unknown };

/** A write action: not allowed in read-only support mode, and the permission is required. */
export function requireWrite(ctx: Ctx, permission: string) {
  if (ctx.support) throw new ForbiddenError("Support access is read-only.");
  if (!ctx.permissions.has(permission)) throw new ForbiddenError();
}
export function requirePermission(ctx: Ctx, permission: string) {
  if (!ctx.permissions.has(permission)) throw new ForbiddenError();
}
export function requireFeature(ctx: Ctx, feature: FeatureKey) {
  if (!ctx.features.has(feature)) throw new ForbiddenError("This feature is not available for your organisation.");
}
