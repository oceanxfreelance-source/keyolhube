# Development Roadmap

Built in controlled phases. Each phase ends with: automated tests passing, a deployed preview,
documentation updated, and a short report to the founder of what works and what does not.

## Phase 0 — Inspection and architecture ✅ (this document set)

### Repository inspection (December 2026)

| Repository | What it is | Decision |
| --- | --- | --- |
| `keyolhube` (branch `claude/relaxed-planck-dfr4lk`) | The retired OceanX Design Studio: Next.js 15, React 19, TypeScript, Tailwind 4, Drizzle ORM, Better Auth, Neon PostgreSQL, Vitest, Playwright. Its Vercel project is being deleted by the founder. | **Proposed home for OceanX Procure.** Reuse the toolchain knowledge (same stack works), but start the application code fresh; the design-studio code is preserved in git history under a tag (`design-studio-final`). Also remove a 5 MB `eng.traineddata` file that was committed by accident. |
| `oceanx-pos` | Separate product: restaurant and café SaaS (Fastify + React + PostgreSQL). | Not touched. Its two-domain pattern (business users vs. super admin with separate cookies) is mirrored in our platform-owner design. |
| `oceanstudio` | The founder's surf-photography website. | Not touched. |

No existing procurement code, database or routes exist, so nothing working is overwritten.

## Phase 1 — Foundation ✅ (December 2026; see CHANGELOG for details and known limitations)

Goal: a polished, secure base that every later module plugs into.

| # | Deliverable | Done when |
| --- | --- | --- |
| 1.1 | Fresh Next.js 15 + TypeScript strict + Tailwind 4 project; lint, format, test setup; CI checks | `npm run check` (typecheck, lint, unit tests) passes |
| 1.2 | Database: Neon project `oceanx-procure` with a development branch; migrations for platform, organisations, members, roles, permissions, plans, subscriptions, settings, files, audit, notifications; the two database roles; RLS on every tenant table | Migrations apply cleanly to an empty database |
| 1.3 | Tenant-scoped data access (`withTenant`) and `requireOrgAccess` guard | Isolation tests (SECURITY.md §9.1–2) pass on real PostgreSQL |
| 1.4 | Design system components and the application shell (header, sidebar driven by edition + entitlements + permissions, breadcrumbs, org switcher, theme toggle, notification bell placeholder that is clearly empty) | Visual review screenshots approved |
| 1.5 | Authentication: sign up, sign in, sign out, email verification, password reset, rate limits | E2E tests pass |
| 1.6 | Organisation registration wizard: type (Council / Private Company / Other), name, currency, time zone, financial-year start, logo; seeds default roles, settings and the starter plan | A council and a company can each be created and see different navigation |
| 1.7 | Members: invitations by email link, roles (multiple), department scope, suspend/reactivate, users in several organisations, switching | Permission matrix tests pass |
| 1.8 | Roles and permissions editor | Changes are audited |
| 1.9 | Organisation settings (profile, logo, currency, time zone, numbering formats, approval policy defaults) | Audited |
| 1.10 | Audit log viewer (filters, export CSV) with append-only enforcement and hash chain | Tests SECURITY.md §9.3 pass |
| 1.11 | Platform-owner area: separate login, organisation list, suspend/activate, plans and features editor, subscription assignment, usage counts, platform audit, support-access grants | Platform staff cannot read tenant data without a grant (test) |
| 1.12 | Edition guards and entitlement service with database triggers | Tests SECURITY.md §9.6 pass |
| 1.13 | Deployed preview on Vercel with a clearly labelled demo organisation of each type | Founder can click through |

Out of scope for Phase 1: budgets, requests, procurement, finance modules (their menu items are
hidden until built; nothing pretends to work).

## Phase 2 — Budgets and activity codes ✅

Financial years, activity codes (free format, sub-activities), departments, projects, cost centres,
budgets and budget lines, owners, revisions, supplementary allocations, transfers, freeze/close, the
budget ledger and balance calculations, overspending warn/block, budget dashboards and tables.
Heavy unit and property-based tests on the calculations, including the worked example in
ARCHITECTURE.md §7.

## Phase 3 — Purchase requests and approvals ✅

Multi-item requests, drafts, documents, submission with budget check, state machine and timeline,
approval workflow builder (conditions, sequential/parallel steps, named/role/department-head/budget
owner assignees, delegation, backup, emergency route, budget exceptions), approval inbox,
self-approval prevention, in-app notifications.

## Phase 4 — Procurement ✅

Suppliers (with protected bank details), RFQs, manual quotation entry with attachments, side-by-side
comparison, recommendation and authorised selection with reasons, council VIYA reference recording
and internal procurement tracking.

## Phase 5 — Purchase orders and receiving ✅

Business POs (approval, numbering, PDF template, issue), goods receiving with partial deliveries,
acceptance/rejection, photos, disputes and returns. Council: internal delivery tracking only.

## Phase 6 — Finance ✅

Business invoices, verification, three-way matching flags, duplicate detection, payments (full,
partial, multiple, voiding with reason), outstanding balances and overdue tracking. Council internal
finance status with VIYA PV references. Budget expenditure recognition wired to the ledger.

## Phase 7 — Analytics and reporting ✅

