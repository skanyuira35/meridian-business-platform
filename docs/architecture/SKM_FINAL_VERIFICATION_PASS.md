# SKM Final Verification Pass — Evidence and Remaining Gates

**Date:** 30 December 2026  
**Branch:** `skm-upgrade/architecture-blueprint`  
**Status:** Verification in progress; no production data or configuration changed.

This supplement records the next verification pass against the live Supabase schema, current repository and Vercel project configuration. It is evidence for architecture review, not authorization to implement migrations or merge the branch.

## 1. Runtime permission and cross-business security

### Verified from live schema and function definitions

- Inventory balance and movement tables expose member-scoped SELECT policies for authenticated business members. No direct INSERT/UPDATE/DELETE policies were returned for the inspected inventory, purchase order, receipt and supplier invoice tables. Their normal mutation paths are database commands.
- Public inventory movement wrappers are callable by authenticated users, but the underlying SECURITY DEFINER functions require an authenticated user and the owner/admin/manager role, and scope the product and business. The location-aware movement core also validates that the location is active and belongs to the supplied business.
- Location stocktake commands require owner/admin/manager, lock the stocktake and relevant balances, reject a changed stock snapshot, and apply variances transactionally.
- Location transfer command requires owner/admin/manager, validates both active locations and product association in the source location, rejects insufficient source stock, creates the destination product/location association, and writes linked transfer-out/transfer-in movements in one transaction.
- Purchase receiving at a location requires owner/admin/manager, validates active receiving location and approved/partially received order, locks the order and order lines, caps received quantity at remaining quantity, creates destination catalogue association, and posts receipt, stock, received quantities and order status in one transaction.
- Supplier invoice creation and supplier payment commands require owner/admin/manager/accountant and validate supplier/invoice business ownership. Account-linked supplier payments additionally validate active cash account and currency and write the payment, invoice balance/status and cash transaction atomically.
- The inspected SECURITY DEFINER inventory functions use an empty search path.

### Not yet runtime-proven

No authenticated negative integration tests were run against live production identities. SQL catalogue inspection cannot substitute for calls made with real non-member, staff, accountant and wrong-business JWTs. Those tests must use dedicated staging identities and disposable businesses; do not impersonate a production user or mutate production business records.

### Required negative test matrix

1. Anonymous caller invokes each exposed mutation RPC — reject.
2. Authenticated non-member supplies a valid business ID — reject.
3. Member of Business A supplies Business B's product, location, order, receipt, invoice, cash account or source document ID — reject without side effects.
4. Staff/accountant invokes manager-only inventory, transfer, receipt and stocktake commands — reject.
5. Manager invokes owner/admin-only operations — reject where the role matrix says so.
6. Inactive or foreign-business location supplied to a stock or receipt command — reject.
7. Direct authenticated INSERT/UPDATE/DELETE against command-owned tables — reject.
8. SECURITY DEFINER RPC called with mismatched tenant IDs and malformed/null inputs — reject.
9. For every rejected command, verify no balance, ledger, audit or linked record changed.

## 2. Inventory movement and costing edge cases

### Live movement sample

The current location-aware movement table contains a small sample:
- adjustment_in: 1
- adjustment_out: 3
- issued: 7
- opening: 3
- received: 10
- transfer_in: 2
- transfer_out: 2

No negative movement costs or invalid/non-positive movement quantities were found in this sample. Three opening movements and one received movement have a null unit cost. The dataset is too small to establish broad correctness, but it demonstrates that the current schema permits stock with unknown cost.

The two observed transfer IDs each had exactly one transfer-out and one transfer-in movement. This is a consistency observation, not a concurrency proof.

### Confirmed design risks / edge cases

- The location-aware posting core supports opening, receipt, issue, adjustment and transfer movement types. Returns and quarantine release use specialized posting logic rather than the same shared core. This is a centralization gap to resolve before consolidating all inventory workflows.
- A return-restock path and quarantine-release path must preserve the original cost basis, update the location weighted-average cost correctly, and write an auditable movement linked to its source return/non-sellable record.
- Non-sellable release currently calculates the new average in a separate function and writes a received movement. Its cost field is integer minor units, while location average cost is numeric with four decimal places; verify and document the intended rounding policy for fractional minor-unit averages.
- Opening/receipt cost is optional. When unknown cost enters stock, valuation and COGS must show an explicit unknown/unvalued state rather than silently treating null as zero or implying a complete valuation.
- Transfers acquire an advisory lock keyed by source location/product and then lock source and destination stock rows in source/destination order. Opposite-direction transfers can acquire the two stock rows in opposite order. PostgreSQL can detect and abort a deadlock, preserving transaction atomicity, but one command may fail under concurrency. Target implementation should lock both location/product rows in a deterministic sorted order and add opposing-transfer concurrency tests.
- The legacy business-wide movement path and the location-aware movement path remain asymmetric. Legacy movements mirror into the default location, but location-aware movements do not mirror back. Historical legacy movement reports therefore cannot be treated as a complete event ledger.
- The inspected live purchase receipt sample has one receipt line linked to a legacy inventory movement and no location-aware movement link. The location-aware receipt command stores the location movement link. Migration/backfill must preserve this distinction rather than assuming every historical receipt line has a location movement.

