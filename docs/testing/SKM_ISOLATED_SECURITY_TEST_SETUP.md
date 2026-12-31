# SKM isolated security-test environment

## Decision

Use a free, disposable local Supabase environment for database integration and authenticated security tests. Do not create a paid Supabase development branch. Do not point tests, Preview deployments, or fixtures at the production project.

The first implementation target is a local Supabase CLI stack on a developer machine or a disposable CI runner. Because the primary development laptop has limited memory (4 GB), start with the lightest viable local PostgreSQL/Supabase setup and avoid running unrelated containers. A PostgreSQL-only harness is acceptable for pure SQL checks, but it is not sufficient evidence for Supabase Auth/JWT behaviour unless the harness reproduces the actual request claims and role context.

## Repository inspection findings

- The application is React 19, TypeScript, Vite 6 and Supabase JS.
- `package.json` currently has only `dev`, `build`, `preview` and `typecheck`; no automated test script exists.
- No `package-lock.json` was found on the inspected branch. Do not switch CI to `npm ci` until a lockfile is generated, reviewed and committed.
- The existing GitHub workflow is `.github/workflows/meridian-ci.yml`. It runs on pushes to `main` and PRs targeting `main`, uses Node 22 and `npm install`, then typechecks/builds and checks PWA output.
- `supabase/config.toml` is currently absent.
- One existing SQL regression file exists: `supabase/tests/ma5_activity_history.sql`. It contains useful structural/privilege assertions but does not establish the authenticated cross-tenant role matrix.
- There are 69 SQL files in `supabase/migrations`.

## Migration replay blocker — do not bypass

The existing migration filenames use an eight-digit date followed by an underscore and a six-digit sequence, for example:

```text
20261212_000001_identity_business_foundation.sql
20261213_000008_stage_2_4_2_purchase_plan_operations.sql
20261213_000008_stage_2_4_3_purchase_orders_receiving.sql
```

There are repeated date prefixes across the directory (including multiple files with the same date and different sequence suffixes). Supabase CLI migration replay expects a unique migration version prefix; these names must be checked against the exact CLI parser and the live migration history before any local replay is attempted. Do not rename or rewrite historical migration files blindly: doing so can break correspondence with migrations already applied to the connected production database.

**Required safe resolution:**
1. Read the live migration history without applying or changing anything.
2. Confirm how the currently installed Supabase CLI parses these filenames.
3. Compare every repository migration to the live migration history and identify missing, duplicate, or differently versioned entries.
4. Design a one-time, non-production-only replay manifest or a controlled baseline/squash strategy. Preserve the original SQL and ordering; do not modify production migration history as part of test setup.
5. Prove a clean database can be created and upgraded from the agreed baseline before adding authenticated integration tests.

Until these checks pass, do not run `supabase db reset`, `supabase test db`, or any command that applies the full migration directory to a database.

## Security fixture design

After migration replay is reliable, create deterministic fixtures only in the disposable local database:

- Tenant A and Tenant B, each with its own business.
- Tenant A: owner, admin, manager, accountant and staff.
- Tenant B: owner, admin, manager, accountant and staff.
- One authenticated user who is not a member of either tenant.
- Anonymous request context with no authenticated user ID.
- Active and inactive locations; products and catalogue associations scoped to each business; purchase orders, supplier invoices, supplier payments and cash accounts scoped to the correct tenant.

Use non-production UUIDs and synthetic names. Never import production customer, supplier, staff, sale, purchase or inventory rows.

## Required authenticated test matrix

Each test must exercise the real database policy/RPC boundary with the relevant JWT claims, not merely execute as postgres or a service role.

1. Anonymous caller cannot read or mutate tenant data or execute protected commands.
2. Authenticated non-member cannot read or mutate either tenant.
3. Tenant A user cannot read or mutate Tenant B records by substituting business, product, location, order, invoice or cash-account IDs.
4. Staff and accountant cannot call manager-only inventory/purchasing commands.
5. Manager cannot call owner/admin-only business administration commands.
6. Inactive or foreign locations are rejected by stock and receiving operations.
7. Direct table INSERT/UPDATE/DELETE attempts are rejected where mutations must go through controlled RPCs.
8. Mismatched tenant IDs, malformed identifiers, invalid quantities and stale snapshots are rejected.
9. Rejected commands leave no partial side effects: compare stock, movement ledger, purchase received quantities, supplier balances, cash balances and audit history before/after.
10. Valid owner/admin/manager/accountant/staff workflows succeed only where the documented role matrix allows them.

Every negative test should assert both the expected error and the absence of side effects. Add concurrency tests for opposing transfers after the deterministic lock-ordering decision is implemented.

## Environment and secret rules

- Local database/Auth credentials must be generated for the disposable environment only.
- Never store service-role keys in Git, frontend environment variables, PR artifacts or logs.
- Do not copy production secrets into local development or CI.
- Keep Vercel Preview connected to a separate staging project before enabling any preview workflow that can mutate data.
- Do not modify Production or shared Vercel environment variables as part of this setup.
- Test fixtures must be resettable and idempotent.

## Completion gates

The test foundation is complete only when:

- A clean disposable database can replay the approved migration set deterministically.
- The local Auth/JWT test path is proven with at least two different users and tenant memberships.
- The test suite runs without production credentials or production network access.
- The full negative role/tenant matrix passes and verifies no side effects.
- CI can execute the tests with isolated credentials and no production access.
- The results and any known gaps are recorded in the final verification report.

## Current status

- [x] Created a separate GitHub working branch: `skm-security-test`.
- [x] Chose a no-additional-hosting-cost test strategy.
- [x] Identified existing test and CI entry points.
- [x] Identified migration replay and lockfile prerequisites.
- [ ] Validate migration filename parsing against the pinned/current Supabase CLI.
- [ ] Reconcile repository migrations with live migration history.
- [ ] Establish a disposable local database/Auth environment.
- [ ] Add authenticated RLS/RPC fixtures and negative tests.
- [ ] Run and record the complete security matrix.

## Live migration-history comparison (read-only)

A read-only comparison was subsequently run against the connected production project's migration history. No migration was applied or changed.

- Repository migration files: **69**
- Live migration-history entries: **73**
- Four live migration names have no corresponding SQL file in the current repository directory:
  - `ma6_customer_ledger_refund_adjustment`
  - `ma6_credit_note_receivable_allocation`
  - `ma6_cap_cumulative_refunds_and_credits`
  - `ma6_apply_receivable_before_refund_or_credit`
- Two early repository filenames have names that differ from the live history labels: customer/supplier foundation and inventory management. Their SQL contents must be compared to the corresponding live migration definitions before deciding whether they are equivalent.
- The live history uses unique 14-digit version values, while repository files use date-plus-sequence names such as `20261212_000001_...`. This is a concrete local/remote migration mapping discrepancy, not merely a theoretical concern.

**Do not replay the current directory as-is.** Recover the four missing migration definitions from an authoritative source (migration history or original reviewed SQL), compare the two early naming differences, and build a verified mapping of all 73 live versions to repository SQL before any reset/replay. Do not use `migration repair`, squash, rename, or production migration writes to conceal the discrepancy.
