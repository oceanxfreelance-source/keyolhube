// Make an existing account an OceanX platform staff member (owner, support or billing).
// Usage: npm run platform:grant -- someone@example.com owner
// Runs with the owner database role; there is deliberately no way to do this from the web app.
import pg from "pg";
import { loadEnv } from "./env.ts";

loadEnv();
const [email, role = "owner"] = process.argv.slice(2);
if (!email || !["owner", "support", "billing"].includes(role)) { console.error("Usage: npm run platform:grant -- <email> [owner|support|billing]"); process.exit(1); }
const c = new pg.Client({ connectionString: process.env.DATABASE_OWNER_URL });
await c.connect();
const u = await c.query("select id, name from users where lower(email) = lower($1)", [email]);
if (!u.rows[0]) { console.error(`No account with email ${email}. Sign up first.`); process.exit(1); }
await c.query("insert into platform_staff (user_id, role) values ($1, $2) on conflict (user_id) do update set role = excluded.role", [u.rows[0].id, role]);
await c.query("insert into audit_logs (org_id, actor_user_id, actor_kind, action, subject_type, subject_id, after, hash) values (null, null, 'system', 'platform.staff_granted', 'platform_staff', $1, $2, '')", [u.rows[0].id, JSON.stringify({ email, role })]);
console.log(`${u.rows[0].name} <${email}> is now platform ${role}.`);
await c.end();
