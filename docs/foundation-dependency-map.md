# SKM Upgrade — Foundation Dependency Map

**Baseline:** `main` after MA9 merge  
**Working branch:** `skm-upgrade/architecture-blueprint`  
**Database:** Supabase project `azvsveuautqehaxodruw`  
**Status:** Foundation dependency audit with verified inventory summary, atomic catalogue creation, shared inventory posting and sale-discount integrity upgrades.

## 1. Scope and safety

This map records dependencies found in the live PostgreSQL schema and the application source before structural changes.

The following remain unchanged:
- Product and inventory business data.
- Product IDs and location associations.
- Stock balances and inventory movement history.
- Sales, purchases, receipts, returns and transfers.
- Existing application workflows and UI.

The one live database change made during this foundation pass is documented in section 7. No legacy table, trigger, function or business record was deleted or rewritten.

## 2. Product identity and location availability

### Current ownership
- `catalog_items` is the business-wide product/service master.
- `catalog_categories` is the business-wide category master.
- `location_catalog_items` associates a product with a location.
- `location_catalog_categories` is a location-level category availability structure synchronized by a trigger.

The schema already has business-aware composite foreign keys:
- Product references validate `(business_id, catalog_item_id)`.
- Category references validate business and item type.
- Location references validate `(business_id, location_id)`.

### Application dependencies
- `Catalogue.tsx` reads products through `location_catalog_items` and nested `catalog_items`.
- `Catalogue.tsx` currently inserts a new `catalog_items` row and then separately inserts `location_catalog_items`. If the second request fails, the product remains saved but is not associated with the selected location. This is a confirmed partial-write boundary.
- `Sales.tsx`, `Purchases.tsx`, `PurchaseOrders.tsx`, `Inventory.tsx` and `StockTransfers.tsx` use location catalogue availability to select products.
- Purchase receiving at a location and stock transfer logic automatically create the destination location catalogue association where needed.

### Target implication
Do not change product identity or location association semantics. Add an atomic product-creation operation that creates the product, location association, initial balance and optional opening movement in one transaction. Existing category identity should remain on `catalog_items`; do not make a separate category per location.

## 3. Inventory models and compatibility bridge

### Canonical target candidate
- `location_inventory_stock`: current location-specific sellable quantity, reorder level and average unit cost.
- `location_inventory_movements`: location-specific stock movement ledger.
- `location_non_sellable_stock`: non-sellable stock lifecycle.
- `location_stocktakes` and `location_stocktake_items`: optional verification sessions and count snapshots.

The location stock balance has a business/location/product unique key. Core location tables have business-aware foreign keys. RLS is enabled on inspected canonical inventory tables.

### Legacy model
- `inventory_stock`
- `inventory_movements`

The following compatibility triggers remain active:
- Legacy `inventory_stock` insert/update → `private.mirror_legacy_stock_to_default_location()`.
- Legacy `inventory_movements` insert → `private.mirror_legacy_movement_to_default_location()`.
- Canonical `location_inventory_stock` insert/update at the default location → `private.sync_default_location_stock_to_legacy()`.

No dependent SQL views referencing the two legacy tables were returned by the inspected PostgreSQL dependency query. This does **not** prove there are no application, RPC, trigger, reporting or external dependencies.

### Confirmed application reader
- `Dashboard.tsx` now reads `business_inventory_summary`, which aggregates `location_inventory_stock` across all active business locations. The legacy inventory tables and compatibility triggers remain in place pending a separate retirement audit.

### Confirmed historical/administrative reader
- `AuditHistory.tsx` contains labels for both legacy and location-aware inventory table names. This is a display mapping, not an active inventory balance read.

### Confirmed legacy database paths
- The old `private.record_inventory_movement` / public wrapper and old `private.receive_purchase_order` / public wrapper remain in the database.
- Current `PurchaseReceivingDialog.tsx` calls `receive_purchase_order_at_location`, not the old `receive_purchase_order`.
- Current `Inventory.tsx` calls `record_location_inventory_movement`, not the old `record_inventory_movement`.
- Current stock transfers call `transfer_location_stock`.

### Target implication
The compatibility bridge cannot be removed yet. First move Dashboard to an all-location aggregate from the canonical table, prove no app or database write path depends on legacy RPCs, review activity history and triggers, and reconcile balances/movements. Only then plan a separate legacy retirement migration.

