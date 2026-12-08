// Recreates the procure_test database from scratch and applies all migrations, so every run tests the
// real schema, roles and row-level security policies.
import { execSync } from "node:child_process";
import { migrate } from "../../scripts/migrate.ts";

export const OWNER_URL = "postgres://procure_owner:procure_owner_dev@localhost:5432/procure_test";
export const APP_URL = "postgres://procure_app:procure_app_dev@localhost:5432/procure_test";

export default async function setup() {
  const psql = (sql: string, db = "postgres") => execSync(`su postgres -c "psql -q -v ON_ERROR_STOP=1 -d ${db} -c \\"${sql}\\""`, { stdio: "pipe" });
  execSync("bash scripts/local-db.sh", { stdio: "pipe" });
  psql("drop database if exists procure_test with (force)");
  psql("create database procure_test owner procure_owner");
  psql("create extension if not exists pgcrypto; create extension if not exists btree_gist;", "procure_test");
  await migrate(OWNER_URL, "procure_app_dev", () => {});
  process.env.DATABASE_URL = APP_URL;
}
