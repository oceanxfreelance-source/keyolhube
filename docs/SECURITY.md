# Security

> **Phase 1 implementation notes (December 2026).** Implemented as described below, with these
> differences, all planned for later phases: email verification and password reset are off until an
> email service is configured; the platform area uses the normal session plus the `platform_staff`
> list (the separate cookie and 2FA come in Phase 8); files are stored in the database behind the
> storage interface; rate limits apply per client IP as reported by the hosting platform. RLS is
> enabled but not `FORCE`d: the app role is never the table owner, and the trusted `SECURITY DEFINER`
> functions (registration, invitations, audit hash chain) rely on running as the owner.

Security is part of the design, not a later task. The platform is **not** to be called
production-ready until the tests listed in section 9 pass and an independent review has been done.

## 1. Authentication

- **Better Auth** with email and password (minimum 10 characters, checked against common-password
  lists), email verification, password reset and secure HTTP-only, `SameSite=Lax`, `Secure` session
  cookies. Sessions are stored server-side and can be revoked.
- Later: Google / Microsoft sign-in and two-factor authentication (TOTP), with 2FA enforceable per
  organisation.
- Sign-in, password reset and invitation endpoints are **rate limited** per IP and per email.
- The platform-owner area (`/platform`) uses a **separate cookie** scoped to `/platform` with
  `SameSite=Strict`, its own staff list, and requires 2FA once available.

## 2. Tenant isolation — two independent layers

**Layer 1: application checks.** Every server action and API route starts with
`requireOrgAccess(orgSlug, permission)`, which loads the session, confirms an **active** membership in
an **active** organisation, and checks the permission. No action exists without this call; a lint
rule and a test enforce it.

**Layer 2: PostgreSQL row-level security (RLS).**

- The application connects as a database role (`procure_app`) that is **not** the table owner and
  does **not** have `BYPASSRLS`. Migrations run as a separate owner role.
- Each request runs inside a transaction that first sets
  `set_config('app.org_id', <org uuid>, true)` and `set_config('app.user_id', <user uuid>, true)`
  (transaction-local, so connection pooling cannot leak them).
- Every organisation-owned table has RLS **enabled and forced**, with policies like:

```sql
create policy tenant_isolation on purchase_requests
  using (org_id = current_setting('app.org_id', true)::uuid)
  with check (org_id = current_setting('app.org_id', true)::uuid);
```

- If the setting is missing, `current_setting(..., true)` returns null and **no rows match**: the
  default is deny.
- Composite foreign keys `(org_id, parent_id)` stop a row from referencing another organisation's data.

So even if application code forgets a `where org_id = ...`, the database still returns nothing from
other organisations. Exports, search, reports and file downloads all go through the same scoped
connection.

## 3. Permissions (RBAC)

- Permissions are fine-grained keys (`requests.create`, `requests.view_department`,
  `approvals.act`, `budgets.manage`, `suppliers.manage`, `quotations.decide`, `po.issue`,
  `invoices.verify`, `payments.record`, `audit.view`, `settings.manage`, `members.manage`, ...).
- Roles bundle permissions; organisations start from templates (Owner/Administrator, Manager,
  Department Head, Approver, Procurement Officer, Finance Officer, Receiving Officer, Employee) and
  can edit them. Members can hold several roles, optionally limited to a department.
- **Separation of duties defaults:** no self-approval; the person who records a payment cannot verify
  the same invoice; finance cannot select suppliers unless explicitly granted. Changing these defaults
  is an audited administrator action.
- The browser only receives permissions to show or hide buttons; **every action is re-checked on the
  server**.

## 4. Edition separation as a security property

Council-only and business-only features are enforced by entitlement checks on the server and by
database triggers (ARCHITECTURE.md §4). A council organisation cannot create an OceanX purchase order
or invoice; a company cannot store VIYA references, at the database level.

## 5. Audit log

- `audit_logs` is **append-only**: the app role has `INSERT` and `SELECT` only; a trigger blocks
  `UPDATE` and `DELETE` for everyone except a break-glass role that is never used by the app.
- Each entry stores actor, organisation, action, record type and id, before/after values for
  sensitive fields, comment, IP, user agent and time, plus a **hash chain** (`prev_hash`, `hash`) per
  organisation, so tampering with history can be detected.
- Entries are written **in the same transaction** as the change. If the audit write fails, the
  change fails.
- Audited: budget changes, approvals and rejections, request changes, supplier changes, quotation
  decisions, PO changes, receipts, invoice verification, payments, role and permission changes, member
  access changes, settings changes, support-access grants and every platform-staff action.

## 6. Platform owner and support access

Platform staff manage organisations, plans and subscriptions without reading customer records. To
look inside an organisation for support, a **support access grant** (reason, read-only, expiry) is
required. While it is active, staff use the same RLS-scoped connection as a member would, every view
is logged, and the organisation's administrators can see the grants and the log.

## 7. Files

- Private storage only; keys contain the organisation id and a random UUID.
- No public URLs. Downloads go through `/api/files/:id`, which checks membership and the right to see
  the linked record, then streams the file (or issues a signed URL valid for about a minute).
- Uploads: allow-list of types (PDF, images, Office documents, CSV), verified by file signature
  (magic bytes), not just the extension; size limit (default 20 MB, configurable per plan); SHA-256
  stored; filenames sanitised; images re-encoded to strip metadata. Malware scanning is an open item
  for later.

## 8. General web security

- Zod validation of every input on the server; parameterised queries only (Drizzle).
- CSRF: server actions use same-origin checks; cookies are `SameSite`.
- Security headers: Content-Security-Policy, HSTS, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy`.
- Errors shown to users are generic; details go to structured server logs (no secrets or personal
  data in logs).
- Secrets live only in environment variables (Vercel and Neon), never in the repository or the
  browser bundle. A check fails the build if a secret-looking value is referenced from client code.
- Supplier bank account numbers are encrypted at rest (application-level encryption with a key held in
  an environment variable) and shown masked unless the user has a specific permission.
- Dependencies: lockfile committed, `npm audit` in CI, minimal dependency list.

## 9. Required security tests (automated)

Run against a real PostgreSQL database:

1. A user in organisation A cannot read, list, search, export, download files from, or modify
   anything in organisation B, by direct ID, through every API route and server action.
2. With the tenant setting missing, every RLS table returns zero rows.
3. The app role cannot update or delete `audit_logs` or `budget_ledger`.
4. Each permission is required for its action (a matrix test per role).
5. Self-approval is refused; delegation and backup routes work.
6. Council organisations cannot create POs or invoices; non-council organisations cannot create VIYA
   references (database and API).
7. Suspended members and suspended organisations lose access immediately.
8. Rate limits trigger on repeated sign-in attempts.

## 10. Backups and recovery

- Neon keeps point-in-time restore history (length depends on the plan: short on free, longer on
  paid). Before real customer data goes in: a paid plan with at least 7 days of history, a nightly
  logical backup (`pg_dump`) to separate storage, and a tested restore procedure written in a runbook.
- Files: versioning on the storage bucket.
- Recovery objectives to agree before launch (for example: lose at most 24 hours of data, restore
  within 4 hours).