## 4. Current posting paths and transaction boundaries

| Business operation | Current entry point | Current inventory effect | Foundation note |
|---|---|---|---|
| Manual receipt/issue/adjustment | Inventory UI → `record_location_inventory_movement` | Canonical location ledger and balance | Controlled RPC; retain as a path until unified posting service is ready |
| Sale completion | Sales UI → `complete_sale` | Shared private posting core issues grouped product quantities and inserts the movement ledger rows | Transactional sale completion retains sale/role/location/stock validation; database-tested on the upgrade branch |
| Purchase receiving | Receiving dialog → `receive_purchase_order_at_location` | Location catalogue association, location movement/balance and receipt lines | Current UI uses the location-aware path |
| Customer return | Sales UI → `process_sale_return` | Private return function writes location balance/movement or non-sellable record | Atomic return/settlement operation, but stock logic is implemented separately from the ordinary movement function |
| Stock transfer | Stock Transfers UI → `transfer_location_stock` | Paired transfer-out/transfer-in movements and both location balances | One product per transfer call; source/destination are locked and validated |
| Stocktake | Inventory UI → create/set-count/complete/cancel stocktake RPCs | Completion posts variance movements | MA9 is working; preserve as optional verification |
| Quarantine/damage resolution | Inventory UI → `resolve_location_non_sellable_stock` | Release/write-off lifecycle and stock effect | Restricted role checks; preserve |

### Important design issue
Several functions independently implement stock posting. Sale completion, return processing, purchase receipt, transfer, manual adjustment and stocktake should eventually converge on one private, transaction-safe posting primitive (or a small family of strongly typed primitives). This must be done incrementally: existing business functions should retain their outer atomic transaction and business-specific validation.

Do not replace working functions with a generic unvalidated JSON posting endpoint.

## 5. Confirmed multi-request UI boundary: sale drafts

`Sales.tsx` currently:
1. Calls `save_sale` to create/update the draft and its lines.
2. Separately calls `update_sale_location`.

If the second request fails, the draft remains saved at its previous/default location and the UI reports that the location was not updated.

This is not a posted-stock duplication issue because the sale is still a draft, but it is a partial workflow. A later sales refactor should pass the selected location into an atomic draft-save operation or provide a single database operation that saves the draft and assigns its location.

The Sales UI now calls the eight-argument `save_sale` overload with the overall discount. The amount is stored separately on the sale header, allocated to sale lines in minor currency units, and included in line and header totals. Partial returns prorate both discount components with cumulative rounding. The original seven-argument RPC remains available for compatibility.

## 6. RLS, function security and table grants

### RLS
RLS is enabled on the inspected product, location, inventory, sales, returns, transfer and stocktake tables. Read policies use the private business-role helper. Write policies are intentionally limited on many ledger tables; writes are performed through controlled database functions.

### Function shape
The inspected business-critical private functions use `SECURITY DEFINER` and an empty search path (`SET search_path TO ''`), with schema-qualified table references. Public RPC wrappers commonly use invoker security and delegate to private functions.

The next security pass must still review every function body and grant, not just these samples. In particular, confirm that the private schema is not exposed for direct PostgREST use and that no private helper has an unintended API execution path.

### Privilege defect found and fixed
A catalog-wide privilege check found that six public tables had unnecessary API-role privileges for `TRUNCATE` and `TRIGGER`, and in some cases `REFERENCES`. One table (`business_expenses`) also granted broad table privileges to `anon` even though its RLS policies were scoped to `authenticated`.

Affected tables:
- `business_expenses`
- `business_locations`
- `location_inventory_movements`
- `location_inventory_stock`
- `stock_transfer_items`
- `stock_transfers`

Applied migration:
`20261230_000001_restrict_excess_api_table_privileges.sql`

Changes:
- Revoke all table privileges from `anon` on the six affected tables.
- Revoke `TRUNCATE`, `TRIGGER` and `REFERENCES` from `authenticated`.
- Preserve authenticated SELECT on read-only tables.
- Preserve authenticated INSERT/UPDATE/DELETE on `business_expenses`, still governed by its existing RLS policies.
- No business data or rows were changed.

Post-migration verification confirmed:
- `anon` has no INSERT, UPDATE, DELETE, TRUNCATE or TRIGGER privilege on these six tables.
- `authenticated` has no TRUNCATE or TRIGGER privilege on these six tables.
- `business_expenses` retains authenticated INSERT/UPDATE/DELETE.
- The location inventory tables retain authenticated SELECT and no direct authenticated writes.