### Inventory tests required

- Opening stock: zero, positive, duplicate opening, unknown cost and repeated request.
- Receipt: same product/location multiple receipts at different costs, null cost, zero starting quantity and precision/rounding.
- Issue: exact balance, one unit over, concurrent last-unit sale, null average cost.
- Adjustment: positive/negative, missing reason, four-decimal precision and zero result.
- Return: full/partial/multiple returns, restock/damaged/quarantine/write-off, repeated partial return, customer balance and refund allocation.
- Quarantine: damaged → quarantine → release, quarantine → write-off, repeated resolution and cost preservation.
- Transfer: same location, inactive/foreign location, missing destination association, insufficient stock, null source cost, differing destination cost, duplicate transfer number, retry and opposing-direction concurrency.
- Stocktake: stale snapshot, duplicate completion, cancelled draft, fractional count and concurrent movement during count.
- Reconciliation: sum of authoritative movement deltas vs each location balance, non-sellable quantities, transfer pair integrity and legacy/default-location balances.

## 3. Purchasing and supplier lifecycle

### Verified

- Purchase order items retain ordered and received quantities, unit cost and line total snapshots.
- Receipt items retain receipt/order/order-line/product references, received quantity and unit cost, plus legacy and location-aware movement link columns.
- Location-aware receiving validates that each line belongs to the selected order and cannot exceed remaining quantity; it can receive partial quantities and updates the order to partially_received or received.
- Supplier invoices are header-only. The creation command can link an invoice to an order only when it belongs to the same supplier and has received goods; it does not reconcile invoice line quantities, costs, taxes or charges against receipt lines.
- No supplier-return or purchase-return base tables were found in the current public schema.

### Required lifecycle design

Purchase order → one or more receipts → supplier invoice(s) → supplier payment(s), with explicit relationships and variance handling. Decide how SKM handles partial invoices, consolidated invoices, price/quantity variance, delivery charges, tax, supplier credit notes, rejected/damaged goods and supplier returns. A supplier return must reverse the relevant inventory/cost and payable/credit effects without deleting the original receipt or invoice.

## 4. CI, Vercel and environment isolation

### Repository CI

The workflow exists at `.github/workflows/meridian-ci.yml` (not the initially guessed `ci.yml` name). It runs on pushes to `main` and pull requests targeting `main`. It installs dependencies with `npm install`, runs TypeScript typecheck and Vite build, then checks PWA output files.

Gaps:
- No unit, integration, database migration, RLS/permission, workflow, or end-to-end tests are run.
- The package manifest contains only dev, preview, typecheck and build scripts; no test runner or test script is configured.
- CI uses Node 22, while the Vercel project is configured for Node 26.x. Align the supported runtime or explicitly test both.
- The workflow uses `npm install`; prefer deterministic `npm ci` when a committed package lockfile is present and valid.
- CI is scoped to main pushes and PRs targeting main; branch pushes alone do not trigger it.
- No disposable Supabase database or migration replay is part of CI.

### Vercel environment

The Vercel project has Supabase URL/anonymous-key variables configured for both Production and Preview. The project also has production-targeted database variables. No separate Preview-targeted Supabase project credentials were identified in the environment-variable inventory. This confirms the existing preview isolation concern: preview builds are configured to use the same Supabase endpoint as production unless an external override exists.

Do not print, expose, copy or decrypt environment values in audit notes. The environment inventory was inspected without requesting decrypted values.

### Target release/test environment model

- Production: live customer data, production keys, protected migration/release workflow.
- Staging: isolated Supabase project, realistic seeded data, dedicated test identities, preview deployment credentials.
- Automated test: disposable/resettable Supabase project or isolated database, migration replay from clean state, deterministic fixtures and teardown.
- CI: lockfile install, lint/typecheck/build, unit tests, RPC integration tests, RLS/role matrix, migration replay, data invariant checks and PWA artifact verification.
- Preview deployments must never receive production service-role credentials or write access to production data.

## 5. Updated dependency map and recommended implementation order

