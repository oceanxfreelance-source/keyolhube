// Adds clearly fictional sample HR data to an EXISTING organisation, so its owner can try every screen:
// departments, employees (with allowances), public holidays, attendance this month and last, leave
// (approved and waiting), and last month's payroll. Everything goes through the normal services, so it
// is validated, kept inside the organisation by row-level security, and recorded in the audit log.
// It refuses to run if the organisation already has employees. No logins are created, and bank details
// are added only with SAMPLE_BANK=1 (they are encrypted with the server's key, so run it with that key).
// Usage: SAMPLE_ORG=<slug> SAMPLE_OWNER=<owner email> npx tsx scripts/seed-sample-hr.ts
import pg from "pg";
import { neon } from "@neondatabase/serverless";
import { loadEnv } from "./env.ts";

loadEnv();
const slug = process.env.SAMPLE_ORG, ownerEmail = process.env.SAMPLE_OWNER;
if (!slug || !ownerEmail) throw new Error("Set SAMPLE_ORG and SAMPLE_OWNER");
const { resolveOrgContext } = await import("../src/modules/access/context.ts");
const { saveDepartment } = await import("../src/modules/departments/service.ts");
const hr = await import("../src/modules/hr/service.ts");
const att = await import("../src/modules/attendance/service.ts");
const pay = await import("../src/modules/payroll/service.ts");

// Owner connection for two read-only lookups: node-postgres locally, Neon's HTTP driver for Neon.
const ownerUrl = process.env.DATABASE_OWNER_URL!;
const owner = ownerUrl.includes("neon.tech")
  ? (() => { const q = neon(ownerUrl); return { query: async (text: string, params: unknown[]) => ({ rows: await q.query(text, params) as Record<string, unknown>[] }), end: async () => {} }; })()
  : await (async () => { const c = new pg.Client({ connectionString: ownerUrl }); await c.connect(); return c; })();
const u = (await owner.query("select id, name, email from users where email = $1", [ownerEmail])).rows[0];
if (!u) throw new Error("Owner not found");
const ctx = await resolveOrgContext(slug, u, { ip: null, userAgent: "sample-hr-data" });
const existing = await owner.query("select count(*)::int n from employees where org_id = $1", [ctx.org.id]);
if (Number(existing.rows[0]!.n) > 0) throw new Error(`${slug} already has ${existing.rows[0]!.n} employees; not adding sample data.`);

const tz = ctx.org.timeZone;
const today = hr.todayIn(tz);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthStart = (offset: number) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + offset); return d; };
const lastMonth = iso(monthStart(-1)).slice(0, 7);

// ---------------------------------------------------------------- departments
const depts: Record<string, string> = {};
for (const [code, name] of [["PHO", "Photography"], ["EDT", "Editing & Production"], ["SAL", "Sales & Bookings"], ["ADM", "Administration"]] as const) {
  depts[code] = await saveDepartment(ctx, null, { code, name });
}

