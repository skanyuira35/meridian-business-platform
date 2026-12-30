# SKM System-wide Architecture Audit & Target Blueprint

**Product:** Sena Krest Maven (SKM)  
**Positioning:** Business, in view.  
**Document status:** Working architecture baseline — audit in progress  
**Audit snapshot:** 30 December 2026  
**Repository:** `skanyuira35/meridian-business-platform`  
**Audit branch:** `skm-upgrade/architecture-blueprint`  
**Database:** Supabase project `azvsveuautqehaxodruw`

> This document records verified current-state observations and proposes a system-wide target architecture. It complements the detailed [target database architecture blueprint](../target-database-architecture-blueprint.md), [foundation dependency map](../foundation-dependency-map.md), and [inventory posting foundation plan](../inventory-posting-foundation-plan.md); it does not replace their domain-level implementation detail. It is not approval to run migrations, remove legacy tables, change production behaviour, or merge the upgrade branch. Any unverified behaviour is explicitly marked for follow-up.

---

## 1. Executive summary

SKM is no longer a basic business-app shell. The live database and application already contain substantial operational capabilities:

- Multi-business workspaces, business memberships, invitations, ownership and billing-account foundations.
- Multiple business locations and location-aware catalogue/inventory.
- Products, services, categories, customer/supplier contacts and pricing defaults.
- Purchase plans, purchase orders, receipts and supplier invoices/payments.
- Sales, line-level and sale-level discounts, payments, customer balances, returns, refunds and credit notes.
- Cash accounts, cash transactions and transfers between cash accounts.
- Expenses, dashboards, reports, inventory valuation, stocktakes, quarantine and write-off.
- Team management, activity history, subscription plans, entitlements and add-on requests.

The central architecture concern is not that these modules are absent. It is that the modules were introduced in stages and do not yet share one consistently enforced operational core.

### Highest-impact findings

1. **Inventory has two generations of storage and posting logic.** The location-aware tables are now used by the main inventory UI and most current workflows, but legacy business-wide stock tables, legacy movement functions, compatibility triggers and a legacy purchase-receiving RPC remain. The two models must be reconciled before legacy retirement.
2. **Inventory posting is only partly centralized.** A shared location posting core exists. Sale completion and location-aware purchase receiving use it, but returns, quarantine release, stock transfers, stocktake completion and opening-stock creation contain separate balance/movement logic or specialized posting paths.
3. **Product identity is shared, but product management is fragmented.** The database has a business-wide `catalog_items` master and location associations. There is no dedicated product-profile route in the application. Users encounter product history and operational facts across Catalogue, Inventory, Sales, Purchases, Returns and Transfers.
4. **The application mixes transactional RPCs with direct table mutations.** Core workflows often use database functions, while catalogue edits/categories, contact management and expenses include direct browser-side insert/update/delete operations. This creates inconsistent validation, permissions, atomicity and audit behaviour.
5. **Financial records are operational ledgers, not a full accounting system.** Customer and supplier balances are derived from operational events; cash balances are derived from cash transactions. There is no general journal/chart-of-accounts foundation in the current public schema.
6. **Subscription foundations exist, but collection is simulated.** Subscription rows include `is_simulated`, provider fields and plan entitlements. Real payment-provider checkout, webhook reconciliation and payment-failure lifecycle need separate design and verification before paid launch.
7. **Some project documentation is stale.** The root README describes a placeholder app and old table names. The existing product roadmap also contains at least one stale statement about the absence of a business switcher; the current App shell does have business selection.
8. **Security lint warnings need deliberate review.** Seven public SECURITY DEFINER functions are callable by authenticated users. Several are expected RPC entry points, but every one must be reviewed for tenant scoping, role checks, privilege boundaries, and safe search paths rather than dismissed or blindly disabled.

### Direction

SKM should become a connected operational platform with:
- one authoritative source of truth for each business fact;
- transactional commands that update all affected records together;
- immutable posted business events with explicit reversals/corrections;
- read models for dashboards, ledgers and reports;
- business-wide product identity and location-specific availability;
- centralized permissions and entitlement enforcement;
- simple workflows that collect information once and reuse it everywhere.

---

## 2. Audit scope and evidence standard

### Inspected

- Current application route structure and major page modules.
- React/TypeScript/Supabase integration patterns.
- Location context and business selection behaviour.
- Current live public database tables, columns, primary/foreign-key relationships, RLS enablement, policies, views, functions and triggers.
- Applied migration history through the customer-attachment migrations.
- Supabase security/performance/health issue report.
- Current purchase, sale, return, inventory and transfer posting functions.
- Existing product-entitlement roadmap and root README.

### Evidence labels used

- **Verified:** directly observed in the current repository or live database.
- **Strong indication:** implementation structure suggests the issue, but the full workflow or every edge case has not yet been tested.
- **Decision required:** a product/architecture choice, not a defect by itself.
- **Follow-up audit:** needs deeper testing or source inspection before being classified as a confirmed gap.

A page, table, migration or RPC existing does not by itself prove the whole workflow is complete.

---

## 3. Current application architecture

### 3.1 Frontend structure

The app is a React 19 + TypeScript + Vite application using React Router, Tailwind CSS v4 and the Supabase JavaScript client.

The App shell currently:
- handles authentication and invitation acceptance;
- loads the user's accessible businesses;
- supports selecting and remembering a business;
- initializes the location context for the selected business;
- provides the location switcher and route-level module navigation;
- allows Settings/help routes before a business workspace exists.

The location context loads all business locations, selects an active saved/default location and exposes the active location to operational pages.

### 3.2 Current page/module map

| Area | Current page(s) | Main data domains |
|---|---|---|
| Workspace | App, onboarding, settings | Businesses, profiles, memberships, billing |
| Catalogue | Catalogue | Catalogue items, categories, location associations |
| Inventory | Inventory | Location balances, movements, stocktakes, non-sellable stock |
| Transfers | Stock Transfers | Transfer headers/items and two location movements |
| Sales | Sales | Sales, sale items, payments, cash accounts |
| Returns | Returns | Returns, return lines, refunds, credit notes |
| Purchasing | Purchases, Purchase Orders | Purchase plans, orders, receipts |
| Contacts | Customers & Suppliers | Business contacts |
| Accounts | Customer Accounts, Supplier Accounts | Customer/supplier ledger views and payments |
| Cash | Cash Management | Cash accounts, cash transactions |
| Expenses | Expenses | Business expenses and linked cash transactions |
| Reporting | Dashboard, Reports | Operational data and summary views |
| Governance | Team, Activity History, Subscriptions | Memberships, audit, plans and entitlements |
| Locations | Locations | Business locations |

### 3.3 Frontend mutation patterns

**Transactional RPC usage is already established** for important workflows such as saving/completing sales, recording payments, processing returns, receiving purchase orders, transferring stock, stocktakes, resolving non-sellable stock, and cash-account transactions.

**Direct browser-side mutations remain** in:
- catalogue item edits and archive/reactivation;
- category create/edit/archive/reactivation and location-category association;
- customer/supplier contact create/edit/archive/reactivation;
- expense create/edit/delete.

This is not automatically wrong for simple master-data CRUD. However, the same authorization, validation, tenant checks, audit capture, and invariants must be enforced consistently in the database. Financially meaningful edits/deletes require particular scrutiny.

### 3.4 Structural frontend gaps

- No dedicated product profile route was found in the current route tree.
- Product data and history are assembled separately in several modules.
- Page components own much of their own data loading and mutation orchestration. A shared domain/service layer is not yet consistently visible.
- UI pages often load multiple tables independently and derive summaries locally. This increases the chance of different screens interpreting the same business fact differently.
- The root README does not describe the current application and database accurately.

---

## 4. Current database architecture

### 4.1 Tenant and business foundation

The public schema contains business-owned tables with `business_id`, and RLS is enabled on the inspected public business tables.

