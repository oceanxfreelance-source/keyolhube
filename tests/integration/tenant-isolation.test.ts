// SECURITY.md §9: tenant isolation, default deny, append-only audit, edition guards — on real PostgreSQL.
import { describe, expect, it, beforeAll } from "vitest";
import { withSystem, withTenant, withUser, withPlatform } from "@/db";
import { sql } from "drizzle-orm";
import { appClient, ctxFor, expectDbError, makeOrg, makeUser, ownerQuery } from "./helpers";
import { saveDepartment } from "@/modules/departments/service";
import { inviteMember } from "@/modules/members/service";

const TENANT_TABLES = ["organisation_settings", "organisation_members", "departments", "roles", "role_permissions", "member_roles", "invitations", "subscriptions", "files", "file_blobs", "notifications", "audit_logs", "support_access_grants", "org_feature_overrides"];

let a: { id: string; slug: string }, b: { id: string; slug: string };
let ua: Awaited<ReturnType<typeof makeUser>>, ub: Awaited<ReturnType<typeof makeUser>>;

beforeAll(async () => {
  ua = await makeUser("Alice Council");
  ub = await makeUser("Bob Business");
  a = await makeOrg(ua, "council", "Demo Island Council");
  b = await makeOrg(ub, "business", "Demo Resort Company");
  // give both organisations some data in every kind of table
  await saveDepartment(await ctxFor(a.slug, ua), null, { code: "ADM", name: "Administration" });
  await saveDepartment(await ctxFor(b.slug, ub), null, { code: "OPS", name: "Operations" });
  await inviteMember(await ctxFor(a.slug, ua), { email: "x@example.test", roleIds: [(await ctxFor(a.slug, ua)).roles[0]!.id] }, "http://t");
  await inviteMember(await ctxFor(b.slug, ub), { email: "y@example.test", roleIds: [(await ctxFor(b.slug, ub)).roles[0]!.id] }, "http://t");
});

describe("tenant isolation", () => {
  it("inside organisation A, no table shows a single row of organisation B", async () => {
    await withTenant(a.id, ua.id, async (tx) => {
      for (const t of TENANT_TABLES) {
        const r = await tx.execute(sql.raw(`select count(*)::int as n from ${t} where org_id = '${b.id}'`));
        expect((r.rows[0] as { n: number }).n, t).toBe(0);
      }
      const own = await tx.execute(sql`select count(*)::int as n from departments`);
      expect((own.rows[0] as { n: number }).n).toBe(1);
    });
  });

  it("with no organisation set, every tenant table returns zero rows (default deny)", async () => {
    await withSystem(async (tx) => {
      for (const t of [...TENANT_TABLES, "organisations"]) {
        const r = await tx.execute(sql.raw(`select count(*)::int as n from ${t}`));
        expect((r.rows[0] as { n: number }).n, t).toBe(0);
      }
    });
  });

  it("a signed-in user only sees organisations they belong to", async () => {
    const orgs = await withUser(ua.id, (tx) => tx.execute(sql`select slug from organisations`));
    expect((orgs.rows as { slug: string }[]).map((r) => r.slug)).toEqual([a.slug]);
  });

  it("cannot write a row into another organisation", async () => {
    await expect(withTenant(a.id, ua.id, (tx) => tx.execute(sql`insert into departments (org_id, code, name) values (${b.id}, 'HACK', 'x')`))).rejects.toThrow();
  });

  it("cannot update or delete another organisation's rows (they are invisible)", async () => {
    const r = await withTenant(a.id, ua.id, (tx) => tx.execute(sql`update departments set name = 'pwned' where org_id = ${b.id}`));
    expect(r.rowCount).toBe(0);
    const d = await withTenant(a.id, ua.id, (tx) => tx.execute(sql`delete from roles where org_id = ${b.id}`));
    expect(d.rowCount).toBe(0);
  });

  it("composite foreign keys stop cross-organisation references even with the owner role", async () => {
    const roleB = (await ownerQuery("select id from roles where org_id = $1 limit 1", [b.id])).rows[0].id;
    const memberA = (await ownerQuery("select id from organisation_members where org_id = $1 limit 1", [a.id])).rows[0].id;
    await expect(ownerQuery("insert into member_roles (org_id, member_id, role_id) values ($1, $2, $3)", [a.id, memberA, roleB])).rejects.toThrow(/foreign key/);
  });

  it("the guard refuses a non-member (404) without revealing the organisation", async () => {
    await expect(ctxFor(b.slug, ua)).rejects.toThrow(/not found/i);
  });

  it("the application role cannot bypass row-level security or change the schema", async () => {
    const c = await appClient();
    try {
      const r = await c.query("select rolbypassrls, rolsuper from pg_roles where rolname = current_user");
      expect(r.rows[0]).toEqual({ rolbypassrls: false, rolsuper: false });
      await expect(c.query("alter table departments disable row level security")).rejects.toThrow();
      await expect(c.query("drop policy tenant_isolation on departments")).rejects.toThrow();
    } finally { await c.end(); }
  });
});

