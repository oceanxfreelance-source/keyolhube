# Architecture

Written for a founder who is not a programmer: each decision says **what** we chose and **why**.

## 1. Technology stack

| Layer | Choice | Why |
| --- | --- | --- |
| App framework | **Next.js 15 (App Router), React 19, TypeScript (strict)** | One codebase for pages and server logic; the stack the brief asks for; deploys to Vercel. |
| Styling | **Tailwind CSS 4** with our own component library (see DESIGN_SYSTEM.md) | Consistent look without a generic admin template. |
| Database | **PostgreSQL 16** — **Neon** (managed, free tier to start) | Real relational database with row-level security, `numeric` money and transactions. Neon gives free database *branches* for safe testing. |
| Database access | **Drizzle ORM** + hand-reviewed SQL migrations | Typed queries; every schema change is a versioned migration file. |
| Authentication | **Better Auth** (open source, runs inside our app, users stored in our database) | Email/password now; Google/Microsoft sign-in and 2-factor later. No extra paid service, no lock-in. |
| Validation | **Zod** on every server action and API route | The server never trusts the browser. |
| Money arithmetic | PostgreSQL `numeric` + **big.js** in TypeScript | Exact decimal maths; floats are never used for money. |
| Files | Storage layer with a swappable driver: **private object storage (Cloudflare R2 or S3)**; database storage only for local development | Files are always served through a permission check, never by public URL. |
| PDF (purchase orders, reports) | **pdf-lib** on the server | Proven, no browser required. |
| Charts | **Recharts** | Mature React charting. |
| Tests | **Vitest** (unit and integration against a real PostgreSQL), **Playwright** (end-to-end) | Tenant isolation and permissions are tested against a real database, not mocks. |
| Hosting | **GitHub → Vercel**; database on **Neon** | The brief's preferred deployment. |

### Why not Supabase?

The brief allows "Supabase Auth or an equivalent". Neon + Better Auth is the equivalent we recommend:

1. **Already connected here.** Neon and Vercel are connected to this workspace, so the AI can create
   databases, run migrations and deploy for you. Supabase is not connected, so you would have to do
   those steps by hand.
2. **Free projects don't go to sleep for good.** Supabase's free tier pauses a project after a week
   without use; Neon only sleeps the compute and wakes in about a second.
3. **No lock-in.** Our row-level security uses plain PostgreSQL features and works on any Postgres host.

If you prefer Supabase, everything except the auth layer carries over. Decide before Phase 1 starts.

## 2. Code structure

One Next.js app, organised by business module. Each module owns its pages, server actions, queries,
validation schemas and tests.

```
src/
  app/
    (marketing)/            public pages, sign-in, registration
    (app)/[org]/            the organisation workspace (one URL prefix per organisation)
      overview/  requests/  approvals/  procurement/  quotations/  suppliers/
      purchase-orders/  receiving/  invoices/  payments/  budgets/  activity-codes/
      departments/  projects/  reports/  documents/  audit/  settings/
    platform/               OceanX platform-owner administration (separate security domain)
    api/                    file downloads, exports, auth endpoints
  modules/                  business logic per module (no React here)
    organisations/ access/ budgets/ requests/ approvals/ suppliers/ rfq/ orders/
    receiving/ invoices/ payments/ documents/ notifications/ audit/ reports/ platform/
  db/                       schema, migrations, tenant-scoped database access
  ui/                       design-system components
  lib/                      money, dates, ids, errors, logging
docs/                       this documentation
tests/                      unit, integration (real Postgres), end-to-end
```

**Rule:** pages never talk to the database directly. They call module functions, which always run
inside a tenant-scoped database session (see SECURITY.md).

## 3. Multi-tenancy

- Every organisation-owned row has an `org_id` column (foreign key, indexed, part of the uniqueness rules).
- Users are global; access comes from `organisation_members` (one row per user per organisation).
  A user can belong to several organisations and switch between them.
- Every request resolves the organisation from the URL (`/[org]/...`), checks membership and
  permission on the server, then opens a database transaction that tells PostgreSQL which
  organisation it is acting for. **PostgreSQL row-level security then hides every other
  organisation's rows**, even if the application code has a bug.

Details in SECURITY.md.

## 4. Keeping the Council and Business editions apart

Three layers, so a mistake in one is caught by another:

1. **Organisation type** (`council`, `business`, `other`) is chosen at registration. Changing it
   later is a platform-owner action, audited.
2. **Feature entitlements.** Each module and capability has a key (`purchase_orders`,
   `invoices`, `three_way_match`, `viya_references`, `council_internal_po_tracking`, ...). The
   organisation's type and plan decide which keys are on. Navigation, pages, server actions and
   reports all check the same entitlement function (`hasFeature(org, key)`) on the server.
3. **Database guards.** Triggers refuse to insert a purchase order or invoice for a council
   organisation, and refuse VIYA references for anything that is not a council. So even a coding
   mistake cannot create an "official" council PO in OceanX or a VIYA field for a company.

