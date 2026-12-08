# OceanX Procure — Project Overview

**Every Purchase. Under Control.**

OceanX Procure is a multi-tenant SaaS platform for procurement, activity-based budget management and
financial control. It connects budgets, activity codes, purchase requests, approvals, suppliers,
quotations, purchase orders, receiving, invoices, payment tracking and reporting in one place.

- **Company:** OCEANX
- **Initial market:** Maldives (island and atoll councils, resorts, hotels, corporate offices,
  construction companies, NGOs). International expansion later.
- **Status:** Phase 0 (architecture and documentation). No application code has been written yet.

## Editions

One platform, configured per organisation. Never two separate apps.

| | Council Edition | Business Edition | Other Organisation |
| --- | --- | --- | --- |
| Who | Island and atoll councils | Private companies, resorts, hotels | Future customers (NGOs, etc.) |
| Official system | **VIYA** (government) | OceanX itself | Decided by enabled features |
| OceanX role | Internal companion: requests, budgets, approvals, quotations, tracking | Complete procurement lifecycle | Configured per organisation |
| Purchase orders | Records the **VIYA PO reference** only; never issues an official PO | Creates and issues POs (PDF) | Only if the feature is enabled |
| Payment vouchers | Records the **VIYA PV reference** and internal status only | Records payments against invoices | Only if enabled |
| Invoices | Internal status tracking only | Full invoice management and three-way matching | Only if enabled |
| VIYA fields | Yes | **Never shown** | Never, unless the organisation is a council |

OceanX does not connect to VIYA, does not assume VIYA has an API, and never claims to replace it.
Council staff type VIYA reference numbers in by hand for internal visibility. Every internal record
in the Council Edition is labelled "Internal management record".

## What success looks like

An organisation can create its annual budget, configure activity codes, assign budget owners, submit
purchase requests, check budget availability, route requests to the right approvers, collect and
compare quotations, make an authorised supplier decision, track orders, deliveries, invoices and
payments, monitor available budget, analyse spending, and see the complete history of every purchase.

## Documents

| Document | What it covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Technology choices, structure, editions, workflows, money handling |
| [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) | Tables, relationships, constraints, budget ledger |
| [SECURITY.md](SECURITY.md) | Authentication, tenant isolation, permissions, audit log, files |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Visual identity, tokens, components |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Phases 0–8, Phase 1 plan, risks and open decisions |
| [CHANGELOG.md](CHANGELOG.md) | What changed, when |

## Ground rules (from the product brief)

No fake functionality presented as real. No hard-coded dashboard figures. No floating-point money.
No mixing of organisation data. No mixing of VIYA council workflows with business workflows. No
official council POs or PVs. No AI approving anything. Every schema change through a migration. Every
sensitive action audited. Nothing called "production-ready" until security and functional testing
are complete.
