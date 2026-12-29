# SKM Target Database Architecture Blueprint

**Repository:** `skanyuira35/meridian-business-platform`  
**Baseline:** `main` after MA9 merge (30 December 2026)  
**Working branch:** `skm-upgrade/architecture-blueprint`  
**Database:** Supabase / PostgreSQL project `azvsveuautqehaxodruw`  
**Status:** Architecture proposal — documentation only. No schema, data, application code, or deployment has been changed.

---

## 1. Purpose

This blueprint defines the target data architecture for the SKM upgrade. It is intended to guide implementation in small, verifiable stages while preserving existing business data and working workflows.

The product principle is:

> We're building software that manages more things so business owners don't have to.

A user records a business event once. SKM updates the related operational records, balances, histories, and reports automatically. The user should not have to repeat the same information in several modules.

### 1.1 Core rules

1. One business-wide identity per product or service.
2. A product can be available at several locations, with independent stock at each location.
3. One canonical location-aware inventory ledger records every stock-changing event.
4. Current balances are maintained transactionally and can be reconciled against the ledger.
5. Posted operational history is immutable. Corrections are new, traceable events—not silent edits to old events.
6. Every multi-record business operation is atomic: all related records succeed together or none do.
7. Each fact has one authoritative owner. Other screens read or derive it rather than maintain copies.
8. Historical sales, purchases, returns, costs, taxes, and discounts preserve what actually happened at transaction time.
9. Stocktake is an optional verification workflow, not a prerequisite for ordinary inventory operation.
10. Legacy structures are retired only after their data and dependencies are migrated and verified.

---

## 2. Verified current foundation

The live database and the merged application were inspected before preparing this proposal.

### 2.1 Product and location records

| Current table | Current responsibility | Target treatment |
|---|---|---|
| `catalog_items` | Business-wide product/service identity, category, SKU, barcode, unit and default prices | Retain and strengthen as the product master |
| `catalog_categories` | Business-wide product/service categories | Retain; category is assigned to the product once |
| `location_catalog_items` | Makes a business-wide item available at a location | Retain as the location availability relationship |
| `location_catalog_categories` | Location category availability | Review whether this is needed for location-specific visibility; it must not create a second category identity |
| `business_locations` | Stores, branches and warehouses | Retain |

The catalogue screen currently loads items through `location_catalog_items`, so location visibility and business-wide identity are already separate concepts. Product creation, however, is currently split across writes and does not create optional opening stock as one atomic operation.

### 2.2 Inventory records

| Current table | Current responsibility | Target treatment |
|---|---|---|
| `location_inventory_stock` | Per-location on-hand quantity, reorder level and average unit cost | Canonical materialized balance |
| `location_inventory_movements` | Location-specific stock movement history with before/after quantities | Canonical stock ledger; strengthen source links, immutability and idempotency |
| `location_non_sellable_stock` | Damaged, quarantined and written-off return stock and its resolution | Retain; strengthen lifecycle linkage and valuation |
| `location_stocktakes` | Stocktake session | Retain as optional verification |
| `location_stocktake_items` | Snapshot and physical count per product | Retain; completed stocktakes create ordinary ledger adjustments |

The older `inventory_stock` and `inventory_movements` tables remain in the live schema. Triggers mirror records between the older model and the default location. This compatibility bridge creates two write paths and must be retired only after all application and database dependencies are identified.

### 2.3 Transaction records

Existing records include:

- Sales: `sales`, `sale_items`, `sale_payments`
- Purchasing: `purchase_orders`, `purchase_order_items`, `purchase_receipts`, `purchase_receipt_items`
- Returns: `sales_returns`, `sales_return_items`, `customer_credit_notes`, `customer_credit_note_redemptions`
- Transfers: `stock_transfers`, `stock_transfer_items`

These should remain the business-document records. Inventory movements should reference these documents rather than replacing them.

### 2.4 Known gaps to address

1. Product creation is not a single atomic operation and does not support a complete opening-stock operation.
2. The old and location-aware inventory models coexist.
3. Dashboard and other readers must consistently aggregate location-aware balances for business-wide views.
4. There is no dedicated product profile unifying product details and operational history.
5. Category filtering is not consistently reused across Catalogue and Inventory.
6. The Sales UI calculates an overall discount, but the existing save path does not reliably persist that header-level discount in the database calculation.
7. Pricing history, price lists and promotion rules are not represented as a complete model.
8. Several multi-step operations need a systematic atomicity and retry-safety review.
9. The existing README is materially out of date and should be corrected after architecture decisions are approved.

