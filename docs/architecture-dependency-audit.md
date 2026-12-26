# SKM Architecture & Dependency Audit

**Repository:** `skanyuira35/meridian-business-platform`  
**Audited branch:** `develop`  
**Database:** Supabase project `azvsveuautqehaxodruw`  
**Audit date:** 26 December 2026  
**Status:** Read-only audit; no application code, database objects, migrations, branches or deployments changed.

## 1. Executive summary

SKM has progressed well beyond its original foundation. The live application includes authentication, multi-business workspaces, locations, catalogue and categories, inventory, purchasing, sales, returns, transfers, stocktakes, cash management, reporting, team access, activity history and subscription entitlements.

The central architectural issue is that the application evolved from a business-wide inventory model into a location-aware model while retaining compatibility with the older tables. Some parts of the application still read the older model while newer modules use location-specific records. This creates two paths to the same operational facts and makes consistent reporting harder.

The product catalogue is already business-wide, which is a good foundation for the intended model: one product identity, reusable across multiple locations, with a separate stock balance at each location. However, product creation does not currently establish opening stock in the same operation, and there is no dedicated product profile that unifies the product's history.

The recommended direction is a controlled consolidation around:
- One business-wide product identity.
- Business-wide categories assigned to products once.
- Location-specific catalogue availability and stock balances.
- An auditable inventory movement ledger.
- Transactional workflows that update all affected records together.
- Product-level pricing, price history and discount/promotion rules.
- Shared product history and reporting built from the same authoritative records.

Do not delete legacy tables or rewrite migrations blindly. Preserve historical records and existing workflows while introducing a safe transition to one canonical inventory model.

## 2. Current application architecture

### Frontend and platform
- React 19, TypeScript, Vite 6 and Tailwind CSS 4.
- Supabase JavaScript client for authentication, database access and RPC calls.
- React Router for application navigation.
- Multi-business workspace selection and a location context/switcher.
- Mobile-first application shell and PWA configuration.

### Main application areas observed
- Dashboard
- Catalogue and categories
- Inventory and stocktakes
- Sales and payments
- Purchase plans and purchase orders
- Purchase receipts
- Returns, refunds and customer credit notes
- Locations and stock transfers
- Customers, suppliers and account ledgers
- Cash management and expenses
- Reports
- Team management and invitations
- Business activity history
- Subscription plans, add-ons and entitlement requests
- Settings and help

There is no dedicated product-profile route in the current application route map.

### Documentation drift
The repository README still describes an early Stage 0 foundation with placeholder routes and says authentication, sales, inventory and cloud persistence are not implemented. That no longer reflects the live application or database. It also describes `business_members`, while current application code uses `business_memberships`.

The README should be rewritten after the architecture decisions are settled, not treated as the current source of truth.

## 3. Current data model and dependencies

### Business and access
- `businesses` is the tenant boundary.
- `business_memberships` connects users to businesses and stores roles.
- `business_locations` represents branches, stores and warehouses.
- Business and location access is enforced through RLS and role-checking database functions.

### Product catalogue and categories
- `catalog_items` is the business-wide product/service master.
- `catalog_categories` is the business-wide category master.
- `location_catalog_items` controls which catalogue items are available at each location.
- `location_catalog_categories` controls category availability/association at each location.
- A product's `category_id` is stored on the business-wide catalogue record.

This is a useful foundation. A product should retain the same identity across locations; location availability and stock should not require creating a second product identity.

### Inventory
Legacy business-level structures:
- `inventory_stock`
- `inventory_movements`

Location-aware structures:
- `location_inventory_stock`
- `location_inventory_movements`
- `location_non_sellable_stock`

Advanced stocktake structures:
- `location_stocktakes`
- `location_stocktake_items`

The location balance is uniquely identified by business, location and catalogue item. Movements record before/after quantities, movement type, cost, notes, location and actor. Non-sellable stock tracks return dispositions and later resolution.

### Sales and returns
- `sales`
- `sale_items`
- `sale_payments`
- `sales_returns`
- `sales_return_items`
- `customer_credit_notes`
- `customer_credit_note_redemptions`