// ---------------------------------------------------------------- employees (fictional people)
type P = { no: string; name: string; g: "female" | "male"; nat: string; dept: string; job: string; join: string; type: string; basic: string; allow?: [string, string, boolean][]; permitInDays?: number; email: string; phone: string };
const people: P[] = [
  { no: "SP001", name: "Ahmed Shifau", g: "male", nat: "MV", dept: "ADM", job: "Studio Manager", join: "2019-02-01", type: "permanent", basic: "24000", allow: [["Phone allowance", "500", false]], email: "ahmed.sample@example.com", phone: "+960 7700101" },
  { no: "SP002", name: "Mariyam Zeena", g: "female", nat: "MV", dept: "PHO", job: "Lead Photographer", join: "2020-05-10", type: "permanent", basic: "18500", allow: [["Island allowance", "2000", true]], email: "mariyam.sample@example.com", phone: "+960 7700102" },
  { no: "SP003", name: "Ali Nizar", g: "male", nat: "MV", dept: "PHO", job: "Drone & Surf Photographer", join: "2022-03-15", type: "permanent", basic: "14000", allow: [["Island allowance", "2000", true], ["Equipment allowance", "750", false]], email: "ali.sample@example.com", phone: "+960 7700103" },
  { no: "SP004", name: "Kasun Fernando", g: "male", nat: "LK", dept: "EDT", job: "Video Editor", join: "2021-08-01", type: "contract", basic: "12500", allow: [["Accommodation", "1500", false]], permitInDays: 40, email: "kasun.sample@example.com", phone: "+960 7700104" },
  { no: "SP005", name: "Aminath Lisha", g: "female", nat: "MV", dept: "SAL", job: "Bookings Coordinator", join: "2023-01-09", type: "permanent", basic: "11000", email: "aminath.sample@example.com", phone: "+960 7700105" },
  { no: "SP006", name: "Rahul Menon", g: "male", nat: "IN", dept: "EDT", job: "Photo Retoucher", join: "2024-06-03", type: "contract", basic: "9500", allow: [["Accommodation", "1500", false]], permitInDays: 12, email: "rahul.sample@example.com", phone: "+960 7700106" },
  { no: "SP007", name: "Hawwa Shaufa", g: "female", nat: "MV", dept: "SAL", job: "Sales Executive", join: "2025-11-17", type: "permanent", basic: "10000", email: "hawwa.sample@example.com", phone: "+960 7700107" },
  { no: "SP008", name: "Ibrahim Rasheed", g: "male", nat: "MV", dept: "PHO", job: "Assistant Photographer (intern)", join: iso(monthStart(-2)), type: "intern", basic: "6000", email: "ibrahim.sample@example.com", phone: "+960 7700108" },
];
const ids: Record<string, string> = {};
for (const p of people) {
  const expat = p.nat !== "MV";
  const permit = p.permitInDays ? iso(new Date(Date.parse(`${today}T00:00:00Z`) + p.permitInDays * 864e5)) : "";
  ids[p.no] = await hr.saveEmployee(ctx, null, {
    employeeNo: p.no, fullName: p.name, gender: p.g, nationality: p.nat, email: p.email, phone: p.phone,
    nationalId: expat ? "" : `A${p.no.slice(2)}9${p.no.slice(2)}`, passportNo: expat ? `N${p.no.slice(2)}77${p.no.slice(2)}` : "", passportExpiry: expat ? "2029-04-30" : "",
    workPermitNo: expat ? `WP-${p.no}` : "", workPermitExpiry: permit, visaExpiry: permit,
    departmentId: depts[p.dept], jobTitle: p.job, employmentType: p.type, joinDate: p.join,
    probationEnd: p.no === "SP008" ? iso(monthStart(1)) : "", contractEnd: p.type === "contract" ? "2027-07-31" : "",
    basicSalary: p.basic, pensionEnrolled: expat ? "" : "on",
  });
  for (const [name, amount, pensionable] of p.allow ?? []) await hr.addAllowance(ctx, ids[p.no]!, { name, amount, pensionable: pensionable ? "on" : "" });
  if (process.env.SAMPLE_BANK === "1") await hr.setEmployeeBank(ctx, ids[p.no]!, { bankName: expat ? "State Bank of India (Malé)" : "Bank of Maldives", accountName: p.name, accountNumber: `7730${p.no.slice(2)}00${p.no.slice(2)}12` });
}
// Managers: photographers report to the lead, everyone senior reports to the studio manager.
for (const [no, mgr] of [["SP002", "SP001"], ["SP003", "SP002"], ["SP008", "SP002"], ["SP004", "SP001"], ["SP006", "SP004"], ["SP005", "SP001"], ["SP007", "SP005"]] as const) {
  const p = people.find((x) => x.no === no)!;
  const permit = p.permitInDays ? iso(new Date(Date.parse(`${today}T00:00:00Z`) + p.permitInDays * 864e5)) : "";
  const expat = p.nat !== "MV";
  await hr.saveEmployee(ctx, ids[no]!, {
    employeeNo: p.no, fullName: p.name, gender: p.g, nationality: p.nat, email: p.email, phone: p.phone,
    nationalId: expat ? "" : `A${p.no.slice(2)}9${p.no.slice(2)}`, passportNo: expat ? `N${p.no.slice(2)}77${p.no.slice(2)}` : "", passportExpiry: expat ? "2029-04-30" : "",
    workPermitNo: expat ? `WP-${p.no}` : "", workPermitExpiry: permit, visaExpiry: permit,
    departmentId: depts[p.dept], jobTitle: p.job, employmentType: p.type, joinDate: p.join, managerId: ids[mgr],
    probationEnd: p.no === "SP008" ? iso(monthStart(1)) : "", contractEnd: p.type === "contract" ? "2027-07-31" : "",
    basicSalary: p.basic, pensionEnrolled: expat ? "" : "on",
  });
}
await hr.addDeduction(ctx, ids.SP004!, { name: "Salary advance repayment", amount: "1000", startMonth: lastMonth, months: "4" }).catch((e) => console.log("deduction skipped:", e.message));