describe("audit log", () => {
  it("is append-only for the app role", async () => {
    await expect(withTenant(a.id, ua.id, (tx) => tx.execute(sql`update audit_logs set action = 'tampered'`))).rejects.toThrow();
    await expect(withTenant(a.id, ua.id, (tx) => tx.execute(sql`delete from audit_logs`))).rejects.toThrow();
  });
  it("is append-only even for the owner role (trigger)", async () => {
    await expect(ownerQuery("update audit_logs set action = 'x' where org_id = $1", [a.id])).rejects.toThrow(/append-only/);
    await expect(ownerQuery("delete from audit_logs where org_id = $1", [a.id])).rejects.toThrow(/append-only/);
  });
  it("forms an unbroken hash chain per organisation", async () => {
    const rows = (await ownerQuery("select prev_hash, hash from audit_logs where org_id = $1 order by seq", [a.id])).rows;
    expect(rows.length).toBeGreaterThan(2);
    expect(rows[0].prev_hash).toBeNull();
    for (let i = 1; i < rows.length; i++) expect(rows[i].prev_hash).toBe(rows[i - 1].hash);
  });
  it("records organisation creation with the actor", async () => {
    const r = (await ownerQuery("select actor_user_id, after from audit_logs where org_id = $1 and action = 'organisation.created'", [a.id])).rows[0];
    expect(r.actor_user_id).toBe(ua.id);
    expect(r.after.type).toBe("council");
  });
});

describe("organisation type and plans are protected", () => {
  it("members cannot change their organisation's type, status or demo flag", async () => {
    await expectDbError(withTenant(a.id, ua.id, (tx) => tx.execute(sql`update organisations set type = 'business' where id = ${a.id}`)), /platform owner/);
    await expect(withTenant(a.id, ua.id, (tx) => tx.execute(sql`update organisations set status = 'active' where id = ${a.id}`))).resolves.toBeDefined(); // unchanged value is fine
    await expectDbError(withTenant(a.id, ua.id, (tx) => tx.execute(sql`update organisations set status = 'suspended' where id = ${a.id}`)), /platform owner/);
    await expectDbError(withTenant(a.id, ua.id, (tx) => tx.execute(sql`update organisations set is_demo = true where id = ${a.id}`)), /platform owner/);
  });
  it("members cannot change plans or their subscription", async () => {
    const r = await withTenant(a.id, ua.id, (tx) => tx.execute(sql`update plans set max_users = 99999`));
    expect(r.rowCount).toBe(0);
    const s = await withTenant(a.id, ua.id, (tx) => tx.execute(sql`update subscriptions set status = 'active'`));
    expect(s.rowCount).toBe(0);
  });
  it("platform context can read organisation metadata but not tenant records", async () => {
    await withPlatform(ua.id, async (tx) => {
      const o = await tx.execute(sql`select count(*)::int as n from organisations`);
      expect((o.rows[0] as { n: number }).n).toBeGreaterThanOrEqual(2);
      for (const t of ["departments", "roles", "invitations", "files", "notifications"]) {
        const r = await tx.execute(sql.raw(`select count(*)::int as n from ${t}`));
        expect((r.rows[0] as { n: number }).n, t).toBe(0);
      }
    });
  });
});

describe("users who belong to several organisations", () => {
  it("inside one organisation, see only that organisation's members and organisation row", async () => {
    const both = await makeUser("Member Of Both");
    const ctxA = await ctxFor(a.slug, ua);
    const ctxB = await ctxFor(b.slug, ub);
    const { inviteMember, acceptInvitation } = await import("@/modules/members/service");
    for (const [ctx, slug] of [[ctxA, a.slug], [ctxB, b.slug]] as const) {
      const { link } = await inviteMember(ctx, { email: both.email, roleIds: [ctx.roles[0]!.id] }, "http://t");
      expect(await acceptInvitation(both, link.split("/invite/")[1]!)).toBe(slug);
    }
    await withTenant(a.id, both.id, async (tx) => {
      const m = await tx.execute(sql`select distinct org_id from organisation_members`);
      expect((m.rows as { org_id: string }[]).map((r) => r.org_id)).toEqual([a.id]);
      const o = await tx.execute(sql`select id from organisations`);
      expect((o.rows as { id: string }[]).map((r) => r.id)).toEqual([a.id]);
    });
    // with no organisation selected, the switcher can list both
    const mine = await withUser(both.id, (tx) => tx.execute(sql`select id from organisations order by name`));
    expect(mine.rows.length).toBe(2);
  });
});
