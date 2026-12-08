import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { splitSql } from "../../scripts/sql-split.ts";

describe("splitSql", () => {
  it("keeps function bodies, quotes and DO blocks intact", () => {
    const s = splitSql(`create function f() returns int language sql as $$ select 1; $$;
      do $x$ begin perform 1; end $x$; -- comment; here
      insert into t values ('a;b', 'it''s'); select "weird;name" from t`);
    expect(s).toHaveLength(4);
    expect(s[0]).toContain("select 1;");
    expect(s[2]).toContain("'a;b'");
  });
  it("every migration, split into statements, applies cleanly to an empty database", async () => {
    const { execSync } = await import("node:child_process");
    const run = (q: string, db = "postgres") => execSync(`su postgres -c "psql -q -v ON_ERROR_STOP=1 -d ${db} -c \\"${q}\\""`, { stdio: "pipe" });
    run("drop database if exists procure_split with (force)");
    run("create database procure_split owner procure_owner");
    const c = new pg.Client({ connectionString: "postgres://procure_owner:procure_owner_dev@localhost:5432/procure_split" });
    await c.connect();
    try {
      for (const f of readdirSync("drizzle").filter((x) => x.endsWith(".sql")).sort()) {
        await c.query("begin");
        for (const st of splitSql(readFileSync(`drizzle/${f}`, "utf8"))) await c.query(st);
        await c.query("commit");
      }
      const r = await c.query("select count(*)::int as n from pg_policies");
      expect(r.rows[0].n).toBeGreaterThan(20);
    } finally { await c.end(); run("drop database if exists procure_split with (force)"); }
  });
});