Sale items retain snapshots of item name, SKU, unit, quantity, unit price, line discount, tax and line total. This protects historical transactions from later catalogue edits.

Sale completion deducts physical product stock from the sale's location and records location inventory movements. Return processing connects to stock dispositions, refunds and credit notes.

### Purchasing and suppliers
- `purchase_plans` and `purchase_plan_items`
- `purchase_orders` and `purchase_order_items`
- `purchase_receipts` and `purchase_receipt_items`
- Supplier invoices and supplier payment/ledger records

Purchase receiving is location-aware. The receiving function registers the product in the receiving location catalogue, records a location inventory movement and updates the received quantity on the order. This is aligned with the intended automatic workflow.

### Transfers
- `stock_transfers`
- `stock_transfer_items`

The transfer RPC validates the source stock, registers the same product identity in the destination location catalogue, updates both location balances and creates paired transfer-out/transfer-in movements. Preserve this behaviour during consolidation.

### Reporting, activity and subscriptions
- Dashboard and reports derive data from sales, returns, expenses and inventory records.
- Business activity history is captured through database triggers.
- Subscription plans, entitlements, usage, subscriptions, add-ons and change requests are database-backed.
- The current subscription foundation is simulated; live payment collection/provider integration remains a separate readiness item.

## 4. Confirmed findings and risks

### F1 — Two inventory models are active (high priority)
The database contains both business-level and location-level stock and movement tables.

Compatibility triggers currently:
- Mirror legacy `inventory_stock` changes into the default location's `location_inventory_stock`.
- Mirror default-location `location_inventory_stock` changes back into `inventory_stock`.
- Mirror legacy `inventory_movements` inserts into the default location's movement ledger.

This is a compatibility bridge, not a clean single-source model. It creates two write paths for balances and makes it harder to know which table a new feature should trust.

**Observed impact:** Inventory and reports use location-aware stock, while the Dashboard still reads `inventory_stock`. Since the legacy table represents the default location through the mirror, the dashboard stock totals can reflect only the default location rather than all business locations. This is inconsistent with a multi-location business view.

**Recommendation:** Make the location-aware balance and movement model canonical. Migrate/verify all readers and writers, provide a deliberate business-wide aggregation view, and only retire the legacy bridge after all dependencies and historical data are accounted for.

### F2 — Product creation is not atomic and has no opening-stock entry (high priority)
The Catalogue save flow currently:
1. Inserts the business-wide `catalog_items` record.
2. Separately inserts its `location_catalog_items` association.

If the second operation fails, the product record remains saved without being registered at the selected location. The current product form also does not capture an initial stock quantity or record an opening-stock movement.

**Recommendation:** Replace the multi-step client write with one database transaction/RPC that creates the product, assigns its category, registers it at the selected location, creates its initial balance and records an opening movement when an opening quantity is supplied. A zero opening quantity should be valid and should not create a fake receipt.

### F3 — Product history/profile is fragmented (high priority)
The current route map has Catalogue and Inventory screens, but no dedicated product profile route. Product movements, sales, returns, purchases, transfers and stocktake records are spread across separate business-level screens.

**Recommendation:** Add one product profile as the focused view over the existing authoritative records. It should show product identity, category, unit, prices, per-location balances, sellable/non-sellable quantities, valuation, and a chronological history of all relevant operations.

### F4 — Category filtering is incomplete (medium priority)
The product/category data model already exists, and product category assignment is business-wide. However, the current Catalogue and Inventory filtering logic primarily filters by item type, search text, archive state and stock status. A consistent category filter is not present across these views.

**Recommendation:** Reuse the same category identity and filtering behaviour across Catalogue, Inventory, product history and relevant reports. Selecting a category should show products in that category without creating location-specific duplicate product/category identities.

### F5 — Overall sale discount is calculated but not persisted (high priority)
The Sales form parses and calculates `saleForm.discount` and includes it in the displayed form total. However, the client call to `save_sale` passes only the sale header fields and line items. It does not pass the overall discount. The database function calculates the sale's `discount_minor` by summing line-level discounts.

**Observed impact:** The overall sale discount entered in the form is not included in the saved sale calculation. The saved total can therefore differ from the total displayed before saving.

