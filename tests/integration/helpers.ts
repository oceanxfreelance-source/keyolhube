import { randomUUID } from "node:crypto";
import pg from "pg";
import { createOrganisation } from "@/modules/organisations/service";
import { resolveOrgContext, type SessionUser } from "@/modules/access/context";

export const OWNER_URL = "postgres://procure_owner:procure_owner_dev@localhost:5432/procure_test";
export const APP_URL = "postgres://procure_app:procure_app_dev@localhost:5432/procure_test";

/** A raw connection as the restricted app role, for testing the database rules directly. */
export async function appClient() {
  const c = new pg.Client({ connectionString: APP_URL });
  await c.connect();
  return c;
}
export async function ownerQuery(sql: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try { return await c.query(sql, params); } finally { await c.end(); }
}

/** Users are created the way Better Auth would (a users row); the test talks to services directly. */
export async function makeUser(name = "User"): Promise<SessionUser> {
  const id = randomUUID();
  const email = `${name.toLowerCase().replace(/\W+/g, "")}.${id.slice(0, 8)}@example.test`;
  await ownerQuery("insert into users (id, name, email) values ($1, $2, $3)", [id, name, email]);
  return { id, name, email };
}

export async function makeOrg(user: SessionUser, type: "council" | "business" | "sole_trader" | "other", name?: string) {
  const org = await createOrganisation(user, { name: name ?? `${type} org ${randomUUID().slice(0, 6)}`, type, baseCurrency: "MVR", timeZone: "Indian/Maldives", country: "MV", financialYearStartMonth: 1 });
  return org;
}

export const req = { ip: "127.0.0.1", userAgent: "vitest" };
export const ctxFor = (slug: string, user: SessionUser) => resolveOrgContext(slug, user, req);

/** Expect a rejection whose message (or wrapped database cause) matches. */
export async function expectDbError(p: Promise<unknown>, re: RegExp) {
  try { await p; } catch (e) {
    const msg = `${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ""}`;
    if (!re.test(msg)) throw new Error(`error did not match ${re}: ${msg}`);
    return;
  }
  throw new Error(`expected an error matching ${re}`);
}
