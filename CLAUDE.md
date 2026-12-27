# OceanX HR

A paperless HR system for the Maldives: councils, government offices, resorts, guest houses, gyms and companies.
It is an original product. Do not copy other HR products (their names, screens or wording).

## Who does what
- **HR (people with HR access)** do every HR task in the system, with no paper: employees, letters, leave,
  attendance, payroll, settlements, documents. On PC, the Overview work queue shows everything waiting on them.
- **Supervisors** handle HR matters for their own team (direct reports through `managerId`): approve leave and time
  fixes, and ask HR for letters for a team member.
- **Employees** use the phone app: check in (QR, live camera only), request leave, fix missed times, ask for
  letters and download them, see their salary, and view or print payslips.

## Conventions
- SQL migrations in `drizzle/*.sql` are the source of truth; `src/db/schema.ts` mirrors them. Every new table gets
  RLS (`tenant_isolation` on `app_org()`) and grants to `procure_app`. Never change the schema without a migration.
- Data access goes through `withTenant(orgId, userId, tx => ...)`. Server actions use `act()` and return `{ ok, message, fields }`.
- Money is never a float: use the decimal helpers (`m()`), stored as numeric.
- Dhivehi letters use `src/modules/documents/thaana.ts`. Faruma is not bundled (unclear licence); councils upload their own font.
- Never fake functionality or present it as complete. Do not claim production readiness without testing.
- Never expose secrets to the browser.