Core records include:
- `businesses`, `profiles`, `business_memberships`, invitations and ownership history;
- `business_locations`;
- `billing_accounts` and `billing_account_businesses`;
- subscription plans, subscriptions, entitlements, add-ons, usage, events and change requests.

Composite business-scoped foreign keys are used in important operational relationships, helping prevent records from referencing another business's parent record.

The current App shell supports multiple businesses. A stale roadmap statement that it only loads the earliest business and has no switcher must be corrected when documentation is next updated.

### 4.2 Product and catalogue foundation

Current product master:
- `catalog_items`: business-wide product/service identity, category, name, description, SKU, barcode, unit label, default purchase price, default selling price and active state.
- `catalog_categories`: business-wide category master.
- `location_catalog_items`: association of a business-wide catalogue item with a location.
- `location_catalog_categories`: location category association.

The business-wide identity/location association split is directionally correct and should be retained.

Current product master does not yet provide a complete pricing model:
- default purchase and selling prices exist;
- transaction-specific sale price, discount and tax snapshots exist on sale lines;
- purchase order line costs are snapshotted;
- location inventory maintains average unit cost;
- a complete effective-dated price history, promotion/discount rules, supplier-specific cost history and location-specific selling-price policy were not found in the inspected schema.

### 4.3 Inventory foundation

Current location-aware records:
- `location_inventory_stock`: current balance, reorder level and average unit cost per business/location/product.
- `location_inventory_movements`: movement history with before/after quantities, cost, location, optional transfer link and actor.
- `location_non_sellable_stock`: damaged/quarantined/written-off returned stock and resolution history.
- `location_stocktakes` and `location_stocktake_items`: count sessions and snapshots/variances.

Legacy records remain:
- `inventory_stock`;
- `inventory_movements`.

Compatibility triggers mirror default-location stock and movement changes between old and new models. There are also legacy movement functions and a legacy `receive_purchase_order` function that posts to the old inventory model. The current location-aware receiving function is `receive_purchase_order_at_location`.

A business-wide `business_inventory_summary` view aggregates the location balances, and the Dashboard now uses it for business-wide stock totals. This is the correct direction: business-wide inventory should aggregate locations, not rely on the default location.

### 4.4 Sales and returns

Current sales model:
- `sales` header with customer, location, status, currency, totals, payment total and timestamps;
- `sale_items` with product identity and descriptive snapshots, quantity, unit price, line discount, allocated sale-level discount, tax and total;
- `sale_payments` with payment method, amount, actor and optional cash account;
- `sales_returns` and `sales_return_items` with original-sale links, snapshots, quantities, disposition, settlement, refund and discount/tax/total values;
- `customer_credit_notes` and redemptions.

Sale-level discounts are now stored on the sale header and allocated deterministically to sale lines. Return calculations preserve both line-level and allocated sale-level discount components so multiple partial returns reconcile to the original line values.

The completed-sale customer attachment workflow is present in the current upgrade branch and live database. It is a compatibility mechanism for older completed sales that have no customer attached but later need an unpaid balance adjusted during a return. It has not yet received user acceptance testing in the preview. Architecturally, changing a completed sale's customer field needs careful treatment because posted transaction identity should otherwise be immutable. The target design should make this an explicit, audited correction/attachment event and preserve the original sale snapshot.

### 4.5 Purchasing and supplier accounts

Current records include:
- purchase plans and plan items;
- purchase orders and order items;
- purchase receipts and receipt items;
- supplier invoices and supplier invoice payments;
- supplier account ledger view.

Location-aware purchase receiving:
- validates order status and remaining quantities;
- registers the product at the receiving location if needed;
- posts inventory through `record_location_inventory_movement`, which delegates to the shared location posting core;
- records the inventory movement link on the receipt item;
- updates order quantities and status in the same database transaction.

A legacy receiving RPC remains and posts through the legacy business-wide inventory function. It must be retired only after confirming no supported client or integration uses it.

### 4.6 Cash and operational financial records

Current cash model:
- `cash_accounts`;
- `cash_transactions`;
- `cash_account_balances` view.

The cash balance is calculated from opening balance plus cash transactions. Sale receipts, supplier payments, refunds, expenses and transfers create cash transaction records through different RPC/trigger paths.

Customer ledger view derives events from completed sales, sale payments and returns/credit notes. Supplier ledger view derives events from supplier invoices and payments.

This provides useful operational cash and receivable/payable visibility, but it is not yet a complete accounting ledger. The inspected public schema does not contain a chart of accounts or general journal/posted journal lines. Profit and valuation reports therefore need to remain clearly labelled as operational/management estimates until cost, tax, accrual and accounting treatment are formally designed.

### 4.7 Audit history

`business_activity_logs` is populated through database triggers on many operational tables. The capture function records actor, role, entity, changed fields and old/new snapshots, while excluding credential-like fields. A separate trigger prevents ordinary mutation of activity-log records.

This is a strong foundation. The audit must still verify:
- whether every financially or operationally meaningful event is covered;
- whether all multi-table workflows emit one coherent correlation/request identifier;
- whether system/provider events have an appropriate actor identity;
- whether sensitive fields and personal data are minimized in snapshots;
- whether retention and export policies are defined.

### 4.8 Subscriptions and billing

Subscription records include:
- plan, status, billing interval and periods;
- simulated-mode flag;
- payment provider and provider subscription identifiers;
- plan entitlements, add-ons, usage, change requests and subscription events.

Business creation initializes a simulated Starter subscription when needed and checks the hard `businesses.max` entitlement. Catalogue creation and location creation also perform server-side entitlement checks. The subscription UI supports change/add-on requests, but the inspected system still identifies the subscription/payment foundation as simulated. Real provider integration and reconciliation remain launch work.

---

## 5. Confirmed architectural findings

### A-01 — Dual inventory models remain active

**Severity:** Critical architectural debt  
**Evidence:** Both legacy and location-aware tables exist. The balance compatibility triggers are bidirectional for the default location (`inventory_stock` → default `location_inventory_stock`, and default `location_inventory_stock` → `inventory_stock`). Movement compatibility is only one-way: legacy `inventory_movements` rows are copied into the default location ledger, but location-aware movements are not mirrored back into the legacy movement table. Legacy and location-aware posting functions coexist, and a legacy purchase-receiving RPC remains.

**Risk:** A future caller may update the wrong balance model, reports may disagree, or a compatibility trigger may duplicate or misdirect a movement. Legacy consumers of `inventory_movements` already cannot see the full default-location movement history. New features may accidentally reintroduce legacy writes.

**Target:** One canonical location-level stock ledger and balance model. Business-wide quantities are derived from location balances. Legacy tables become read-only compatibility during migration, then are retired only after zero live dependencies and reconciled historical balances.









### A-02 — Inventory posting is not fully centralized

**Severity:** High  
**Evidence:** The shared posting core `private.apply_location_inventory_movement` is used by sale completion and location-aware purchase receiving. Other paths contain their own inventory arithmetic/posting:
- sale returns restock directly;
- quarantine release directly changes balance and inserts a receipt movement;
- transfers directly change both balances and insert two movements;
- catalogue opening stock directly inserts balance and opening movement.

Stocktake completion is already better aligned: it validates the snapshot, then routes variance movements through the guarded location-movement wrapper and shared core.

**Risk:** Average-cost rounding, movement semantics, locking order, duplicate protection and balance updates can drift between workflows.

**Target:** A single internal inventory posting service/core that owns validation, locks, quantity balance, average cost, movement creation, source-event linkage and idempotency. Domain commands (sale, receipt, return, transfer, stocktake, quarantine release) call that core rather than reimplementing arithmetic. Specialized event types remain explicit.









### A-03 — Product profile and product history are missing as a central experience

**Severity:** High  
**Evidence:** No product profile route found. Product master and location associations exist, but users navigate separate module screens to inspect related information.

**Risk:** Duplicate data entry, fragmented history and inconsistent product facts.

