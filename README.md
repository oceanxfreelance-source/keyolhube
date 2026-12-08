# OceanX Procure

**Every Purchase. Under Control.** Enterprise procurement, activity-based budget management and
financial control SaaS by OCEANX. See [`docs/PROJECT_OVERVIEW.md`](docs/PROJECT_OVERVIEW.md).

**Status:** Phase 1 (foundation) complete. Budgets, purchase requests and the other modules come in
Phases 2–7 ([`docs/DEVELOPMENT_ROADMAP.md`](docs/DEVELOPMENT_ROADMAP.md)). Not production-ready yet.

## Run it locally

Requirements: Node 22, PostgreSQL 16 (installed in the development container).

```bash
npm install
npm run db:local          # start PostgreSQL, create the procure and procure_test databases
cp .env.example .env.local  # then set BETTER_AUTH_SECRET to a long random value
npm run db:migrate        # apply migrations as the owner role
npm run seed:demo         # optional: two clearly labelled demo organisations (prints the demo password)
npm run dev               # http://localhost:3000
```

Make an account an OceanX platform owner (there is deliberately no web button for this):

```bash
npm run platform:grant -- someone@example.com owner
```

## Checks

```bash
npm run check             # types, lint, unit + integration tests (real PostgreSQL)
npm run test:e2e          # browser tests against the running app (E2E_BASE to test elsewhere)
```

## How it is built (short version)

- Next.js 15 + TypeScript + Tailwind 4; PostgreSQL (Neon in production) through Drizzle ORM.
- Every organisation-owned table has row-level security; the app connects as a restricted role and
  sets the organisation per transaction (`src/db/index.ts`). Pages call `requireOrg()` /
  `orgPage()` before anything else (`src/modules/access/context.ts`).
- Council vs Business editions: `src/modules/access/catalog.ts` (features, edition rules, permissions,
  plans, role templates) plus database guards.
- Audit log: append-only and hash-chained in the database (`drizzle/0001_foundation.sql`).
- Migrations are plain SQL in `drizzle/`, applied in order by `scripts/migrate.ts`.