**Recommendation:** Redesign discounts as explicit, auditable transaction data. Support line-level and order-level discounts, define allocation and rounding rules, persist the exact discount applied, and retain the original unit price/discount/tax snapshots. Add tests for editing drafts, completion, receipts, returns, refunds and reports. Do not silently change historical transactions when product prices or promotion rules change.

### F6 — Pricing is present but lacks a full pricing model (medium/high priority)
Current product records store purchase and selling prices. Sales store the actual unit price and line discount used on each sale line. Purchase orders store their own unit costs, and inventory balances track average unit cost.

The schema inspection did not find dedicated price-history, promotion or discount-rule tables.

**Recommendation:** Keep these concepts distinct:
- Default purchase cost on the product.
- Actual received cost on each purchase receipt.
- Inventory average/valuation cost at each location.
- Standard selling price.
- Optional price lists/customer-specific prices where required.
- Promotional price rules with start/end dates and conditions.
- Line and order discounts with permission/approval limits.

Historical transactions must retain the price and discount actually applied at the time.

### F7 — Product creation and other multi-step writes need transaction boundaries (high priority)
The product/location association flow is split across client requests. Similar workflows must be checked for partial completion, including category creation, sale draft/location assignment and any operation that updates multiple records.

**Recommendation:** Each business operation should be a single server-side transaction/RPC or another reliable transactional boundary. The system should either complete the whole operation or leave no partial business record. Idempotency should be used for retryable operations where appropriate.

### F8 — Stocktake completion remains unresolved (medium priority)
The UI handler is connected to `complete_location_stocktake`. The button is disabled until all product counts have been saved. The database function checks authentication and owner/admin/manager role, requires every line to be counted, locks stock rows, checks that stock has not changed since the snapshot, and applies variances through the location movement function. The authenticated role has execute permission on the public RPC wrapper.

This static inspection does not identify why the user's live click is not completing the stocktake.

**Recommendation:** Keep this issue open. Reproduce it and capture the exact browser/Supabase error and relevant database logs before changing the code or function. Do not assume that button visibility proves the RPC completed.

### F9 — RLS and RPC security require a complete pass (medium/high priority)
RLS is enabled on the inspected catalogue, inventory, sales, purchasing, transfer and stocktake tables. Many writes are routed through database functions that check membership roles. The inspected tables are not configured with FORCE ROW LEVEL SECURITY.

**Recommendation:** Before launch, audit every table, view, function grant and SECURITY DEFINER function. Confirm tenant isolation, role restrictions, search_path hardening, safe view behaviour, and that direct writes cannot bypass business rules.

### F10 — Documentation and product model have drifted (medium priority)
README content is stale relative to the live application and database. Current UI concepts, table names, RPCs and workflows are not documented in one accurate architecture reference.

**Recommendation:** Update the README and add/maintain an architecture overview after the target design is approved.

## 5. Proposed target architecture

This is the recommended direction for design work; it is not a claim that the schema has already been changed.

### A. Product master
One business-wide product identity containing durable descriptive information:
- Name, description, SKU/barcode.
- Category.
- Measurement unit.
- Product/service type and active/archive state.
- Product metadata and identifiers.

A product remains in the catalogue when its stock reaches zero.

### B. Location relationship and stock
- A product can be available at multiple locations.
- Each location has its own sellable stock balance, reorder settings and valuation cost.
- Non-sellable quantities remain traceable by location and disposition.
- The same product identity is reused across locations.
- A transfer changes location balances and creates linked movement records; it does not create a new product.

### C. Immutable operational history
Every stock-affecting operation creates a traceable event:
- Opening stock
- Purchase receipt/restock
- Sale/issue
- Customer return and disposition
- Manual adjustment with reason
- Stocktake reconciliation
- Transfer out/in
- Quarantine, release and write-off

Balances are maintained transactionally from these operations. Historical events are not silently rewritten to correct a current balance.

### D. Pricing and discounts
Maintain product default prices separately from actual transaction prices and inventory cost. Add a deliberate model for price changes and promotional rules. Every sale line should preserve the actual price, discount, tax and final amount used at the time of sale. Order-level discounts must be stored and allocated consistently for returns and reporting.