**Target:** A single product profile keyed by `catalog_item_id` with identity, category, unit, SKU/barcode, active/archive state, defaults, location stock, reorder levels, cost/valuation, price history and a chronological cross-module activity stream. It should be a read model over authoritative records, not a second source of truth.









### A-04 — Direct browser-side mutations bypass a uniform command boundary

**Severity:** High  
**Evidence:** Catalogue, categories, contacts and expenses contain direct inserts/updates/deletes while other operational workflows use RPCs.

**Risk:** Rules become split between UI and database; multi-table updates may not be atomic; audit behaviour and permission checks differ; future clients can bypass assumptions.

**Target:** Direct reads remain acceptable through tenant-scoped RLS/read models. All state-changing operations that enforce business invariants or affect multiple records use database command functions. Simple master-data mutations may use direct CRUD only if RLS, constraints, triggers, audit and validation are demonstrably complete and consistent.









### A-05 — Completed transaction immutability needs a formal policy

**Severity:** High  
**Evidence:** Completed sale data is generally snapshot-based, but the new compatibility workflow attaches a customer to a completed sale by updating the sale header. Expenses can be edited/deleted and a trigger synchronizes their cash transaction.

**Risk:** Historical facts can be silently rewritten, financial records can be removed rather than reversed, and downstream ledgers/reports may change retroactively.

**Target:** Posted business documents are immutable. Corrections use linked adjustment, reversal, credit/debit, attachment or reclassification events. Drafts remain editable. Every correction records reason, actor, timestamp and links to the original event. Existing data may need controlled exceptions with audit history.









### A-06 — Financial model is operational, not a general ledger

**Severity:** High before accounting-grade claims  
**Evidence:** Cash balances and customer/supplier ledgers are views over operational transactions. No chart of accounts or general journal tables were found in the inspected public schema.

**Risk:** Reports may be mistaken for statutory/accounting statements. Revenue, tax, COGS, accruals, inventory valuation and cash movement may not reconcile to a formal ledger.

**Target:** Decide whether SKM will add a double-entry accounting core. If yes, define account classes, journals, posting rules, periods, reversals, tax treatment, opening balances and reconciliation before presenting formal P&L/balance-sheet/cash-flow statements. Until then, label current outputs as operational management reports.









### A-07 — Stock transfers are instantaneous completed movements

**Severity:** Medium / decision required  
**Evidence:** `stock_transfers.status` is constrained to completed; the transfer RPC immediately posts source transfer-out and destination transfer-in, and registers the destination catalogue association.

**Risk:** Cannot represent dispatch in transit, partial receipt, damaged/missing goods in transit, receipt discrepancy or cancellation after dispatch.

**Target decision:** Keep immediate atomic transfer for small businesses if simplicity is the priority, or adopt draft → dispatched → partially received → received/closed with in-transit quantity and discrepancy resolution for advanced operations. Do not add complexity without a clear product need.









### A-08 — Purchase receiving has legacy and location-aware paths

**Severity:** High until legacy dependency is removed  
**Evidence:** `receive_purchase_order` remains as a legacy RPC that writes legacy stock through `record_inventory_movement`; `receive_purchase_order_at_location` writes location stock through the shared core. The current Purchase Receiving UI calls only the location-aware RPC, and the current Inventory UI calls only `record_location_inventory_movement`; no current frontend call to the legacy receiving/movement RPCs was found. External or older-client dependencies still need to be ruled out. Receipt item schema has nullable links for both legacy and location movement IDs. Its current constraints do not enforce that exactly one of those two movement references is populated, so the schema can represent an ambiguous receipt line even though the current RPC paths populate one or the other.

**Risk:** Different receiving paths can result in distinct stock behaviour and two possible movement references.

**Target:** One receiving command requiring an explicit location, one canonical movement link, and one workflow for all supported clients. Preserve legacy historical references during migration but stop new legacy postings.









### A-09 — Security warnings require function-by-function review

**Severity:** High review priority  
**Evidence:** Supabase reported seven public SECURITY DEFINER functions executable by authenticated users: stocktake create/count/complete/cancel, non-sellable resolution, business creation and ownership transfer. Anonymous execution was not granted for these functions. The functions generally use an empty search path, but the lint finding is still valid for review.

**Risk:** A function can bypass table RLS by design. An incomplete role/tenant check can expose or mutate another business's data.

**Target:** Keep only intentional RPC entry points exposed. Prefer a SECURITY INVOKER public wrapper calling a private SECURITY DEFINER implementation where appropriate. Every exposed command must validate auth, membership, role, business ownership of every referenced ID, input constraints, state transition and entitlement. Add direct RPC negative tests for cross-tenant IDs and unauthorized roles. Review the ownership-transfer function separately.









### A-10 — Documentation is materially out of date

**Severity:** Medium  
**Evidence:** Root README describes Stage 0 placeholders, says authentication/sales/inventory/cloud persistence are not implemented, and lists old table names such as `business_members`, `products` and `stock_movements`. The product roadmap includes a stale business-switcher gap.

**Risk:** Developers and future maintainers can design against a fictional system.

**Target:** After architecture approval, replace README architecture/status sections with links to the current product specification, system architecture, database domain map, migration guide and development/test instructions.









### A-11 — Subscription payment collection is not production-ready

**Severity:** Critical before paid launch  
**Evidence:** Subscription rows default to simulated mode and contain provider identifiers, but the inspected system's plan change and add-on workflows are request-based and do not establish real payment collection.

**Risk:** A displayed paid plan may not correspond to a reconciled provider payment; duplicate webhook events, failed renewals, refunds, chargebacks and cancellation may not be represented.

**Target:** Provider-neutral billing integration boundary, checkout/payment intents, immutable provider events, webhook signature validation, idempotent reconciliation, invoice/receipt records, renewal lifecycle, dunning/grace period, cancellation and refund handling. Keep subscription billing currency separate from business transaction currency.










### A-12 — Read-model and query ownership need standardization

**Severity:** Medium  
**Evidence:** Dashboard, reports and account pages load operational tables and derive aggregates in page components; selected views exist for inventory, cash and customer/supplier ledgers.

**Risk:** Different pages can calculate the same metric differently, expensive multi-query aggregation can grow, and historical reports can change as business records are edited.

**Target:** Define canonical read models for product profile, location inventory, business-wide inventory, sales performance, customer/supplier balances, cash balances and management reporting. Each metric must document its source events, filters, timezone, reversal treatment and update semantics.


### 5.1 Additional security and integrity observations from the second pass

- RLS is enabled on the inspected public business tables. The dominant pattern is authenticated SELECT access guarded by `private.has_business_role`, with transactional writes routed through RPCs. Catalogue items/categories, contacts, expenses and some profile records have direct CRUD policies and therefore remain part of the direct-mutation audit.
- The inspected avatar storage policies scope upload/read/update/delete to the authenticated user's own folder in the `profile-avatars` bucket.
- The business-creation function was inspected beyond its initial declaration: it serializes creation attempts with a user-scoped advisory lock, initializes/retrieves the billing account and simulated Starter subscription, reads the hard `businesses.max` entitlement, counts active owned businesses, and rejects creation at capacity. This is already implemented; the old roadmap statement claiming the RPC does not enforce the limit is stale.
- Stocktake completion validates that every product has been counted, locks affected balances in catalogue order, verifies that the snapshot has not changed, and routes variances through `record_location_inventory_movement`. That wrapper delegates to the shared location posting core. Stocktake completion is therefore more centralized than returns, transfers and quarantine release.
- Location-aware purchase receiving delegates to the shared posting core; legacy purchase receiving still uses the legacy posting function.
- The public SECURITY DEFINER warnings should be addressed by a deliberate API-boundary policy. Where a public wrapper only delegates to a private command, prefer an invoker wrapper plus a private definer implementation when the required semantics permit it. Keep a definer entry point only where explicitly justified and tested.
- The seven flagged functions should receive negative tests for non-members, wrong roles, foreign-business IDs, inactive locations, and malformed state transitions. The current function-body review is not a substitute for those runtime tests.