// ---------------------------------------------------------------- public holidays (sample)
const year = today.slice(0, 4);
const have = new Set((await hr.listHolidays(ctx, Number(year))).map((h) => h.holidayDate));
for (const [date, name] of [[`${year}-12-08`, "Sample public holiday"]] as const) if (!have.has(date) && date <= today) await hr.addHoliday(ctx, { holidayDate: date, name }).catch(() => {});

// ---------------------------------------------------------------- attendance: last month and this month up to yesterday
let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
let records = 0;
for (let d = monthStart(-1); iso(d) < today; d = new Date(d.getTime() + 864e5)) {
  const date = iso(d), dow = d.getUTCDay();
  if (dow === 5 || dow === 6 || have.has(date)) continue; // Friday and Saturday off
  for (const p of people) {
    if (date < p.join) continue;
    const r = rnd();
    let status = "present", inM = 470 + Math.floor(rnd() * 15), outM = 840 + Math.floor(rnd() * 20);
    if (r < 0.04) status = "absent";
    else if (r < 0.12) { status = "late"; inM = 495 + Math.floor(rnd() * 40); }
    else if (r < 0.2 && p.dept === "PHO") outM = 960 + Math.floor(rnd() * 90); // sunset shoots: overtime
    await att.setAttendance(ctx, { employeeId: ids[p.no], workDate: date, status, checkIn: status === "absent" ? "" : hhmm(inM), checkOut: status === "absent" ? "" : hhmm(outM), overtimeHours: "", note: status === "absent" ? "Sample: absent without notice" : "" });
    records++;
  }
}

// ---------------------------------------------------------------- leave
const types = await hr.listLeaveTypes(ctx, true);
const t = (code: string) => types.find((x) => x.code === code)!.id;
const workday = (from: Date, n: number) => { let d = new Date(from); while (n > 0 || d.getUTCDay() === 5 || d.getUTCDay() === 6) { if (d.getUTCDay() !== 5 && d.getUTCDay() !== 6) n--; if (n >= 0) d = new Date(d.getTime() + 864e5); } return iso(d); };
const approve = async (input: Record<string, string>) => { const id = await hr.requestLeave(ctx, input); await hr.decideLeave(ctx, id as string, { decision: "approve", note: "" }); };
const nextWeek = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 864e5);
await approve({ employeeId: ids.SP002!, leaveTypeId: t("ANNUAL"), startDate: workday(monthStart(-1), 8), endDate: workday(monthStart(-1), 10), reason: "Family trip (sample)" }).catch((e) => console.log("leave 1:", e.message));
await approve({ employeeId: ids.SP005!, leaveTypeId: t("SICK"), startDate: workday(monthStart(0), 3), endDate: workday(monthStart(0), 3), reason: "Fever (sample)" }).catch((e) => console.log("leave 2:", e.message));
await hr.requestLeave(ctx, { employeeId: ids.SP001!, leaveTypeId: t("ANNUAL"), startDate: workday(nextWeek, 0), endDate: workday(nextWeek, 4), reason: "Holiday (sample, waiting for approval)" }).catch((e) => console.log("leave 3:", e.message));
await hr.requestLeave(ctx, { employeeId: ids.SP004!, leaveTypeId: t("ANNUAL"), startDate: workday(nextWeek, 7), endDate: workday(nextWeek, 9), reason: "Trip home (sample, waiting for approval)" }).catch((e) => console.log("leave 4:", e.message));

// ---------------------------------------------------------------- payroll: last month prepared, approved and paid
let payroll = "not created";
try {
  const run = await pay.createRun(ctx, { month: lastMonth, notes: "Sample payroll" });
  payroll = "draft";
  await pay.approveRun(ctx, run); payroll = "approved";
  await pay.markRunPaid(ctx, run, { reference: "SAMPLE-TRANSFER-001" }); payroll = "paid";
} catch (e) { console.log("payroll:", (e as Error).message); }

console.log(JSON.stringify({ org: slug, departments: Object.keys(depts).length, employees: people.length, attendance: records, payroll, lastMonth }));
await owner.end();
process.exit(0);