The earlier audit's stocktake failure finding is superseded: MA9 was fixed, tested by the user and merged. Stocktake is now a working optional control.

---

## 3. Target logical architecture

The design is divided into domains. Existing tables should be reused where they already represent the right concept; new tables or columns are introduced only for a defined missing responsibility.

### 3.1 Business and access domain

**Existing foundation:** `businesses`, `business_memberships`, `business_locations`.

Responsibilities:
- `businesses` owns the tenant and its currency/settings.
- `business_memberships` owns membership and role assignment.
- `business_locations` owns branches, stores and warehouses.
- Every business-owned record must carry and validate `business_id`.
- Location-specific records must validate that the location belongs to the same business.

Do not infer tenant access from a client-provided business or location ID. Validate membership, role and business/location relationships in the database transaction.

### 3.2 Product master domain

**Canonical identity:** `catalog_items`.

A product is created once per business, regardless of how many locations hold it. Its identity remains stable when quantity reaches zero or when it is temporarily unavailable at a location.

Product master fields/responsibilities:
- Name and description.
- SKU and barcode, with business-scoped uniqueness rules where values are present.
- Product/service type.
- Category.
- Unit of measure and supported quantity precision.
- Default purchase cost and standard selling price.
- Active/archive state.

**Categories:** `catalog_categories` remains a business-wide reusable category master. Assign the category to the product once. Catalogue, Inventory, product profile and reports all read that same category assignment. Location visibility must not create another category identity.

**Units:** retain one unit definition on the product. Before introducing a large unit-conversion system, define the supported precision and whether each item is countable or fractional. Unit conversion should only be added when real workflows require it; silently converting stock units is prohibited.

**Location availability:** `location_catalog_items` says that the product is available/managed at a location. It does not create a duplicate product. A location may be associated with a product at zero stock.

### 3.3 Location inventory domain

Use the existing location-aware structures as the canonical base:

- `location_inventory_stock`: one balance per business, location and product.
- `location_inventory_movements`: append-only record of every sellable-stock change.
- `location_non_sellable_stock`: traceable non-sellable quantities and their lifecycle.

Required balance key:
`(business_id, location_id, catalog_item_id)`.

The database must enforce uniqueness for this key. A balance row is a current-state projection, not the historical source of truth.

#### Ledger requirements

Strengthen `location_inventory_movements` with explicit, queryable provenance. Proposed fields (names to finalize against existing constraints):

- `source_type`: opening, sale, purchase_receipt, customer_return, supplier_return, adjustment, stocktake, transfer, damage_resolution, or other controlled event.
- `source_id`: source document ID.
- `source_line_id`: source document line ID where applicable.
- `idempotency_key`: stable operation key to prevent duplicate postings on retries.
- `reversal_of_movement_id`: reference when a posted movement is reversed.
- Optional actor/approval metadata where not already available.

A generic source ID is a traceability field, not a substitute for validating the source document inside the posting function. Source-specific foreign keys or link tables should be used where they provide stronger integrity without creating unmanageable polymorphic relationships.

Each posted movement records:
- Product, business and location.
- Movement type and quantity.
- Quantity before and after.
- Unit cost used for valuation where relevant.
- Source document and line.
- Reason/notes when required.
- Actor and timestamp.

**Immutability:** posted movements must not be silently edited or deleted. Correct an incorrect posting with a compensating/reversal movement that points to the original. Draft business documents can be edited before posting, subject to their own rules.

#### Balance maintenance

Every stock-posting transaction must:
1. Validate membership, role, product, location and source document.
2. Lock the affected balance row(s) in a deterministic order.
3. Check available quantity and business rules.
4. Insert the movement with before/after quantities and provenance.
5. Update the balance and valuation in the same database transaction.
6. Mark or update the source document in the same transaction.
7. Return the resulting quantities and document status.

If any step fails, the whole operation rolls back.

For operations touching two locations, lock both balance rows in a consistent sorted order to reduce deadlock risk.

#### Quantity precision

Use PostgreSQL numeric quantities with a defined scale (the current application commonly uses up to four decimal places). Validate quantity precision against the product unit. Do not use floating-point arithmetic for stock or money.

### 3.4 Non-sellable stock domain

Keep damaged/quarantined/write-off quantities separate from sellable on-hand stock.