1. **Test and security foundation:** provision isolated staging/test Supabase projects; create test identities for each role and separate tenants; build RLS/RPC negative tests; align Node and deterministic dependency installation; establish migration replay.
2. **Canonical inventory foundation:** define one location posting core and immutable movement contract; standardize source-document links, cost-known/unknown semantics, idempotency and deterministic row locking; add reconciliation views and legacy migration/backfill.
3. **Product and location domain:** make business-wide product identity and location association the canonical master; ensure product creation/receipt/transfer create valid location associations atomically; build product profile/history read models.
4. **Sales and returns:** complete sale-line cost snapshots, discount/tax allocation, return cost reversal, customer receivable settlement and cash/refund linkage through shared commands.
5. **Purchasing and supplier obligations:** add invoice lines and PO/receipt/invoice matching; design supplier return/credit-note lifecycle; then connect supplier payments and cash/payables with idempotent commands.
6. **Cash and expenses:** formalize posted/unpaid expense lifecycle, immutable cash events and reversal/correction commands; preserve tender-vs-account distinctions.
7. **Reports and financial read models:** rebuild metrics from authoritative dated events; historical balances and cost snapshots; business timezone and currency policies.
8. **Entitlements and billing:** enforce every hard/soft limit and feature flag centrally; add provider-neutral payment attempts, verified webhook inbox, receipts, refunds/disputes and reconciliation.
9. **Release hardening:** load/performance tests, backup/restore, observability, operational runbooks, staged rollout and post-cutover reconciliation.

The order deliberately places isolated test infrastructure before risky data migrations, and canonical inventory before the sales/purchasing/reporting changes that depend on it.

## 6. Verification status

- Repository and database inspection: performed for the evidence described above.
- Live financial reconciliation from the previous audit pass: zero discrepancies in the tested relationships.
- Live inventory sample checks: no invalid quantities/negative costs; two transfer pairs complete; four movements have missing cost; sample is small.
- Runtime authenticated cross-tenant/role-negative tests: **not yet executed**; requires isolated test identities and data.
- Supplier return lifecycle: **not implemented in the current schema**.
- Preview database isolation: **not established**; current Vercel Preview Supabase variables point to the production-configured project endpoint.
- Automated regression harness: **not implemented**.
- Production data/configuration: unchanged by this verification pass.

**Acceptance rule:** architecture approval remains pending until authenticated negative tests run in isolated staging, inventory/purchasing edge cases are covered by repeatable tests, and preview/test database isolation is proven.


## 7. Isolated security-test setup — follow-up

A separate GitHub working branch, `skm-security-test`, was created from the architecture review branch. The no-additional-hosting-cost approach is documented in `docs/testing/SKM_ISOLATED_SECURITY_TEST_SETUP.md`.

The repository inspection identified prerequisites that must be resolved before a safe migration replay or authenticated test run:

- No `supabase/config.toml` is currently present.
- No `package-lock.json` was found, so deterministic `npm ci` cannot yet be enabled.
- The existing migration directory contains 69 SQL files. Filenames use a date plus an underscore-separated sequence, and multiple migrations share the same date prefix. Their compatibility with the current Supabase CLI migration-version parser and live migration history has not yet been proven.
- Existing `supabase/tests/ma5_activity_history.sql` provides structural/privilege checks but does not cover authenticated cross-tenant and role-negative RPC behaviour.

**Safety hold:** do not run a full local migration replay, rename historical migrations, reset a database, or add a CI migration job until the migration-version mapping is reconciled with live history. Production remains untouched. The test environment is planned but not yet operational; no authenticated negative integration tests have been executed.

Next technical gate: inspect the live migration history and validate the repository filename/version mapping against the selected Supabase CLI version, then establish the disposable local database/Auth harness.

### Live migration-history comparison

A read-only Supabase migration-history query was completed after the initial setup note. The live project reports **73** migration-history entries while the repository contains **69** migration SQL files. Four live entries have no matching repository SQL file: `ma6_customer_ledger_refund_adjustment`, `ma6_credit_note_receivable_allocation`, `ma6_cap_cumulative_refunds_and_credits` and `ma6_apply_receivable_before_refund_or_credit`. Two early migration filenames also differ from their live history labels and need SQL equivalence checks. The live version values are 14-digit timestamps, whereas repository filenames use an eight-digit date plus a separate sequence component.

This is now a confirmed migration-source gap. A clean replay from the current repository cannot be certified. Recover and review the four missing SQL definitions, compare the early mismatches, and map all 73 live versions to source files before any local reset/replay or CI migration job. No production migration history or schema was changed during this check.