## 7. Trigger dependency inventory

Relevant active triggers found:
- `inventory_stock_mirror_default_location`
- `inventory_movements_mirror_default_location`
- `location_stock_sync_default_to_legacy`
- `location_inventory_movements.require_inventory_adjustment_note`
- `location_catalog_items_sync_category`
- `sales_assign_location`
- `purchase_receipts_assign_location`
- MA5 business activity capture triggers on catalogue, inventory, purchase, sales, returns and transfer records.
- MA8 capture trigger for non-sellable return items.
- MA9 activity capture trigger on stocktake item count changes.

These triggers are part of the active behaviour. Do not remove or rewrite them casually. In particular, legacy mirror triggers must remain until the old model is retired in a controlled migration.

## 8. Baseline conclusions and next steps

### Confirmed
1. Existing product identity and location association design is reusable.
2. Location-aware stock/balance tables are the correct target foundation.
3. The old inventory bridge remains active in both directions for the default location.
4. Dashboard now reads the canonical all-location inventory summary view.
5. Product creation now uses an atomic database operation.
6. Sale draft save and location assignment are split across two requests.
7. Overall sale discount is now persisted, allocated to sale lines, and included in partial-return calculations.
8. Current UI uses location-aware purchase receiving and manual inventory movement paths.
9. Several posting functions have duplicated stock-writing logic.
10. The excess table privileges on six public tables have been corrected and verified.

### Next implementation order
1. **Complete:** Add the canonical all-location inventory read model and migrate Dashboard off `inventory_stock`.
2. **Complete:** Build and test atomic product creation for zero and opening stock.
3. Add direct actual-quantity correction, with reason and server-computed variance.
4. **In progress:** Refactor all stock posting behind shared private primitives while preserving operation-specific validation and atomicity.
5. **Complete:** Persist and allocate overall sale discounts and reconcile partial-return pricing. Atomic sale draft save plus location assignment remains a separate improvement.
6. Build product profile and shared category/location filters.
7. Complete a full function/RLS/grant audit and only then prepare legacy inventory retirement.

### Explicit hold
Do not drop `inventory_stock`, `inventory_movements`, their compatibility triggers, or legacy RPCs until the Dashboard and all other dependencies have been moved and the ledger/balance reconciliation is proven.


## 9. First foundation implementation completed

The first safe cutover has now been implemented on the upgrade branch and applied to the live database through versioned migrations.

### Canonical business-wide inventory read model
Migration:
`20261230_000002_business_inventory_summary_view.sql`

Created `public.business_inventory_summary`:
- One row per business/product.
- Aggregates `location_inventory_stock.quantity_on_hand` across all locations.
- Uses `security_invoker = true`, so the underlying location inventory RLS policies are evaluated for the querying user.
- Read-only SELECT is granted to authenticated users; anon has no access.

Dashboard change:
- `Dashboard.tsx` now reads `business_inventory_summary`, not the legacy `inventory_stock`.
- Product count uses distinct product IDs with a positive aggregated quantity.
- Total units are summed across all locations.
- No stock or product data was migrated or rewritten.

### Live aggregate verification
The live database returned:
- 7 location balance rows.
- 5 distinct products.
- 127.0000 total units across locations.
- Summary view: 5 product rows, 4 products with positive aggregate stock, 127.0000 total units.

The total quantity agrees between the location-level balances and the business-wide view.

### Read-model privilege verification
Migration:
`20261230_000003_tighten_inventory_summary_view_privileges.sql`

The view was explicitly reduced to authenticated SELECT only. Live privilege checks confirmed:
- anon SELECT: false.
- authenticated SELECT: true.
- authenticated TRUNCATE, TRIGGER, REFERENCES and MAINTAIN: false.

### Current state
- Database migrations `restrict_excess_api_table_privileges`, `business_inventory_summary_view`, `tighten_inventory_summary_view_privileges` and `reload_postgrest_inventory_summary_schema` are applied. PostgREST was explicitly notified to reload its schema cache.
- Dashboard source change is committed to this working branch.
- Vercel preview build is running; it has not yet been confirmed READY.
- This branch has not been merged into main.


## 10. Atomic catalogue creation implemented