Required lifecycle:
- A return can restock, quarantine, mark damaged, or write off stock according to the permitted disposition.
- Quarantined stock can be released to sellable stock only through an authorized resolution.
- Damaged stock must follow the approved quarantine/release path.
- Write-off is permanent and traceable.
- Each resolution records actor, timestamp, quantity, reason and source.

The product profile and inventory valuation must distinguish:
- Sellable quantity/value.
- Quarantined quantity/value.
- Damaged quantity/value.
- Written-off quantity/value where retained for historical reporting.

Do not count non-sellable quantities as available-to-sell.

---

## 4. Automatic inventory behaviour

Users should record business actions, not manually maintain several stock records.

| User action | Automatic database effects |
|---|---|
| Create product with opening quantity | Create product, category assignment, location association, initial balance and opening movement atomically |
| Create product with zero opening quantity | Create product, location association and zero balance; do not create a fake receipt |
| Complete sale | Persist sale and line snapshots, post stock issues, record payments/receivable effects and activity in one transaction |
| Receive purchase | Persist receipt and received lines, update order received quantities/status, post stock receipts and update location cost |
| Process customer return | Validate against original sale, create return, process refund/credit and route quantity to sellable or non-sellable stock |
| Supplier return | Record supplier return and post stock-out movement against the correct location and cost basis |
| Transfer stock | Validate source, post transfer-out and transfer-in, create destination availability relationship if missing, and link both movements to one transfer |
| Correct physical quantity | User enters actual quantity and reason; SKM computes the difference and posts an adjustment |
| Resolve quarantine/damage | Post the corresponding release/write-off movement and update non-sellable lifecycle |
| Complete optional stocktake | Compare snapshot to physical counts and post variance adjustments through the same inventory posting service |

### 4.1 Quantity correction is not restocking

These actions must remain distinct:

- **Receive/restock:** “I received 10 additional units.” This is an inbound receipt event with receipt/cost provenance.
- **Correct quantity:** “The actual quantity is 63; SKM currently records 65.” This is a negative adjustment of 2 with a reason.

The user-facing quantity editor should accept the actual count, not ask the user to calculate a movement amount. The server calculates:

`adjustment = actual_quantity - current_quantity`

If the result is zero, no inventory movement is created. If it is non-zero, SKM records the signed variance and the before/after quantities. Require a reason and appropriate role/approval policy. Never directly overwrite the balance from the client.

The same principle applies when actual quantity is higher than the recorded quantity: it is a positive adjustment, not a purchase receipt.

### 4.2 Stocktake remains optional

The new ordinary workflow does not require stocktake sessions. A user can correct one product's physical quantity directly from its inventory row or product profile.

Keep stocktake for businesses that want periodic full or partial verification, scheduled audits, or formal reconciliation. A completed stocktake must use the same inventory posting path as a manual quantity correction. It must not become a second balance system.

---

## 5. Cost and valuation architecture

Keep the following values distinct:

1. **Default purchase cost:** product-level reference/default for planning.
2. **Actual receipt unit cost:** what was actually paid/received for a specific receipt line.
3. **Location average unit cost:** current inventory valuation basis at a specific location.
4. **Transfer cost:** carries the source inventory cost into the destination without treating the transfer as a new purchase.
5. **Sale cost snapshot:** cost basis used when the sale is posted, for COGS and historical margin.
6. **Return cost:** restocked returned units should restore the applicable historical cost basis, not blindly use today's product default.

The current location balance already has `average_unit_cost_minor`. Retain the chosen valuation method consistently (the existing implementation uses weighted-average behaviour) and document exact rounding.

For a receipt, update weighted average using the previous on-hand quantity and average cost plus the received quantity and actual receipt cost. Handle zero balance and missing cost explicitly. Do not silently invent cost when none is known.

Valuation reports should expose incomplete-cost warnings rather than present incomplete totals as fully valued.

Money remains integer minor units with an explicit ISO currency code. Quantity and money arithmetic must be performed with PostgreSQL numeric/integer-safe calculations and deterministic rounding.

---

## 6. Pricing, discounts and promotions

Product selling price is a default, not the historical truth of a completed sale.

### 6.1 Target concepts

- Product default selling price.
- Product default purchase cost.
- Optional price history for changes to default prices.
- Optional named price lists or customer-specific prices when a real business use case requires them.
- Optional promotions with start/end time, eligibility and priority rules.
- Line-level discount.
- Order-level discount.
- Tax calculation and tax snapshot.
- Permission limits and approval for exceptional discounts.