Role dashboards (management, procurement, finance, approver, employee) from live data, the report
centre (budget allocation and utilisation, activity-code, department, project, monthly and annual
spending, request, approval and procurement performance, supplier comparison and performance, PO,
receiving, invoice, outstanding payments, payment history, audit), CSV/Excel/PDF exports, all
permission- and tenant-scoped.

## Phase 8 — Polish and release preparation (in progress)

Responsive and accessibility pass, error/empty/loading states everywhere, security testing
(including an external review), load testing, backup and restore drill, deployment and user
documentation, help centre content.

## Phase 9 — Asset inventory and stock ✅

Fixed asset register with depreciation, moves, maintenance and disposal; consumable stock with
receipts, issues, adjustments, average cost and reorder alerts. Both editions.

## Phase 10 — Sole proprietorship edition and approvals switch ✅

Sole proprietorship organisation type; the owner can switch approvals off for non-council organisations
(always on for councils). Every waived approval is logged.

## Next phases (agreed December 2026)

- **Phase 11 — Sales and customers:** customers, products and services, quotes, sales invoices
  with Maldives GST/TGST (PDF), receipts, credit notes, statements, aged receivables.
- **Phase 12 — Accounting:** chart of accounts, automatic double-entry from purchases, sales,
  payments, assets and stock; journals; bank accounts with statement import and reconciliation;
  profit and loss, balance sheet, trial balance, cash flow, GST return figures.
- **Phase 13 — People and payroll:** staff records, leave, monthly payroll with pension, payslips.
- **Phase 14 — Advanced extras:** expense claims, recurring invoices, project profitability,
  multi-currency, business-health dashboard.

Councils keep exactly the Council Edition; none of these change council workflows.

## Status after Phase 11 (December 2026) — what is built and what is not

Built and tested (unit, integration on real PostgreSQL, and browser tests): every module in Phases
1–11 as described in CHANGELOG.md.

Not built yet, or simplified (nothing below is shown in the product as if it worked):

| Item | Status |
| --- | --- |
| Email (invitations, password reset, notifications by email) | Not connected. Invitations are copy-paste links; notifications are in-app only. Needs an email service and a domain. |
| File storage | Files are stored in the database (max 4 MB each). Move to private object storage before real volumes. |
| Platform-owner two-factor login | Uses normal sign-in plus a staff list. Planned. |
| Parallel approval steps, emergency route | Steps run in sequence; "all must approve" covers most parallel needs. |
| Supplier performance scoring, returns/disputes workflow, project and activity-code report variants | Not built. Data needed for them is recorded. |
| Stock: multiple stores/locations with transfers, barcode scanning, automatic reorder requests; assets: other depreciation methods, revaluation, scheduled maintenance reminders | Not built. One store per item; straight-line depreciation only. |
| Multi-currency | Each organisation works in its base currency; no exchange rates yet. |
| Sales: recurring invoices, emailing invoices, online card payments, multi-currency invoices; accounting ledger | Not built yet. Recurring invoices are Phase 14; the general ledger is Phase 12. |
| Billing (taking subscription payments) | Plans and entitlements work; collecting money is not built. |
| External security review, load test, backup/restore drill | Not done. Required before real customer data. |



| Risk / decision | Impact | Proposed handling |
| --- | --- | --- |
| **Hosting plan terms.** Vercel's free Hobby plan is for non-commercial use. | Running paying customers on it breaks the terms. | Build and pilot on free tiers; move to Vercel Pro (about USD 20/month) and a paid Neon plan before the first paying customer. |
| **Free database limits.** Neon free: 0.5 GB storage, short restore window. | Enough for development and a pilot, not for production data. | Paid plan plus nightly backups before real customer data (SECURITY.md §10). |
| **File storage.** Needs private object storage (Cloudflare R2 has a generous free tier but needs an account and card on file). | Without it, files would bloat the database. | Development uses database storage behind the same interface; switch to R2/S3 before the pilot. Founder action needed. |
| **Email.** Invitations and password resets need a sending service and a domain. | Without it, invitations only work as copy-paste links. | Phase 1 shows the invite link to the admin; add Resend (free tier) once a domain is chosen. Founder action needed. |
| **VIYA assumptions.** Councils' internal procedures differ and VIYA terminology must be right. | Wrong labels erode trust with councils. | All council workflows are configurable; validate terminology with one pilot council early (Phase 3–4). |
| **Scope size.** This is a large product. | Risk of half-finished modules. | Strict phase gates; hidden (not fake) menu items for unbuilt modules. |
| **Single developer tool.** The founder relies on the AI to fix problems. | Hard-to-debug code is dangerous. | Small modules, strong typing, tests on every critical path, plain-language docs and a CHANGELOG. |
| **Supabase vs Neon + Better Auth.** | Changes the auth layer only. | Recommend Neon + Better Auth (ARCHITECTURE.md §1). Founder to confirm. |
| **Data residency.** Some councils may require data stored in a particular region. | Possible procurement blocker. | Neon region chosen at project creation (Singapore is closest to the Maldives); confirm requirements with the first council. |

## Decisions needed from the founder before Phase 1

1. Approve the architecture (Neon + Better Auth, or switch to Supabase).
2. Confirm OceanX Procure replaces the design-studio code in the `keyolhube` repository (old code kept
   in git history), or name another repository.
3. Default currency MVR and time zone Indian/Maldives for new organisations — confirm.
4. Database region: Singapore (closest) — confirm.