| Feature key | Council | Business | Other |
| --- | --- | --- | --- |
| `viya_references` (manual VIYA PO/PV numbers) | ✅ | ❌ never | ❌ never |
| `purchase_orders` (issue POs, PDF) | ❌ never | ✅ | opt-in |
| `invoices`, `three_way_match` | ❌ never (internal status tracking instead) | ✅ | opt-in |
| `council_finance_tracking` (internal payment status + VIYA PV ref) | ✅ | ❌ never | ❌ |
| `payments` (record payments against invoices) | ❌ (uses council finance tracking) | ✅ | opt-in |
| Budgets, activity codes, requests, approvals, suppliers, RFQs, quotations, receiving, reports, audit | ✅ | ✅ | ✅ (by plan) |

Council screens carry a visible "Internal management record — official processing in VIYA" label.

## 5. Workflows as state machines

Every document with a status (purchase request, RFQ, PO, receipt, invoice) has a written transition
table in code, for example:

```
purchase_request: draft → submitted → under_review → awaiting_approval → approved → sent_to_procurement → in_procurement → completed
                  awaiting_approval → changes_requested → submitted
                  awaiting_approval → rejected
                  draft|submitted|changes_requested → cancelled
```

Status changes only happen through one server function per document type, which checks the
transition is allowed, checks the user's permission, writes the change, records the history entry and
the audit entry, and sends notifications, all in one database transaction. The database also has a
`CHECK` constraint on allowed status values.

## 6. Approval engine

- An organisation defines **approval workflows**. Each has **conditions** (amount range, department,
  activity code, project, category, request type, priority) and ordered **steps**.
- Each step has **assignees**: a named user, a role, "department head of the request's department",
  or "budget owner of the activity code"; and a **mode**: *any one* or *all* (parallel).
- When a request is submitted, the engine picks the matching workflow (most specific wins, then
  priority order) and **snapshots** the route into `approval_assignments`, so later rule edits do not
  change requests already in progress.
- Self-approval is blocked by default (the requester is skipped and a backup approver is used; if
  none exists, the request goes to the administrator to reassign).
- Delegation (approver away from date X to Y), backup approvers, escalation after N days, emergency
  routes and budget-exception approval are part of the model from the start; escalation timers run on
  a scheduled job in a later phase.
- Admins edit workflows in a visual step builder, with a "test this rule" preview.

## 7. Budget engine (core differentiator)

Budgets are a **ledger**, not a set of numbers that get overwritten. Every movement is an entry:
allocation, revision, supplementary allocation, transfer in/out, commitment, commitment release,
expenditure, payment. Balances are calculated from the entries, so they can always be explained and
audited.

```
current allocation  = original + revisions + supplementary + transfers in − transfers out
requested           = submitted requests not yet approved            (shown, not deducted)
commitment          = approved purchases, minus amounts already recognised as expenditure
actual expenditure  = amounts recognised as spent
available           = current allocation − commitment − actual expenditure
paid / unpaid       = payments recorded against the actual expenditure
```

Worked example from the brief: allocation MVR 100,000; approved purchase MVR 30,000; MVR 20,000 of it
paid. Then the outstanding commitment is 10,000, actual expenditure is 20,000, and available is
100,000 − 10,000 − 20,000 = **70,000**. The paid 20,000 is never counted twice.

When expenditure is recognised is configurable per organisation: on invoice approval (Business
default) or when a payment is recorded (Council default, since invoices are handled in VIYA).

Overspending: per budget line, *warn* or *block* (hard limit), plus budget freeze and closure.
Budget-exception approval routes through the approval engine.

## 8. Money, currency, dates

- Money columns are `numeric(18,2)` (rates `numeric(18,6)`), always with a `currency` column (ISO
  4217, e.g. MVR, USD). The organisation has a base currency; foreign-currency documents store the
  exchange rate used.
- Financial years have configurable start and end dates (not assumed to be January–December).
- Timestamps are stored in UTC (`timestamptz`); displayed in the organisation's time zone
  (default `Indian/Maldives`).

## 9. Documents and files

Files go to private storage with keys like `org/<org_id>/<record-type>/<uuid>`. Downloads go
through `/api/files/<id>`, which checks organisation membership and the user's right to see the
linked record before streaming the file. Type sniffing (not just the file extension), size limits,
upload history and retention settings are included.

## 10. Notifications

In-app notification centre from Phase 3; email through a transactional email service (for example
Resend) once a sending domain is set up. Approval history never depends on email.

## 11. AI (later)

The data model stores documents and extracted fields separately with a `confirmed_by` user, so AI
extraction of quotations and invoices can be added later as suggestions a human must confirm. AI
never approves, selects suppliers or records payments.

## 12. Subscriptions

`plans`, `plan_features`, `subscriptions` and per-organisation overrides drive the entitlements in
section 4. Prices and limits are data, editable by the platform owner, not code. No payment gateway
until a provider is chosen.

## 13. Platform owner area

`/platform` is a separate security domain with its own session cookie and its own staff accounts
(not organisation users). It can list organisations, manage plans and subscriptions, suspend or
activate organisations and see usage. It **cannot** read an organisation's records unless a
**support access grant** is created (reason, time limit, read-only by default), and every grant and
every access is logged where the customer's administrator can see it.