Do not add every advanced pricing table in the first migration. Start with correct transaction semantics and price history. Introduce price lists/promotions as separate, testable capabilities.

### 6.2 Sale snapshots and discount allocation

A completed sale must preserve the exact applied values:
- Product name, SKU and unit snapshots.
- Quantity.
- Unit selling price.
- Line discount.
- Allocated order-level discount.
- Tax basis/rate and tax amount.
- Final line amount.
- Currency.

The header-level discount must be persisted and included in the database calculation. Allocate order-level discounts across eligible lines using a deterministic proportional method, with a documented rounding rule and a final remainder assignment so allocated amounts sum exactly to the header discount.

Prefer an explicit line field such as `order_discount_allocated_minor` (or an equivalent allocation table) rather than trying to reconstruct the discount later. Preserve the total applied discount and the final line amount.

Returns must use the original sale-line snapshots and the allocated discount/tax amounts. Editing a product price or promotion later must never rewrite a completed sale or its return basis.

---

## 7. Atomic business operations and RPC boundaries

The database, not a sequence of browser requests, must own the integrity boundary for operations that affect multiple records.

Proposed operation boundaries (RPC names are illustrative and must be checked against existing functions before implementation):

- `create_catalog_item_with_location`: product, category reference, location availability, initial balance and optional opening movement.
- `post_inventory_adjustment`: actual quantity, reason, actor/role validation and movement/balance update.
- `complete_sale`: validate sale draft, calculate/persist discounts, issue inventory, record completion and related financial effects.
- `receive_purchase`: receipt, receipt lines, purchase order quantities/status, inventory movements and valuation.
- `process_sales_return`: return, original-sale quantity guard, disposition, inventory effects and settlement.
- `complete_stock_transfer`: source and destination movements, both balances and destination association.
- `resolve_non_sellable_stock`: release or write-off with corresponding inventory effects.
- Existing stocktake RPCs remain, but use the same ledger posting primitive.

Each operation should be idempotent where retries can occur. A repeated request with the same idempotency key must return the already-posted result, not duplicate stock, payment or receipt records.

The posting functions should be narrow and reusable. Business workflows call the shared posting primitive rather than each implementing their own balance update logic.

Do not allow a client to call a low-level function in a way that bypasses source-document validation or role checks.

---

## 8. Product profile and shared read models

Add a dedicated product profile route as a read-oriented workspace for one product. It should not become another place where duplicate product data is maintained.

### Product profile sections

1. **Overview:** product name, SKU/barcode, category, unit, type and status.
2. **Pricing:** current defaults, price history and permitted pricing actions.
3. **Location stock:** sellable quantity, reorder level, average cost and valuation for every associated location.
4. **Non-sellable stock:** quarantine/damaged/write-off status and resolution history.
5. **Activity timeline:** opening stock, receipts, sales, returns, adjustments, transfers, stocktakes and non-sellable resolutions.
6. **Performance:** sales quantities, purchase quantities and margin/valuation insights derived from authoritative records.

Catalogue remains responsible for product identity and descriptive information. Inventory remains responsible for stock operations. The product profile brings the information together and routes the user to the correct action.

### Shared filtering

Create reusable query/filter behaviour for:
- Category.
- Product/service type.
- Location.
- Active/archived state.
- Search by name, SKU or barcode.
- Stock status and non-sellable status where relevant.

Category is a product attribute, not an inventory bucket. Selecting a category filters products and their associated location balances; it must not create category-specific stock records.

### Read models

Use database views or carefully scoped queries for:
- Business-wide stock totals across all locations.
- Location-specific stock.
- Product profile timeline.
- Inventory valuation and missing-cost warnings.
- Dashboard stock summaries.

Business-wide totals must aggregate all eligible locations. Never use the default-location compatibility table as the source for a multi-location total.

Views must be reviewed for RLS/security-invoker behaviour. Read models are projections, not additional writable sources of truth.

---

## 9. Canonical data ownership