### E. Product profile
The product profile should become the central place to understand one product. It should aggregate catalogue details, category, pricing, location stock, movements, sales, purchases, returns, transfers, stocktakes and valuation insights without requiring users to enter the same information again.

### F. Shared business views
Catalogue, Inventory, Sales, Purchasing, Reports and Dashboard should query the same product identity and authoritative transaction records. Business-wide totals should be explicit aggregations across locations; location-specific screens should filter by the chosen location.

## 6. Dependency map

| Capability | Depends on | Must update |
|---|---|---|
| Create product | Business, category, unit, selected location | Product master, location association, opening balance and movement |
| Receive purchase | Supplier, order, product, receiving location, actual unit cost | Receipt, order received quantity/status, location stock, movement, valuation, product history |
| Complete sale | Product, location, price, discount, tax, payment/credit rules | Sale, sale lines, stock, movement, payment/receivable, product history, reports |
| Return/refund | Original sale and sale lines, return disposition, settlement | Return, refund/credit, sellable/non-sellable stock, movement, customer ledger, product history, reports |
| Transfer | Product, source/destination locations, source balance | Both location balances, paired movements, transfer record, destination catalogue association, product history |
| Stocktake | Location, stock snapshot, physical counts | Stocktake, location balance, variance movements, product history, valuation |
| Price change | Product and price policy | Current product price, price history; never rewrite old transactions |
| Discount/promotion | Price policy, transaction, permissions | Sale line/header discount snapshots, audit, returns and reports |
| Category filter | Product category and location visibility | Catalogue, Inventory, product profile and category reporting |

## 7. Recommended implementation sequence

1. **Baseline and preservation:** Record current main/develop commits, applied migrations, data integrity checks and existing user workflows. Keep main stable.
2. **Canonical product/location model:** Finalize product identity, categories, location associations, units and stock ownership. Decide the canonical inventory ledger and migration bridge.
3. **Transactional product creation:** Create product, category assignment, location association and optional opening stock in one transaction.
4. **Product profile and shared filters:** Build the product-focused view and reusable category/location/search filters.
5. **Canonical inventory operations:** Consolidate receipts, issues, adjustments, stocktakes, non-sellable stock and transfers around one authoritative location ledger.
6. **Pricing and discount integrity:** Fix order-level discounts, introduce price history/promotion rules as required, and preserve transaction snapshots.
7. **Purchasing, sales and returns integration:** Ensure each operation updates all dependent records exactly once and atomically.
8. **Reporting and dashboard:** Build business-wide and location-specific views from canonical records.
9. **Navigation and interface redesign:** Simplify the user experience after the workflows and data model are stable.
10. **Security, subscription and launch audit:** Verify RLS, RPC grants, permissions, entitlements, live payment collection, backups, recovery and end-to-end business scenarios.

## 8. Branch and migration status

- The audited `develop` branch is 13 commits ahead of `main`, with no commits behind.
- The difference from `main` is currently the MA9 inventory/stocktake work in `Inventory.tsx`, styles and four MA9 migrations.
- The connected Supabase migration history includes MA5 through MA9, including the MA9 stocktake controls, cancellation, integrity/reason constraints and count audit history.
- MA9 has not been merged into `main`.
- Preserve the current branch state until the stocktake issue and redesign transition are deliberately handled.

## 9. Audit boundaries and next investigations

This audit examined the live application route map, key catalogue/inventory/sales/purchasing/returns/reporting/transfer components, database table structures, foreign keys, indexes, triggers, selected RLS policies, RPC definitions and applied migration history.

The following still need dedicated deeper investigation before implementation:
- Full end-to-end tracing of every write path and trigger, including purchase invoices, supplier/customer ledgers, cash accounts and payment records.
- Data-level reconciliation between legacy and location-specific stock balances and movement histories.
- Complete RLS, view and SECURITY DEFINER function security review.
- Detailed discount allocation, tax, rounding and return/refund accounting rules.
- Actual reproduction and logs for the unresolved MA9 stocktake completion issue.
- Live subscription payment provider and payment-receiving configuration.
- Build/typecheck and complete regression tests against representative business workflows.

**No destructive migration, schema change, application-code edit or deployment is authorized by this audit document.**
