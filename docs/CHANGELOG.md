# Changelog

All notable changes to OceanX Procure. Newest first.

## 2026-12-13 — Phase 11: sales and customers (companies and sole proprietors)

- **Customers** with codes, TIN, contact details, payment terms and credit limit; outstanding and
  overdue balances; a dated **customer statement** on screen and as PDF.
- **Products & services** price list with a unit, price and default tax rate.
- **Quotes** (QT-YYYY-NNNN, valid-until date, sent/accepted/declined) convert to invoices in one step.
- **Sales invoices** (SI-YYYY-NNNN, numbered only when issued) with discounts per line and
  **Maldives GST/TGST**: GST 8% and TGST 17% seeded for every company and sole proprietorship,
  plus zero-rated and exempt. Each line keeps the rate it was issued with. GST can only be charged
  once the organisation is marked GST registered with its TIN (Settings → Tax). PDFs print
  "TAX INVOICE" when registered, with both TINs and a tax summary per rate.
- **Credit notes** (CN-YYYY-NNNN) against an issued invoice, limited to its unpaid balance.
- **Receipts** (RC-YYYY-NNNN) record money received against an invoice; the database keeps the
  paid amount and status (Unpaid / Part paid / Paid) and refuses over-payment. Voiding a receipt
  needs a reason and reverses it.
- Issued documents are frozen by the database; drafts only can be edited or deleted; voiding needs a
  reason and is blocked once money is received or credited.
- New reports: sales by customer, aged receivables, GST summary (output tax less credit notes, and
  input tax from approved supplier invoices) and receipts register. "Owed to you" tile on the
  overview. Migration 0013; new permissions `sales.view/manage/issue/receipts` granted to owners,
  finance officers (all) and managers (view). Councils are unchanged and cannot use sales.
- PDFs now print a proper minus sign instead of "?" for negative amounts.

## 2026-12-13 — Phase 10: sole proprietorship edition and the approvals switch

- New organisation type **Sole proprietorship** (Sole Proprietorship Edition): the same modules as a private
  company, never any council feature.
- **Approvals switch** (Settings → Financial settings, owner only, migration 0012). Sole proprietors
  start with approvals off; companies start with them on. When off, requests, purchase orders,
  invoices and budget changes are approved as soon as they are submitted. Budget limits and the
  invoice three-way match still apply, and the audit log records each one as
  "approved without approval". Documents carry an `approval_waived` flag.
- The database still refuses a creator approving their own PO or invoice unless it is waived, and
  refuses a waiver while approvals are on. **Councils can never switch approvals off** (enforced in
  the database).

## 2026-12-13 — Phase 9: asset inventory and stock; visual refresh

- **Fixed asset register** (migration 0011): tagged assets (AST-YYYY-NNNN) with department,
  location, custodian, supplier and purchase-request link; straight-line depreciation calculated on
  demand with a yearly schedule; moves, status changes, maintenance log, attachments; disposal with
  gain/loss (separate `assets.dispose` permission). Append-only asset history.
- **Stock (consumables)**: items with units and reorder levels; receipts, issues to departments or
  people, and count adjustments with a reason. The database applies every movement, keeps the
  weighted average cost and refuses negative stock; levels cannot be edited directly.
- Low-stock tile on the overview; four new reports (asset register, disposals, stock on hand, stock
  used by department). Available in both editions (Professional plan and up, and Council).
- Visual refresh: brand mark, landing page with product screenshot, grouped sidebar, welcome
  banner, stat cards with icons, softer cards and badges. Fixed a duplicated "Line n:" prefix on
  invoice discrepancies and a banner layer that blocked the organisation menu.

## 2026-12-13 — Phase 8: documentation and release preparation

- README, roadmap, database schema index and this changelog brought up to date.
- New plain-language [USER_GUIDE.md](USER_GUIDE.md): how each edition works, step by step.
- Honest list of what must happen before real customers use the system (README and roadmap).

## 2026-12-13 — Phase 7: dashboards, reports, documents

- Overview dashboard from live data, different per role: approvals waiting, items to source, POs,
  invoices and payments due, the open year's budget split (spent / committed / available) and
  spending by month; councils see a VIYA pipeline.
- Report centre: budget utilisation, spend by department, spend by supplier (business and
  council/VIYA versions), request cycle times, open commitments, VIYA status, payments register.
  Filters by financial year or date range. Access follows the report permissions.
- Exports to Excel (.xlsx), CSV (formula-injection safe) and PDF, generated on the server with no
  outside services. Every export is written to the audit log.
- Documents page: an organisation library (policies, contracts, templates) plus every file attached
  to records the user is allowed to see.

## 2026-12-13 — Phase 6: invoices and payments (Business Edition)

- Supplier invoices entered against an issued PO; automatic three-way match against PO prices and
  goods received. Differences are flagged, never approved automatically: approving a mismatched
  invoice needs a written reason (database-enforced) from someone other than the person who entered
  it (database-enforced). Duplicate supplier invoice numbers are refused.
- Approval records the spend against the budget and releases the matching commitment; cancelling an
  approved invoice reverses exactly that.
- Payments are records of money paid outside the system (bank, cheque, cash): partial and multiple
  payments, never more than outstanding, voiding with a reason. The system never moves money.
- Migration 0010. Councils can never have invoices or payments (database guard).

## 2026-12-13 — Phase 5: purchase orders and goods receiving

- POs drafted from the selected quotation, approved by someone other than the author (database
  CHECK), PDF generated on the server (watermarked until approved), issued, closed or cancelled.
- On PO approval the request's commitment becomes the PO total, checked against the budget.
- Goods receiving against PO lines (companies) or request items (councils), partial deliveries and
  rejections; receipts are append-only. Migration 0009; councils can never have POs (database guard).

## 2026-12-13 — Phase 4: suppliers, RFQs, quotations, council VIYA tracking

- Supplier register; bank details encrypted (AES-256-GCM), revealed only to finance and audited.
- Attachments on any record; downloads checked against access to the record.
- RFQs, quotations with lines, side-by-side comparison with factual flags (lowest, expired, over the
  approved amount, not compliant, supplier blocked). The system never picks a supplier: a person
  records the selection and a reason; a fuller reason is required when it is not the lowest.
- Council: VIYA reference numbers (PR, PO, GRN, PV, payment) and internal stages; a VIYA payment
  reference records the amount as spent and paid. Migration 0008.

## 2026-12-08 — Phase 3: purchase requests and approvals

- Multi-item requests with numbering, a controlled state machine and a timeline.
- Budget check on submit (block, or warn and mark as a budget exception); commitment on final
  approval; release on cancellation.
- Approval workflows chosen by amount, department, activity code, category, priority and budget
  exception; sequential steps, any-one or all-must-approve, delegation, owners as backup. The
  requester can never approve their own request. Migration 0007.

## 2026-12-08 — Phase 2: budgets

- Financial years, activity codes with sub-activities, projects, budget lines with owners and
  warn/block control, revisions, supplementary allocations and transfers (approved by a second
  person), freeze/close, and an append-only ledger from which every balance is computed.
  Migration 0006.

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
