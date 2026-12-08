// Tenant-scoped database access. Every query that touches organisation data runs inside one of these
// helpers, which open a transaction and tell PostgreSQL who is acting (transaction-local settings).
// Row-level security policies then restrict rows to that organisation, even if a query forgets a filter.
import { sql } from "drizzle-orm";
import { getDb, type Db } from "./pool";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export { schema } from "./schema-export";

type Ctx = { orgId?: string | null; userId?: string | null; platform?: boolean };

async function run<T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select
      set_config('app.org_id', ${ctx.orgId ?? ""}, true),
      set_config('app.user_id', ${ctx.userId ?? ""}, true),
      set_config('app.platform', ${ctx.platform ? "on" : ""}, true)`);
    return fn(tx);
  });
}

/** Act inside one organisation, as a user. The common case. */
export function withTenant<T>(orgId: string, userId: string, fn: (tx: Tx) => Promise<T>) {
  return run({ orgId, userId }, fn);
}
/** Act as a signed-in user with no organisation selected (list my organisations, create one, accept an invitation). */
export function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>) {
  return run({ userId }, fn);
}
/** Platform-owner context: organisation metadata, plans, subscriptions. Never tenant records. */
export function withPlatform<T>(userId: string, fn: (tx: Tx) => Promise<T>) {
  return run({ userId, platform: true }, fn);
}
/** Platform owner acting inside an organisation in platform context (status changes logged to that org). */
export function withPlatformInOrg<T>(userId: string, orgId: string, fn: (tx: Tx) => Promise<T>) {
  return run({ userId, orgId, platform: true }, fn);
}
/** No user and no organisation: only global tables (users, sessions, catalogue) are visible. */
export function withSystem<T>(fn: (tx: Tx) => Promise<T>) {
  return run({}, fn);
}