### A-13 — Purchase receipt movement linkage is not mutually exclusive

**Severity:** Medium data-integrity gap  
**Evidence:** `purchase_receipt_items` contains nullable `inventory_movement_id` and `location_inventory_movement_id` columns with foreign keys, but no check constraint requiring exactly one reference. The two receiving RPCs populate different references.

**Risk:** A malformed or future write path can create a receipt line with no inventory movement reference or both references populated, weakening the guarantee that each receipt line corresponds to exactly one stock posting.

**Target:** After legacy receiving is retired and historical rows are reconciled, require exactly one canonical location movement reference for each new receipt line. Historical legacy rows should remain traceable without being rewritten blindly.









### A-14 — Entitlement definitions exceed the server-side enforcement coverage

**Severity:** Critical before paid-plan enforcement is marketed  
**Evidence:** The live entitlement catalogue defines hard limits for businesses, locations, catalogue items, Starter customers, Starter suppliers and team seats, plus a soft Starter monthly transaction limit. It also defines feature flags for multi-location and stock transfers, but these feature flags use informational enforcement mode. A database function scan found entitlement-table reads in only five command paths: business creation, ownership transfer, location create/update and catalogue creation. The team invitation command does not check the team-seat entitlement. Contact CRUD policies do not enforce customer/supplier counts. The stock-transfer command does not consult the stock-transfer feature flag. The `subscription_usage` table has a unique idempotency key but no current database function references it, so the monthly transaction usage limit is configured but not recorded by the inspected command paths.

**Risk:** Plan configuration can describe a limit or feature that a direct authenticated API/RPC call may bypass. The monthly usage limit can also be displayed without a corresponding authoritative usage record. UI hiding or displaying an entitlement is not enforcement. This undermines fair plan differentiation and subscription integrity.

**Target:** Build a centralized entitlement policy contract with canonical keys, scope, units, enforcement mode and counting rules. Every capacity-limited create/restore/invite/import path must enforce its limit server-side under a concurrency-safe lock. Every gated command must enforce feature access server-side. Informational values must be treated as display-only and must never be mistaken for access control. Add boundary and concurrent-request tests for every hard/soft entitlement.










### A-15 — No repeatable automated regression-test harness was found

**Severity:** High for a platform with financial and inventory workflows  
**Evidence:** The current `package.json` exposes `dev`, `build`, `preview` and `typecheck` scripts only. No test runner or browser-test dependency was found in the package manifest, and repository search did not locate Vitest, Jest, Playwright or a committed test suite. Recent verification has relied on build checks, targeted SQL transactions rolled back after testing, and manual preview testing.

**Risk:** Changes to discounts, returns, stock valuation, cash balances, tenant permissions and subscription limits can regress across modules without being detected before deployment.

**Target:** Add layered repeatable tests: pure unit tests for monetary/quantity calculations; database integration tests for transactional commands, RLS and tenant isolation; and end-to-end tests for critical workflows. Every migration that changes a financial/inventory invariant should include regression cases and rollback-safe test data. Keep production data isolated from automated test execution.










### A-16 — Sale draft save and location assignment are separate requests

**Severity:** Medium workflow integrity  
**Evidence:** The Sales UI first calls `save_sale` and then separately calls `update_sale_location`. If the second request fails, the draft remains saved at its previous/default location even though the UI reports the location update failed.

**Risk:** The draft can persist in a different location from the user's selected intent. This does not post stock because the sale is still a draft, but it creates a partial workflow and can lead to later completion from the wrong location.

**Target:** Include location in the atomic draft-save command or use one command that saves the draft and assigns its location together. Completion must always revalidate the final active location and stock there.










### A-17 — Supplier returns and supplier credits are not represented as a first-class workflow

**Severity:** Medium / purchasing completeness  
**Evidence:** The inspected public schema contains purchase orders, receipts, supplier invoices and supplier invoice payments, but no supplier-return document/lines or supplier credit-note records. No supplier-return route was found in the current application.

**Risk:** Returning defective or excess goods to a supplier would have to be represented through a generic inventory adjustment and/or manual supplier-account correction. That loses the explicit link between the returned goods, original receipt/order, supplier credit and stock valuation.

**Target:** Add a supplier-return document linked to original receipt/order lines, with quantities, reason, location, cost basis, dispatch/credit status and supplier-credit allocation. It must post stock-out through the canonical inventory core and adjust supplier payable/credit records without rewriting the original receipt or invoice.









### A-18 — Team access uses fixed roles; granular permission policy is not yet modelled

**Severity:** Medium / enterprise readiness  
**Evidence:** `business_memberships.role` is constrained to `owner`, `admin`, `manager`, `accountant` and `staff`. The shared `private.has_business_role` helper checks only the business membership and one of these fixed roles; no location-scoped membership or custom role/permission tables were found in the inspected public schema. The `permissions.level` entitlement is informational.

**Risk:** Businesses with more specialized responsibilities may need to grant or restrict individual actions without promoting a member to a broad role. The current role model may be insufficient for advanced approval chains and location-scoped access.

**Target:** Keep the existing fixed roles as safe presets. If custom permissions are approved, add a server-enforced permission policy model with business/location scope, explicit action keys, role templates, approval limits and auditable role changes. Do not implement UI-only permission switches.










### A-19 — Financial commands lack caller-supplied idempotency

**Severity:** High for payment and cash integrity  
**Evidence:** Sale payment, supplier invoice payment, credit-note redemption, manual cash movement and cash-account transfer commands do not accept a caller-generated idempotency key. The cash ledger has unique source references for linked source records, but each retry creates a new payment/transfer ID and therefore a new source identity. The UI disables submit buttons while a request is pending, but that does not protect against a timeout after the database commits, mobile network retries, duplicated requests or a second client.

**Risk:** A user may retry a request whose first response was lost and unintentionally record a second payment, redemption, manual movement or transfer. Row locks and outstanding-balance checks reduce some concurrency errors but do not make a repeated command idempotent when the remaining balance still permits it.

**Target:** Require a stable client command/idempotency key for every money-moving or stock-moving operation that may be retried. Persist command identity and result atomically with the business event. A repeated key with the same payload returns the original result; the same key with a different payload is rejected. Provider webhooks must use the provider's event ID as their idempotency identity.








### A-20 — Expense edits and deletion rewrite posted cash history

**Severity:** High financial integrity  
**Evidence:** The Expenses page directly updates and deletes `business_expenses`. The cash-sync trigger updates the linked `cash_transactions` row when an expense is edited and deletes that cash transaction when the expense is deleted. The database permits deletion for owner/admin/accountant and does not model an expense as draft, unpaid, posted or reversed.

**Risk:** A historical expense and its cash effect can disappear or be rewritten after the fact. The audit trigger records the table changes, but an audit log is not a substitute for an immutable financial event and a reversal trail.

**Target:** Define an expense lifecycle: draft → posted/paid or approved/unpaid → settled, with void/reversal and correction events. Posted cash movements must not be deleted or overwritten. Corrections create a linked reversal and replacement event. If SKM intends expenses always to be immediately paid, enforce that invariant server-side and still preserve immutable posted records.








### A-21 — Payment reporting conflates tender method and cash-account movement

**Severity:** Medium reporting semantics  
**Evidence:** The Reports page calculates `paymentsReceived` by summing sale payment rows (excluding store-credit redemptions) and labels the explanatory note "Cash payments on these sales". The aggregation does not inspect `payment_method` or `cash_account_id`. Payment methods include cash, mobile money, card, bank transfer and other. The database also retains a non-cash-account sale-payment RPC, so a payment can exist without a corresponding SKM cash-account transaction.

**Risk:** The report's "cash" wording can be interpreted as physical cash or as reconciled money in cash accounts, neither of which is guaranteed by the current aggregation. Tender method, recorded payment and cash-account posting are three different facts.

