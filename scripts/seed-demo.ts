// Creates two clearly labelled DEMONSTRATION organisations (a council and a resort company) with sample
// departments and demo staff accounts. Never run against a database with real customers unless you
// want demo organisations there; they are flagged is_demo and show a "Demonstration" banner.
// Usage: npm run seed:demo   (prints the demo password once)
import { randomBytes } from "node:crypto";
import pg from "pg";
import { loadEnv } from "./env.ts";

loadEnv();
const { auth } = await import("../src/lib/auth.ts");
const { createOrganisation } = await import("../src/modules/organisations/service.ts");
const { saveDepartment } = await import("../src/modules/departments/service.ts");
const { inviteMember, acceptInvitation } = await import("../src/modules/members/service.ts");
const { listRoles } = await import("../src/modules/roles/service.ts");
const { resolveOrgContext } = await import("../src/modules/access/context.ts");

const password = process.env.DEMO_PASSWORD ?? `Demo-${randomBytes(6).toString("base64url")}!`;
const owner = new pg.Client({ connectionString: process.env.DATABASE_OWNER_URL });
await owner.connect();
const req = { ip: null, userAgent: "seed-demo" };

async function user(name: string, email: string) {
  const found = await owner.query("select id, name, email from users where email = $1", [email]);
  if (found.rows[0]) return found.rows[0] as { id: string; name: string; email: string };
  const r = await auth.api.signUpEmail({ body: { name, email, password } });
  return { id: r.user.id, name, email };
}

async function org(type: "council" | "business", name: string, ownerUser: { id: string; name: string; email: string }, depts: [string, string][], staff: [string, string, string, string][]) {
  const exists = await owner.query("select slug from organisations where name = $1", [name]);
  if (exists.rows[0]) { console.log(`exists: ${name} (/o/${exists.rows[0].slug})`); return; }
  const o = await createOrganisation(ownerUser, { name, type, baseCurrency: "MVR", timeZone: "Indian/Maldives", country: "MV", financialYearStartMonth: 1 }, { isDemo: true });
  await owner.query("begin; select set_config('app.platform', 'on', true); update organisations set is_demo = true, address = $2 where id = $1; commit;".replace("$1", `'${o.id}'`).replace("$2", `'${type === "council" ? "Sample Island, Sample Atoll, Maldives" : "Sample Island, North Malé Atoll, Maldives"}'`));
  let ctx = await resolveOrgContext(o.slug, ownerUser, req);
  const deptIds: Record<string, string> = {};
  for (const [code, dname] of depts) deptIds[code] = await saveDepartment(ctx, null, { code, name: dname });
  const roles = await listRoles(ctx);
  for (const [sname, email, roleKey, dept] of staff) {
    const u = await user(sname, email);
    const { link } = await inviteMember(ctx, { email, roleIds: [roles.find((r) => r.key === roleKey)!.id], departmentId: deptIds[dept] ?? "" }, "http://seed");
    await acceptInvitation(u, link.split("/invite/")[1]!);
  }
  ctx = await resolveOrgContext(o.slug, ownerUser, req);
  console.log(`created: ${name} (/o/${o.slug})`);
}

const admin = await user("Demo Administrator", "admin@demo.oceanx.example");
await org("council", "Demo Island Council", admin,
  [["ADM", "Administration"], ["FIN", "Finance"], ["PW", "Public Works"], ["COM", "Community Services"]],
  [["Aishath Demo", "council.finance@demo.oceanx.example", "finance_officer", "FIN"], ["Ibrahim Demo", "council.procurement@demo.oceanx.example", "procurement_officer", "ADM"],
   ["Mariyam Demo", "council.staff@demo.oceanx.example", "employee", "COM"], ["Hassan Demo", "council.head@demo.oceanx.example", "department_head", "PW"]]);
await org("business", "Demo Lagoon Resort Pvt Ltd", admin,
  [["FO", "Front Office"], ["FB", "Food & Beverage"], ["ENG", "Engineering"], ["FIN", "Finance"], ["HK", "Housekeeping"]],
  [["Ahmed Demo", "resort.procurement@demo.oceanx.example", "procurement_officer", "FIN"], ["Fathimath Demo", "resort.finance@demo.oceanx.example", "finance_officer", "FIN"],
   ["Ali Demo", "resort.engineering@demo.oceanx.example", "department_head", "ENG"], ["Nasreena Demo", "resort.staff@demo.oceanx.example", "employee", "FB"],
   ["Yoosuf Demo", "resort.store@demo.oceanx.example", "receiving_officer", "ENG"]]);
await owner.end();
console.log(`\nDemo accounts (all use the same password): admin@demo.oceanx.example and the staff above.\nPassword: ${password}`);
process.exit(0);