Migration:
`20261230_000005_atomic_catalogue_item_creation.sql`

Added `create_catalog_item_at_location` as a public RPC wrapper around a private SECURITY DEFINER function with an empty search path.

The operation creates, in one database transaction:
1. The business-wide product or service identity.
2. The selected location catalogue association.
3. For products, the location stock balance (including an explicit zero balance).
4. For positive opening quantities, one opening movement with quantity-before 0 and quantity-after equal to the entered quantity.
5. Existing activity and location-category synchronization triggers run inside the same transaction.

Rules:
- Product and service identity remain business-wide.
- Services cannot receive opening inventory.
- Opening unit cost is separate from the product's default purchase cost.
- Opening unit cost may be unknown; if supplied, it initializes location average cost.
- Zero opening quantity creates no fake movement.
- Category must be active, business-owned and match product/service type.
- Location must be active and belong to the business.
- SKU/barcode uniqueness remains enforced by existing normalized business-scoped unique indexes.
- Owner/admin/manager authorization is checked in the database.
- Hard catalogue entitlement is enforced server-side using the active/trialing subscription and `catalogue.active_items_per_business`. Archived catalogue items do not count. Enterprise/custom informational entitlements are not incorrectly treated as numeric limits.
- A business-scoped advisory lock serializes catalogue creation and the active-item count check.

Application:
- New product/service creation in `Catalogue.tsx` now calls the atomic RPC.
- The old separate insert to `catalog_items` followed by `location_catalog_items` has been removed from the creation path.
- Product creation includes opening quantity for the selected location and optional opening stock unit cost.
- Editing an existing product remains an update to the product master; it does not reset stock.

### Verification performed
- Migration applied successfully.
- Both private and public function permissions verified: authenticated execution allowed; anon and PUBLIC execution denied.
- Private function verified as SECURITY DEFINER with empty search path; public wrapper is invoker security.
- Executed the RPC as an authenticated owner within a transaction using a temporary test SKU, then rolled back. The final query confirmed no test product remained. This exercised role validation, active subscription lookup, hard catalogue entitlement lookup, product/location/stock/opening-movement inserts, and transaction rollback without leaving test data.
- Vercel preview for commit `2fe0ce2` reached READY. The TypeScript build step completed and Vite produced the production bundle. Browser workflow testing remains outstanding.


### Additional zero-stock/service checks
A second authenticated transaction test created a zero-stock product and a service, asserted that the product received a zero balance with no opening movement and that the service received no inventory balance, then rolled back. The final query confirmed zero test products remained.

## 11. Sale-discount persistence and return allocation

Migrations:
- `20261230_000008_persist_sale_level_discounts_and_partial_returns.sql`
- `20261230_000009_atomic_sale_discount_line_allocation.sql`
- `20261230_000010_replace_legacy_sale_line_total_constraint.sql`

Schema additions:
- `sales.sale_level_discount_minor`: the original overall discount entered by the user.
- `sale_items.sale_level_discount_allocation_minor`: the per-line allocated portion of the overall discount.
- `sales_return_items.sale_level_discount_minor`: the sale-level discount component attributed to a returned line.

The overall discount is allocated proportionally across line subtotals after line-level discounts and before tax. A deterministic largest-remainder method allocates integer minor units and guarantees that allocations sum exactly to the entered discount. Each sale line total is subtotal minus line discount minus allocated sale-level discount plus tax. The existing `sales.discount_minor` remains the combined discount total for compatibility with existing reporting consumers.

Partial returns calculate line-level and allocated sale-level discounts separately using cumulative proportional rounding. Their combined value is stored in the existing return-line `discount_minor`; the sale-level portion is additionally preserved in `sale_level_discount_minor`. Multiple partial returns therefore reconcile exactly to the original sale line.

The Sales UI now sends the overall discount, restores it from the separate header field when editing drafts, validates it against the remaining discountable subtotal, and prints the discount breakdown.

Verified in rolled-back authenticated-owner transactions:
- Two-line proportional allocation with exact minor-unit remainder distribution.
- Header and line totals including line discount, overall discount and tax.
- Three partial returns, including two returns against one sale line, reconciled exactly to the original sale total and discounts.
- Editing a draft from a non-zero overall discount to zero cleared prior allocations.
- An overall discount above the discountable subtotal was rejected.
- No test business records or stock movements remained after rollback.