**Target:** Define separate metrics: total payments received by tender method; payments posted to SKM cash/bank/mobile-money accounts; unallocated/external payments; and store-credit redemption. Rename the current metric to "Payments received" unless it is narrowed to a documented tender/account definition. Reconcile report totals to payment records and cash transactions separately.








### A-22 — Subscription billing has no payment-integration event model yet

**Severity:** Critical before paid launch  
**Evidence:** The public schema includes subscriptions, billing accounts, plan/add-on requests, usage and subscription history events. It does not include provider payment intents/attempts, provider invoices/receipts, webhook inbox/event records, refund/chargeback records or a provider reconciliation ledger. The Subscriptions UI explicitly states that subscriptions are simulated, no card details are collected and no payment is taken.

**Risk:** A future provider integration added directly to the current subscription row would have no durable, idempotent record of individual charges, failed attempts, refunds, disputes or out-of-order webhook events.

**Target:** Add a provider-neutral billing transaction domain: checkout/payment attempts, provider customer and subscription references, invoice/receipt documents, immutable provider event inbox with signature verification and idempotent processing, payment allocation, refund/dispute events, renewal/dunning lifecycle and reconciliation. Subscription status and entitlements should change only after verified billing events or approved manual actions.








### A-23 — Financial event history lacks a shared correlation identifier

**Severity:** Medium operational support and auditability  
**Evidence:** `business_activity_logs` does include a nullable `request_id`, populated from the database request context, so changes made within one PostgREST request can already be correlated in the audit stream. However, the request ID is not stored on the originating financial documents, payment rows or cash transactions, and multi-request user workflows (such as saving a sale draft then separately changing its location) do not share a durable command ID.

**Risk:** The existing request ID helps correlate database changes inside one RPC request, but it cannot reliably connect a multi-request user action, a later retry or a provider callback to the original business command. Support staff may still need to reconstruct the lifecycle using timestamps and foreign keys.

**Target:** Preserve the existing audit `request_id` and add a durable command/event correlation ID for the business operation. Carry it through the originating document, payment, cash posting, inventory movement, audit event and external provider event where applicable. This should complement, not replace, explicit foreign keys.








### A-24 — Report periods mix transaction dates, sales cohorts and current balances

**Severity:** High reporting correctness  
**Evidence:** The Reports page filters sales by `sale_date`, returns by `processed_at`, purchase orders by `order_date` and expenses by `expense_date`, but applies only a lower-bound date and no upper-bound end date. It then loads every payment for the selected sales, without filtering by `sale_payments.received_at`. The "Payments received" metric therefore includes payments received after the selected report period if they relate to a sale created during that period. The outstanding metric is calculated from current sale/payment/return totals, not a historical balance as of the end of the selected period. Purchase totals are based on purchase-order totals and order dates, including partially received orders, rather than actual receipt events.

**Risk:** A report labelled as a period summary can mix events from different periods and present today's outstanding balances as though they were period-end balances. Future-dated records can also enter the result because no upper bound is applied. Users may make decisions from figures that do not share a consistent date basis.

**Target:** Define each report metric's date basis explicitly: sale date, payment received date, return processed date, purchase order date, goods-received date, invoice date, expense date or balance-as-of date. Use inclusive start/exclusive end boundaries in the business timezone, including a timezone policy per business. Build separate event-period and cohort reports where both are useful. For historical outstanding balances, reconstruct the balance from events up to the period end rather than reading the current balance. Purchase spend/stock receipts should use actual receipt and supplier invoice events, not order totals alone.







### A-25 — Supplier invoices are header-only and are not matched to receipt lines

**Severity:** High purchasing and cost-control gap  
**Evidence:** `supplier_invoices` stores supplier, optional purchase-order link, invoice number/date/due date, subtotal, tax, total and amount paid. There is no supplier invoice line table. The creation RPC validates that an optional linked order belongs to the supplier and is partially or fully received, but it does not reconcile invoice quantities, line costs, tax allocation or invoice total against the order's received lines and receipt records. Purchase order and receipt lines do retain product and cost snapshots, but those are not matched to invoice line details.

**Risk:** A supplier invoice can be attached to a received order without demonstrating which received items and quantities it bills for. Differences between ordered, received and invoiced quantities/costs cannot be identified or resolved at line level. Inventory valuation and supplier payable records may therefore be based on separate, unreconciled facts.

**Target:** Introduce invoice lines and a three-way matching workflow where appropriate: purchase order line → goods receipt line → supplier invoice line. Support partial invoices, consolidated invoices and valid non-PO invoices. Capture billed quantity, unit cost, tax/charges/discount allocation and variance resolution. Do not force a match where the business legitimately records a standalone supplier bill, but make the relationship explicit.






### A-26 — Audit coverage is incomplete for some business and billing state changes

**Severity:** Medium / high for subscription and product-location governance  
**Evidence:** Audit triggers cover most core operational tables, including sales, sale items/payments, returns, purchases/receipts, supplier invoices/payments, cash, expenses, inventory movements, stocktakes, transfers, contacts and product master records. However, the current audit-trigger inventory found no activity trigger on `subscriptions`, `subscription_addons`, `subscription_change_requests`, `subscription_events`, `subscription_usage`, `billing_accounts`, `billing_account_businesses`, `location_catalog_items` or `location_catalog_categories`. Some subscription workflows may create explicit `subscription_events`, but that is not equivalent to comprehensive audit capture of every state transition. Location association changes also have no dedicated activity trigger.

**Risk:** Changes to plan status, add-on approval/activation, billing-account ownership/linkage, usage adjustments or product availability by location may not appear in the business activity history. Support teams may be unable to reconstruct who changed an entitlement or why a product became available/unavailable at a location.

**Target:** Define the audit boundary by business significance, not by table count. Add immutable subscription/billing event history for all lifecycle transitions and audit triggers for relevant location-product association changes. Include actor, reason, before/after state, request/command ID and effective timestamp. Avoid copying secrets or payment credentials into audit snapshots.





### A-27 — Expense currency is not constrained to the business/cash-account currency

**Severity:** Medium financial data integrity  
**Evidence:** `business_expenses.currency_code` has a format check but no database constraint or trigger requiring it to match the business currency. Expense INSERT/UPDATE is allowed directly through RLS. The cash-sync trigger validates that the selected cash account uses the business currency, but it does not validate that the expense row's own currency matches that currency. The current UI always submits the business currency, so this is not the normal UI path; it remains a database invariant gap for direct API calls or future clients.

**Risk:** An authorized client could create an expense labelled in a different currency while the linked cash transaction reduces the business-currency cash account by the same minor-unit amount, producing a false conversion and incorrect reports.

**Target:** Enforce currency consistency in the database for all business-currency-only operational documents. If multi-currency expenses are intended later, store transaction currency, business/base currency, exchange rate, converted base amount, rate source and effective date explicitly. Never treat equal minor-unit integers in different currencies as equal value.


### 5.2 Read-only live financial reconciliation snapshot

A read-only consistency check was run against the current live database after tracing the payment, return and cash-account paths. A separate inventory comparison was also run. At the time of the checks:

- Sale header `amount_paid_minor` matched the sum of its sale payment rows for all inspected sales.
- Supplier invoice `amount_paid_minor` matched the sum of supplier invoice payment rows.
- Customer credit-note remaining values matched issued value less recorded redemptions.
- Every sale payment with a cash-account link had exactly one matching cash transaction; no unexpected sale-payment cash postings were found.
- Every supplier payment with a cash-account link had exactly one matching cash transaction; no unexpected supplier-payment cash postings were found.
- Expense-to-cash-transaction links were consistent.
- Every return with a positive refund had a matching sale-refund cash transaction.
- No orphaned source-linked cash transactions were found.
- Legacy and default-location stock balances matched for every compared product (zero balance mismatches in either direction).
- The location-aware inventory total was 322 units versus 315 units in legacy inventory; the seven-unit difference was held outside the default location and is expected when the legacy model only represents the default location.
- The location ledger contained 26 default-location movements, while the legacy movement table contained only 5 rows. This confirms that the movement-history mirror is one-way and legacy history is incomplete.

