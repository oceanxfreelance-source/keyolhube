# Changelog

All notable changes to OceanX Procure. Newest first.

## 2026-12-08 — Phase 1: foundation

Built:
- Fresh Next.js 15 project (the retired design-studio code remains in git history at commit `413148e`).
- PostgreSQL schema (migrations 0001–0005): users and sessions, organisations, settings, departments,
  members, roles and permissions, invitations, plans, subscriptions, feature overrides, support
  access grants, files, notifications, audit log.
- Row-level security on every organisation table; restricted `procure_app` database role; trusted SQL
  functions for registration, invitations and slug lookup; organisation type/status/demo flag
  changeable only in platform context; plan changes only in platform context.
- Append-only, hash-chained audit log (blocked for updates and deletes even for the owner role).
- Edition rules: councils get VIYA companion features and never purchase orders/invoices/payments;
  companies never get VIYA; "other" organisations get neither by default.
- Authentication (Better Auth): email + password, database sessions, rate limits per IP
  (5 sign-in or sign-up attempts per minute).
- Organisation registration wizard (Council / Private company / Other), organisation switcher,
  invitations by link, multiple roles per member with department, suspend/reactivate, roles and
  permissions editor, departments, organisation profile, financial settings, logo upload (type checked
  from file content), audit log viewer with filters and CSV export (formula-injection safe),
  notifications page, search, help centre, light/dark theme.
- OceanX platform area: organisations, suspend/activate with reason, subscriptions, plans and
  features editor, per-organisation feature overrides (edition rules enforced), time-limited
  read-only support access that the customer sees in their audit log, platform audit log.
- Tests: 28 integration tests on real PostgreSQL (tenant isolation, default deny, cross-tenant
  writes, composite foreign keys, app-role limits, audit immutability and hash chain, protected
  fields, editions, permissions, invitations, suspension, multi-organisation users) and 7 end-to-end
  browser tests.

Fixed during testing:
- A member of two organisations could see their own membership row from the other organisation
  while inside one organisation (policy tightened in migration 0004; regression test added).
- Suspended members saw "not found" instead of a clear "access suspended" message.
- Parallel queries inside one transaction (made sequential).

Known limitations (planned):
- Email is not connected: invitations are shared as links; email verification and password reset
  are not available yet (needs an email service and sending domain).
- The platform area uses the normal sign-in plus a staff list; a separate session cookie and
  two-factor authentication are planned for Phase 8.
- Uploaded files are stored in the database (only organisation logos in Phase 1); private object
  storage (Cloudflare R2/S3) will replace it before the pilot.

## 2026-12-08 — Phase 0: architecture and documentation

- Inspected the available repositories (`keyolhube`, `oceanx-pos`, `oceanstudio`); no existing
  procurement code.
- Added project documentation: PROJECT_OVERVIEW, ARCHITECTURE, DATABASE_SCHEMA, SECURITY,
  DESIGN_SYSTEM, DEVELOPMENT_ROADMAP and this CHANGELOG.
- No application code yet. Waiting for the founder's approval of the architecture and the
  decisions listed at the end of DEVELOPMENT_ROADMAP.md.
