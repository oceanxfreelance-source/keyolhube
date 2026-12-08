// Applies SQL migrations in drizzle/ in name order, as the owner role, each in its own transaction,
// then syncs the permission catalogue and default plans, and sets the app role's password.
// Usage: npm run db:migrate   (reads DATABASE_OWNER_URL and APP_ROLE_PASSWORD from the environment or .env.local)
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { neon } from "@neondatabase/serverless";
import { splitSql } from "./sql-split.ts";
import { PERMISSIONS, DEFAULT_PLANS } from "../src/modules/access/catalog.ts";

function loadEnv() {
  for (const f of [".env.local", ".env"]) {
    if (!existsSync(f)) continue;
    for (const line of readFileSync(f, "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^"|"$/g, "");
    }
  }
}

export async function migrate(ownerUrl: string, appPassword: string, log = console.log) {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    const done = new Set((await client.query("select name from schema_migrations")).rows.map((r) => r.name as string));
    const dir = join(process.cwd(), "drizzle");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(file)) continue;
      await client.query("begin");
      try {
        await client.query(readFileSync(join(dir, file), "utf8"));
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
        log(`applied ${file}`);
      } catch (e) {
        await client.query("rollback");
        throw new Error(`migration ${file} failed: ${(e as Error).message}`);
      }
    }
    await client.query("begin");
    for (const p of PERMISSIONS) {
      await client.query(
        "insert into permissions (key, module, description) values ($1, $2, $3) on conflict (key) do update set module = excluded.module, description = excluded.description",
        [p.key, p.module, p.description],
      );
    }
    for (const plan of DEFAULT_PLANS) {
      const r = await client.query(
        "insert into plans (key, name, edition, max_users, sort_order) values ($1, $2, $3, $4, $5) on conflict (key) do nothing returning id",
        [plan.key, plan.name, plan.edition, plan.maxUsers, plan.sortOrder],
      );
      // Only seed features for a newly created plan: the platform owner may have edited existing plans.
      if (r.rows[0]) for (const f of plan.features) await client.query("insert into plan_features (plan_id, feature_key) values ($1, $2)", [r.rows[0].id, f]);
    }
    await client.query("commit");
    if (appPassword) await client.query(`alter role procure_app password ${client.escapeLiteral(appPassword)}`);
  } finally {
    await client.end();
  }
}

/**
 * Same as migrate(), over Neon's HTTPS query endpoint (for environments that only allow HTTPS out).
 * Each migration file runs as one transaction of single statements.
 */
export async function migrateHttp(ownerUrl: string, appPassword: string, log = console.log) {
  const sql = neon(ownerUrl);
  await sql.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set(((await sql.query("select name from schema_migrations")) as { name: string }[]).map((r) => r.name));
  const dir = join(process.cwd(), "drizzle");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(file)) continue;
    const stmts = splitSql(readFileSync(join(dir, file), "utf8"));
    await sql.transaction([...stmts.map((s) => sql.query(s)), sql.query("insert into schema_migrations (name) values ($1)", [file])]);
    log(`applied ${file} (${stmts.length} statements)`);
  }
  const q = [
    ...PERMISSIONS.map((p) => sql.query("insert into permissions (key, module, description) values ($1, $2, $3) on conflict (key) do update set module = excluded.module, description = excluded.description", [p.key, p.module, p.description])),
  ];
  await sql.transaction(q);
  for (const plan of DEFAULT_PLANS) {
    const r = (await sql.query("insert into plans (key, name, edition, max_users, sort_order) values ($1, $2, $3, $4, $5) on conflict (key) do nothing returning id", [plan.key, plan.name, plan.edition, plan.maxUsers, plan.sortOrder])) as { id: string }[];
    if (r[0]) await sql.transaction(plan.features.map((f) => sql.query("insert into plan_features (plan_id, feature_key) values ($1, $2)", [r[0]!.id, f])));
  }
  if (appPassword) await sql.query(`alter role procure_app password '${appPassword.replace(/'/g, "''")}'`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  loadEnv();
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("DATABASE_OWNER_URL is not set");
  if (process.argv.includes("--http")) await migrateHttp(url, process.env.APP_ROLE_PASSWORD ?? "");
  else await migrate(url, process.env.APP_ROLE_PASSWORD ?? "");
  console.log("database is up to date");
}