All financial discrepancy counts and default-location balance discrepancy counts returned zero. This is a snapshot of current stored data, not proof against future retry/concurrency defects and not a substitute for automated ongoing reconciliation. No records were modified by these checks.


### 5.3 Current role enforcement snapshot

The database enforces different roles for different commands. The following is a verified snapshot of the main paths inspected, not a complete permissions specification.

| Operation | Roles currently accepted |
|---|---|
| Create/edit/complete sale | Owner, admin, manager, accountant, staff (staff restrictions apply to sales they created) |
| Record sale payment | Owner, admin, manager, accountant, staff (staff restrictions apply to sales they created) |
| Process sale return/refund/credit note | Owner, admin, manager, accountant |
| Create purchase plan/order | Owner, admin, manager, accountant |
| Approve purchase plan | Owner, admin, manager |
| Receive purchase order | Owner, admin, manager |
| Supplier invoice and supplier payment | Owner, admin, manager, accountant |
| Inventory movement/reorder level/stock transfer/stocktake | Owner, admin, manager |
| Cash account creation/manual movement/account transfer | Owner, admin, manager, accountant |
| Create/update expense | Owner, admin, manager, accountant |
| Delete expense | Owner, admin, accountant |
| Read business activity history | Owner, admin, manager, accountant |
| Manage catalogue master/category | Owner, admin, manager |

Observations:
- Staff can record customer sale payments but cannot process returns, make supplier payments, or create manual cash movements.
- Managers can create/update expenses but cannot delete them; accountants can delete them. This makes the expense deletion/reversal redesign especially important.
- Inventory and purchase receiving are restricted to owner/admin/manager, while accountants can manage purchase orders and supplier invoices but not receive stock.
- Current role checks are business-wide. They do not restrict a member to one location.
- These differences may be intentional, but they should be documented as explicit role presets and tested consistently across UI and RPC entry points.


### 5.4 Cross-module workflow atomicity and recovery map

| Workflow | Current transaction boundary | Recovery/retry observation |
|---|---|---|
| Save sale draft | Sale header and sale lines are saved in one RPC; location assignment is a second RPC from the UI | A location update failure can leave the draft saved at its previous location. |
| Complete sale | Sale state/receipt number and stock issue movements occur in one database transaction | State transition prevents completing the same draft twice. |
| Record sale payment to account | Payment row, sale paid total and cash income row are written in one RPC transaction | No caller idempotency key; retry can create a second payment if outstanding balance permits. |
| Record sale payment without account | Payment row and sale paid total are written in one RPC transaction | Does not post to a SKM cash account; must remain distinguishable from account-reconciled payment. |
| Process sale return | Return header/lines, restock or non-sellable capture, refund cash row or credit note are in one RPC transaction | Return quantities constrain repeats, but no stable caller idempotency key returns the original result after a lost response. |
| Redeem customer credit | Sale payment, sale paid total, credit-note remaining value and redemption record are written in one RPC transaction | Credit note is row-locked, but no caller idempotency key; a repeated smaller redemption can still succeed if balance remains. |
| Receive purchase order | Receipt header/lines, inventory postings, received quantities and order status are in one RPC transaction | Receipt number uniqueness blocks an identical receipt-number retry, but does not return the original result as an idempotent response. |
| Record supplier payment to account | Supplier payment row, invoice paid total/status and cash expense row are written in one RPC transaction | No caller idempotency key; repeated call can create a second payment if invoice balance permits. |
| Record expense | Expense row and linked cash transaction are synchronized by a database trigger in the same transaction | Atomic at write time, but update/delete can rewrite/remove the historic cash event. |
| Manual cash movement | One cash transaction row is inserted in one RPC transaction | No caller idempotency key. |
| Transfer between cash accounts | Paired transfer-out/transfer-in rows are inserted in one RPC transaction with a shared transfer group | Atomic pair, but no caller idempotency key; retry with a new transfer group can post a second transfer. |
| Subscription plan/add-on request | Request workflow is handled by database RPCs and stored in request/event tables | No real provider charge/renewal lifecycle exists yet; approval is not payment settlement. |

The central lesson: database transaction atomicity is already good in several core commands. The missing layer is durable command identity and replay-safe results. A transaction can be perfectly atomic and still be applied twice if a client retries it as a new command after losing the first response.




### A-28 — Historical COGS uses current product cost and collapses location costs

**Severity:** High reporting and valuation correctness  
**Evidence:** The Reports page estimates COGS by loading current `location_inventory_stock.average_unit_cost_minor`, building a map keyed only by `catalog_item_id`, and multiplying those current costs by the quantities on sale lines in the selected period. Sale lines do not store a cost-at-sale snapshot. In business-wide scope, the stock query returns one row per location but the map keeps only one average cost per product, so the last returned location's cost is used for every sale of that product. In location scope, the calculation still uses the current average cost, not the cost when the sale was completed. Returned cost is separately estimated from return movement costs.

**Risk:** Historical gross profit changes when current inventory cost changes, and business-wide COGS can use one location's cost for sales made at other locations. The resulting gross profit and net operating profit are not reliable period measures.