| Fact | Authoritative owner | Derived/read by |
|---|---|---|
| Product identity, SKU, barcode, unit, category | `catalog_items` and category master | Catalogue, Inventory, Sales, Purchasing, profile, reports |
| Product availability at a location | `location_catalog_items` | Location catalogue, stock workflows |
| Current sellable quantity | `location_inventory_stock` | Inventory, profile, dashboard, reports |
| Sellable stock history | `location_inventory_movements` | Product timeline, activity and audit views |
| Non-sellable stock lifecycle | `location_non_sellable_stock` plus linked resolution events | Inventory, product profile, valuation |
| Sale price actually charged | Completed `sale_items` snapshots and discount allocation | Receipt, returns, reports |
| Purchase cost actually received | `purchase_receipt_items` | Stock valuation and supplier/purchase history |
| Location average inventory cost | `location_inventory_stock` | Valuation and COGS calculations |
| Customer return and settlement | Return, return lines, refund/credit records | Customer ledger, stock and reports |
| Transfer | Transfer and transfer lines, linked paired movements | Both location balances and product history |
| Physical count | Stocktake item or direct correction request | Adjustment movement and product timeline |
| Subscription entitlement | Existing subscription/entitlement records | Feature access and usage enforcement |

Avoid storing the same operational fact independently in a second module. Snapshot data is an intentional historical copy, not a competing current source of truth.

---

## 10. Security and integrity

Before launch, review every table, view, trigger, function and grant.

Required controls:
- RLS on tenant-owned tables.
- Composite business-aware foreign keys where practical.
- Business membership and role validation inside write functions.
- Location-to-business validation.
- Explicit least-privilege grants; revoke direct writes when operations must use RPCs.
- Hardened `SECURITY DEFINER` functions with fixed safe `search_path`.
- Safe view behaviour and no accidental RLS bypass.
- Quantity and money constraints.
- Unique constraints for business/location/product balances and idempotency keys.
- Immutable posted movement and completed transaction history.
- Audit actor, timestamp and reason for sensitive changes.
- Tests for cross-business ID substitution and unauthorized role access.

Subscription entitlements must be enforced server-side for gated operations. The live payment provider/collection integration remains a separate launch-readiness task; it must not be confused with the product/inventory schema redesign.

---

## 11. Migration and implementation plan

Do not perform a big-bang rewrite. Use additive migrations, backfills, validation and gradual cutover.

### Phase 0 — Baseline and safeguards
- Capture main commit, current migrations and schema inventory.
- Identify all readers, writers, triggers, views, RPCs, reports and external dependencies of legacy inventory tables.
- Record current balance totals per business/location/product.
- Verify ledger-to-balance reconciliation and identify historical exceptions.
- Establish regression tests for current sale, receipt, return, transfer, adjustment, stocktake, quarantine, release and write-off flows.
- Keep the production `main` branch stable.

### Phase 1 — Canonical inventory integrity
- Confirm `location_inventory_stock` and `location_inventory_movements` as the sole future inventory model.
- Add source provenance and idempotency in a backward-compatible migration.
- Enforce immutable posted movements and compensating reversals.
- Ensure all posting operations use shared, transaction-safe primitives.
- Add reconciliation queries and tests.

### Phase 2 — Transactional product creation
- Implement the atomic product/location/opening-stock operation.
- Support zero opening stock without a fake movement.
- Validate category and unit once.
- Make retries safe.
- Preserve existing catalogue data and user-facing workflows.

### Phase 3 — Quantity correction and inventory UX
- Add direct actual-quantity correction from Inventory and product profile.
- Require reason and permission.
- Calculate the variance server-side.
- Record no movement for a zero difference.
- Keep stocktake optional and reuse the same adjustment posting path.

### Phase 4 — Product profile and shared filters
- Add product profile route.
- Build timeline from existing transaction records and inventory movements.
- Standardize category/location/search filters.
- Keep the product identity authoritative in the catalogue.

### Phase 5 — Pricing and discount integrity
- Fix order-level discount persistence and allocation.
- Add price history.
- Define tax and rounding rules.
- Preserve all historical transaction snapshots.
- Add promotion/price-list capabilities only when their use cases and permission rules are fully specified.

### Phase 6 — Purchasing, sales, returns and transfers
- Audit each end-to-end operation for atomicity and idempotency.
- Ensure each stock effect is posted exactly once.
- Ensure returns reference original sale snapshots and original quantities.
- Ensure transfer source and destination effects are paired and atomic.

### Phase 7 — Reporting and dashboard
- Replace all legacy inventory reads with canonical location-aware read models.
- Make business-wide totals aggregate all locations.
- Reconcile reports against source documents and movements.
- Verify valuation and COGS with missing-cost handling.