**Target:** At sale completion, snapshot the exact cost basis for each sale line (using the sale location's costing method and locked stock state) and store the extended COGS value. Returns reverse the original sale-line cost for the returned quantity, subject to disposition/accounting policy. Reports aggregate those immutable cost events by sale/return event date and location. Do not derive historical COGS from today's average cost.



### A-29 — Preview testing is not isolated from the live Supabase database

**Severity:** High release-safety risk  
**Evidence:** The current Vercel preview deployments use the configured live Supabase project rather than a confirmed isolated preview database. This means a preview build can read and write real business data if a tester uses a production business. The current safe practice is to use a dedicated test business unless database isolation is confirmed.

**Risk:** Architecture testing, preview QA or future automated end-to-end tests could alter production business records, send real operational notifications or pollute reports and activity history. A code preview is not a data-isolated environment.

**Target:** Establish separate Supabase environments for production, staging/preview and automated tests, with distinct credentials and deployment environment variables. If a separate preview database is not yet available, explicitly gate preview access and use disposable test tenants with documented cleanup and safeguards. Automated tests must never execute against production data.

---

## 6. Target architecture principles

1. **One fact, one owner.** A product's identity belongs to the product master; its quantity belongs to the location stock ledger; its sale price belongs to the sale-line snapshot; its payment belongs to the payment record.
2. **Capture once, reuse everywhere.** Users should not re-enter facts already known elsewhere.
3. **Commands change state; queries explain state.** Mutations go through controlled commands. Dashboards and profiles use read models.
4. **Atomic business workflows.** A sale completion cannot issue stock without completing the sale. A receipt cannot update the order without posting the received stock. A return cannot create a refund without recording the return.
5. **Posted events are immutable.** Corrections are represented by linked reversals/adjustments, not silent edits.
6. **Idempotency is mandatory for external and retryable commands.** Repeated network calls/webhooks must not double-post money or stock.
7. **Tenant and location scope are enforced server-side.** UI selection is a convenience, never a security boundary.
8. **Balances are derived or transactionally maintained from authoritative events.** Never maintain independent totals without reconciliation rules.
9. **Historical snapshots protect transaction truth.** Later product name, SKU, price or tax changes must not rewrite completed sales/purchases.
10. **Complexity stays behind the scenes.** The user sees a clear workflow; SKM updates the related stock, ledgers, cash, reports, history and documents automatically.

---

## 7. Proposed domain ownership and source of truth

| Domain fact | Authoritative owner | Derived consumers |
|---|---|---|
| Business identity/settings | `businesses` | Workspace, reports, documents |
| Membership and role | `business_memberships` | UI access, command authorization |
| Location identity/status | `business_locations` | Location switcher, inventory, transactions |
| Product/service identity | `catalog_items` | Catalogue, product profile, sales, purchasing |
| Product category | `catalog_categories` | Catalogue filters, product profile, reports |
| Product/location availability | `location_catalog_items` | Location catalogue and operations |
| Sellable quantity | Canonical location inventory ledger + transactional balance | Inventory, product profile, availability, reports |
| Non-sellable quantity | Non-sellable stock lifecycle records | Inventory, valuation, product profile |
| Default product prices | Product pricing policy/master | New transaction defaults |
| Actual sale price/discount/tax | Completed sale line snapshots | Receipt, returns, sales reports |
| Purchase cost | Purchase-order/receipt line snapshots | Inventory cost, supplier reconciliation |
| Current inventory cost | Location stock cost method and movement history | Valuation, COGS estimates |
| Sale and sale status | `sales` + `sale_items` | Customer balance, cash, reports, receipt |
| Sale payment | `sale_payments` | Cash, receivable balance, payment history |
| Return and settlement | `sales_returns` + return lines + refund/credit records | Inventory, customer balance, cash, reports |
| Supplier obligation | Supplier invoice + payments | Supplier ledger, cash, reports |
| Expense | Expense document + linked payment/cash event | Cash, expense reports, audit |
| Cash account balance | Opening balance + posted cash transactions | Cash management, reconciliation |
| Customer balance | Derived customer ledger | Customer account/profile, collections |
| Supplier balance | Derived supplier ledger | Supplier account/profile, payables |
| Subscription entitlement | Billing account + current subscription + plan entitlements | Feature access, capacity, usage |
| Activity history | Append-only business activity events | Audit history, compliance/support |

This table is the target ownership map. Some current records already implement it; others require redesign or verification.

---

## 8. Target operational workflows and dependency map

### 8.1 Product creation

One user action should:
1. Create the business-wide product/service identity.
2. Assign category, unit, SKU/barcode and default pricing.
3. Associate the product with the selected location.
4. Create a zero balance for a physical product.
5. If opening quantity is entered, post one opening movement with its opening cost.
6. Record audit activity.
7. Make the product immediately available to Catalogue, Inventory, Sales, Purchasing and Product Profile.

The atomic `create_catalog_item_at_location` command already moves in this direction. Its posting logic should eventually use the shared inventory core.

### 8.2 Product/location setup

- Product identity is business-wide.
- Each location has its own association, availability, reorder threshold, sellable quantity and average cost.
- A transfer or receipt at a new location automatically creates the association if valid.
- Zero stock does not remove product identity or its history.
- Archiving a product prevents new use where appropriate but does not delete historical transactions.

### 8.3 Inventory movement

Every movement must have:
- business, location and product;
- movement type and positive quantity;
- quantity before and after;
- cost basis where applicable;
- source document/event reference;
- actor, timestamp, reason/note;
- idempotency key or unique source linkage for retryable commands.

Movement types should cover opening, receipt, sale issue, return restock, manual adjustment in/out, transfer in/out, stocktake variance, quarantine release and any future production/assembly events.

### 8.4 Sale completion

One atomic completion command should:
- lock the draft sale and affected stock balances;
- validate status, business, location, item identity, quantity and available stock;
- freeze sale-line snapshots and discount/tax allocations;
- post stock issues through the canonical inventory core;
- record cost snapshots/COGS basis;
- mark the sale completed;
- create the receipt number and audit event.

Payment may be recorded later, but every payment must atomically update the sale's paid amount, payment record, cash transaction (when linked to a cash account) and customer receivable read model.

### 8.5 Sale returns and refunds

A return must reference the original sale and sale lines. It must:
- validate remaining returnable quantities and values;
- allocate original discounts and tax exactly across partial returns;
- capture disposition per returned line;
- restock only sellable returned goods;
- put damaged/quarantined goods into the non-sellable lifecycle;
- write off goods without increasing sellable stock;
- calculate unpaid balance reduction, refund and/or credit-note settlement;
- update customer ledger and cash where relevant;
- preserve the original sale and all prior returns;
- be idempotent and fully auditable.

Customer attachment for an older anonymous sale should be a controlled correction event, not an untracked rewrite of a completed document.

### 8.6 Purchasing and receiving

Purchase order creation/approval does not change stock. Each receipt:
- references the order and order lines;
- records actual received quantity and cost;
- identifies the receiving location;
- creates a location catalogue association if required;
- posts stock through the canonical inventory core;
- updates received quantities and order status;
- links the receipt line to the movement;
- emits audit history.

Supplier invoices and supplier payments remain separate documents, with explicit reconciliation to purchase orders/receipts where the business needs it.

### 8.7 Transfers

**Simple transfer option:** one atomic command posts source out and destination in immediately, with two linked movements and one transfer record.

**Advanced transfer option:** draft → dispatched → in transit → partially received → received/closed, with transit balances, discrepancies, damaged-in-transit handling and cancellation rules.

The product must choose the simplest model that matches the intended customer base. If advanced transfer is introduced, it must not be simulated by adding statuses without a real in-transit stock ledger.

### 8.8 Expenses and cash

An expense document and its settlement must have a clear relationship:
- unpaid expense/obligation versus paid expense;
- cash account and payment event;
- edits before posting versus corrections after posting;
- void/reversal behaviour;
- cash reconciliation and audit.

Deleting an expense must not silently erase a posted cash event. Use a reversal/void workflow after posting.

### 8.9 Reporting

Reports should be read models over authoritative events. Define each metric once:
- gross sales, discounts, tax, returns and net sales;
- cash received versus credit applied;
- customer receivables and supplier payables;
- purchases and inventory receipts;
- inventory valuation and cost of goods;
- expenses and operating margin;
- location and business-wide comparisons.

Every report must state whether it is cash-based, accrual-based or an operational estimate. Business timezone controls business-day boundaries. Currency must never be mixed without explicit conversion policy.

---

## 9. Proposed database/application boundaries

### Database responsibilities

- Tenant isolation, foreign keys, uniqueness and check constraints.
- Role/permission validation for all commands.
- Entitlement enforcement and concurrency-safe capacity checks.
- Atomic transactional workflows.
- Inventory and cash posting.
- Immutable posted events and controlled reversal paths.
- Audit history and request correlation.
- Canonical read views/functions for reusable aggregates.

### Frontend responsibilities

- Collect user intent and required inputs.
- Present defaults from authoritative master data.
- Show clear validation and workflow state.
- Call one command for one business operation.
- Refresh/read canonical results after success.
- Avoid duplicating financial or inventory calculations as business truth.
- Provide product/customer/supplier profiles and contextual history from shared read models.

### Shared application services

Introduce typed domain service modules for:
- workspace/business context;
- catalogue/product;
- inventory;
- sales/returns/payments;
- purchasing/receiving;
- contacts/customer/supplier accounts;
- cash/expenses;
- subscriptions/entitlements;
- reports/read models.

These services should wrap typed RPCs and query contracts, not become another place where business rules are duplicated.

---

## 10. Migration and reconciliation strategy

No destructive inventory or financial migration should begin until the following gates are passed.

1. **Dependency inventory:** identify every frontend, RPC, trigger, view, policy, migration, report and external integration that reads/writes each legacy table.
2. **Data reconciliation:** compare legacy default-location balances with the default location's canonical balances for every business/product; compare movement history and cost values.
3. **Canonical posting adoption:** route all new stock-affecting commands through the same posting core.
4. **Compatibility mode:** make legacy tables read-only for ordinary clients while preserving required historical reads.
5. **Dual-read verification:** compare old and new outputs for a defined observation period without double-posting.
6. **Cutover:** update every client and report to canonical location data.
7. **Retirement:** remove legacy RPC grants, compatibility triggers and legacy tables only after verified zero dependencies and approved backup/recovery.
8. **Post-cutover checks:** reconcile quantities, average costs, movement counts, business-wide totals and reports.

The same expand → backfill → validate → cutover → contract approach applies to other domain redesigns.

---

## 11. Security and integrity review checklist

For every public RPC and private function:
- authentication required;
- membership in the supplied business verified;
- role is appropriate for the operation;
- every referenced entity belongs to that business;
- location is active and belongs to that business where required;
- entitlement is checked server-side for capacity/feature-gated actions;
- input ranges, precision, enums and lengths validated;
- state transitions are valid and locked against concurrency;
- SECURITY DEFINER is intentional, search path is safe, and execute grants are minimal;
- idempotency prevents duplicate posting;
- failures roll back the entire business operation.

For every tenant table:
- RLS enabled;
- policies cover intended roles and operations;
- no broad anonymous or PUBLIC grants;
- composite business-scoped foreign keys prevent cross-tenant references;
- views use appropriate invoker/definer security semantics;
- indexes support business/location/date/entity filters.

The current Supabase issue report also identifies leaked-password protection as disabled. Enablement and authentication policy should be included in the security-readiness work.

---

## 12. Open architecture decisions

These decisions should be resolved during blueprint review, before implementation plans are frozen.

1. **Accounting depth:** operational management reporting only for the next release, or a formal double-entry general ledger foundation?
2. **Transfers:** retain immediate atomic transfers, or support dispatch/in-transit/partial receipt for advanced plans?
3. **Pricing scope:** business-wide default selling price only, or location-specific selling prices and effective-dated price lists?
4. **Costing method:** continue weighted average cost per location, or introduce configurable FIFO/other methods later?
5. **Product variants and units:** are variants, bundles, recipes, conversions and multiple units in the near-term product scope?
6. **Customer/supplier model:** one shared contact record with customer/supplier roles (current direction), or separate domain profiles for credit terms, tax details, addresses and contacts?
7. **Document lifecycle:** which documents are editable drafts, posted/immutable, voidable or reversible?
8. **Business vs billing-account limits:** confirm exact counting scope for businesses, staff seats, locations, catalogue items, customers and suppliers.
9. **Location scope:** should expenses, cash accounts, customer payments and supplier payments be assigned to a location, or remain business-wide with optional location attribution?
10. **Offline operation:** is safe offline sales/inventory posting a product requirement, or should PWA remain online-first until a conflict/idempotency architecture is funded?

---

## 13. Recommended implementation sequence — provisional

This is a dependency sequence, not authorization to begin coding. Final priorities follow architecture review.

### Foundation 1 — Canonical data and command boundaries
- Confirm business/location/tenant ownership model.
- Inventory legacy dependency map and migration plan.
- Standardize mutation command boundary and idempotency.
- Define immutable posted-document and reversal rules.
- Complete SECURITY DEFINER/RLS/entitlement audit.

### Foundation 2 — Product and inventory core
- Canonical inventory posting service.
- Move every stock-affecting workflow to it.
- Reconcile and retire legacy inventory paths safely.
- Product profile and shared product history read model.
- Complete pricing/cost ownership rules.

### Foundation 3 — Connected operational workflows
- Sale, payment, return, refund and customer balance lifecycle.
- Purchase, receipt, supplier invoice and supplier payment lifecycle.
- Transfer lifecycle decision and implementation.
- Expense/cash posting and reversal lifecycle.

### Foundation 4 — Reporting and financial integrity
- Canonical read models and metric definitions.
- Reconcile cash, customer/supplier ledgers and inventory valuation.
- Decide accounting depth and build only the approved scope.
- Cross-location and consolidated reporting.

### Foundation 5 — Platform readiness
- Central entitlement service and concurrency tests across every configured hard/soft capacity and feature flag.
- Real subscription payment provider integration.
- Imports, exports, backup and restore.
- Notifications, integrations and operational support tooling.
- Documentation, regression suite and release gates.

Each implementation unit should include database migration, UI workflow, permissions, audit, failure/retry behaviour, regression tests and a preview acceptance checklist. Merge only after the unit is complete and verified.

---

## 14. Current branch and release controls

- This audit is being recorded on `skm-upgrade/architecture-blueprint`.
- `main` is not the target for this documentation commit.
- No feature work is authorized by this document.
- No database migration is authorized by this document.
- The current customer-attachment UI change remains unaccepted until preview testing; it is included as an audit item.
- Sale-discount persistence and the shared posting core are current upgrade-branch work and must be assessed as part of the overall target, not assumed to be the final architecture.
- Do not merge the upgrade branch until the architecture is reviewed, implementation dependencies are agreed and release tests pass.

---

## 15. Audit progress and remaining evidence

### Completed in the current audit passes

- Inspected core public RLS policies, relevant table grants, storage avatar policies and the exposed public SECURITY DEFINER entry points.
- Reviewed the ownership-transfer and stocktake command bodies, including role checks, business scoping, state transitions and empty search paths.
- Traced the main sale, payment, return, customer-ledger, purchase-order, receipt, supplier-invoice, supplier-payment, expense, cash-account and reporting paths from UI to database.
- Mapped current role boundaries for the principal operational commands.
- Inspected audit-trigger coverage and the activity-log request ID behaviour.
- Compared live sale/payment, supplier invoice/payment, credit-note/redemption and source-linked cash records. All tested discrepancy counts were zero.
- Compared default-location legacy and location-aware inventory balances. Balances matched; movement history did not, because movement mirroring is one-way.
- Inspected entitlement definitions and database function consumers, identifying unimplemented hard/soft limits and informational feature flags.
- Inspected report date filters and COGS calculations, identifying period-basis and historical-cost weaknesses.
- Inspected key operational indexes and basic table statistics. Current row volumes are too small to draw reliable scale conclusions.

### Remaining audit evidence before final architecture approval

- Run authenticated negative tests for non-members, wrong roles, cross-business IDs, inactive locations, unauthorized direct table writes and exposed SECURITY DEFINER RPCs. Function-body inspection alone is not sufficient.
- Finish movement-by-movement verification for every inventory event type, including edge cases around average cost, returns, transfers and legacy backfill.
- Verify purchase-order partial receipt, receipt correction, invoice matching and supplier-return requirements with complete lifecycle examples.
- Review query plans and index effectiveness using representative larger datasets; current production-like row counts are very small.
- Confirm CI workflow coverage and preview/production database separation. The current package manifest has no test script or test runner; define and add the approved automated regression harness before major cross-module migrations.
- Resolve the open architecture decisions in Section 12, then update the detailed domain dependency map and produce a sequenced, testable implementation backlog.

**Architecture acceptance rule:** no module should be redesigned in isolation if its records affect another domain. A workflow is complete only when its authoritative event, linked records, balances, history, reports and failure/retry behaviour remain consistent.


---

## 16. Final verification pass supplement

The next verification pass is recorded separately in [SKM Final Verification Pass](./SKM_FINAL_VERIFICATION_PASS.md). It captures the live inventory movement sample, permission/function inspection, purchase and supplier lifecycle evidence, CI workflow review, Vercel environment isolation findings, and the updated implementation dependency order.

Key additional findings:
- Inventory transfer row locks are acquired in source/destination order; opposing-direction concurrent transfers may deadlock and should use deterministic lock ordering.
- Some opening and receipt movements have unknown unit cost. The product must distinguish unknown cost from zero cost in valuation and reporting.
- Return restock and quarantine release remain specialized posting paths outside the shared location movement core.
- No supplier-return/purchase-return tables currently exist.
- CI exists as `.github/workflows/meridian-ci.yml`, but only runs typecheck, build and PWA artifact checks; no automated test runner or database/RLS regression suite exists.
- Vercel Preview and Production currently share the configured Supabase URL/anonymous-key environment variables; a separate Preview database was not identified.
- Authenticated cross-business and role-negative runtime tests remain unexecuted and are a release-approval gate.

The supplement does not authorize feature coding, schema changes, production configuration changes or branch merge.