### Phase 8 — Legacy retirement
Only after a dependency scan and reconciliation:
- Stop all writes to legacy inventory tables.
- Remove compatibility triggers after no active reader/writer depends on them.
- Preserve historical data through archival or safe read-only migration as required.
- Drop legacy tables only in a separately reviewed migration with explicit backup and rollback plan.

### Phase 9 — Security, subscriptions and launch readiness
- Complete RLS/RPC/view/grant audit.
- Test subscription limits and entitlements.
- Integrate and verify live payment receiving separately.
- Update README and architecture documentation to match the shipped product.
- Run end-to-end regression and backup/restore checks.

---

## 12. Required acceptance tests

No phase is complete based only on a successful build. Validate the business result in the database and UI.

### Product and opening stock
- Create product at a location with quantity 0.
- Create product with positive opening quantity.
- Confirm one product identity, one location association and exactly one opening movement when quantity is positive.
- Force a failure and verify no partial product/location/stock record remains.
- Retry the same operation and verify no duplicate.

### Quantity and inventory
- Sell 5 from 50 and verify 45.
- Receive 10 into 45 and verify 55, with receipt cost and provenance.
- Correct 55 to 52 and verify one adjustment of -3 with reason.
- Correct 52 to 52 and verify no movement.
- Correct 52 to 54 and verify one adjustment of +2—not a purchase receipt.
- Reject negative or over-precision values where the unit does not permit them.
- Verify insufficient stock cannot be issued.

### Multiple locations and transfers
- Same product identity at two locations.
- Different balances and reorder levels per location.
- Transfer 5 from source to destination and verify paired movements and exact balance changes.
- Reject transfer if source stock is insufficient.
- Retry a transfer and verify no duplicate posting.
- Verify business-wide totals equal the sum of location balances.

### Returns and non-sellable stock
- Restock return increases sellable stock using the correct historical cost.
- Quarantine/damaged return does not increase sellable stock.
- Release updates sellable and non-sellable quantities correctly.
- Write-off is permanent and traceable.
- Prevent returning more than the original sale quantity.
- Verify refunds and credit notes reconcile with the return.

### Pricing and sales
- Product price changes do not rewrite old sales.
- Line and order discounts persist and reconcile exactly.
- Allocated order discount equals the header discount.
- Rounding remainder is deterministic.
- Partial returns use the original sale's effective discount and tax.
- Sale completion updates stock, payment/receivable and reports once.

### Stocktake
- Normal inventory operations do not require a stocktake.
- Direct quantity correction works without creating a stocktake session.
- Optional stocktake still snapshots and reconciles correctly.
- Stocktake variances use the same ledger posting path.

### Security and concurrency
- Cross-business IDs are rejected.
- Unauthorized roles cannot perform restricted actions.
- Concurrent sales cannot oversell the same balance.
- Concurrent transfers cannot produce negative source stock.
- Duplicate requests with the same idempotency key do not duplicate effects.
- Failed transactions leave no partial records.

---

## 13. Decisions and deliberate non-goals

### Decisions adopted in this blueprint
- The location-aware inventory model is the target canonical model.
- The existing product master remains business-wide.
- Product identity is not duplicated per location.
- The inventory ledger and balances are separate: ledger for history, balance for current fast reads.
- Quantity correction is an adjustment, never a receipt.
- Stocktake remains optional.
- Product profile is a unified read/workspace, not a second source of product data.
- Historical transactions preserve applied prices, discounts, taxes and costs.
- Legacy structures are not dropped until proven safe.

### Not included in the first implementation
- A complete accounting/general-ledger replacement.
- Complex unit conversions without a validated business need.
- Arbitrary custom workflow engines.
- Multi-currency conversion of historical transactions.
- Advanced customer-specific pricing and promotion engines before core discount correctness.
- Destructive table replacement or a big-bang database migration.

---

## 14. Review gate before implementation

This document is the proposed target architecture, not an executed migration. Before schema work begins, review:
1. Canonical inventory ledger and legacy bridge retirement approach.
2. Quantity correction UX and reason/approval rules.
3. Product creation and opening-stock transaction boundary.
4. Pricing/discount allocation and return calculations.
5. Product profile scope and timeline source strategy.
6. Migration order and regression test gates.

Implementation should begin only after these architecture decisions are accepted and the exact dependencies of the affected current RPCs, triggers and UI workflows are mapped.
