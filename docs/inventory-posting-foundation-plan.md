# SKM Inventory Posting Foundation

**Branch:** `skm-upgrade/architecture-blueprint`  
**Baseline:** Live schema inspected 30 December 2026  
**Status:** Shared posting core and sale-level discount persistence implemented and database-tested; return, transfer and quarantine posting migrations remain in progress.

## 1. Current state confirmed

The canonical stock model is:

- `location_inventory_stock`: one sellable balance per business, location and product.
- `location_inventory_movements`: immutable movement history with before/after quantities, cost, actor and optional transfer reference.
- `location_non_sellable_stock`: damaged and quarantined stock lifecycle.

The existing private function `private.record_location_inventory_movement` already provides the strongest current posting path. It validates product/location ownership, quantity precision, stock sufficiency, opening-stock rules, average-cost updates, balance changes and movement insertion in one transaction.

Current callers include:
- Manual inventory receipt, issue and adjustment through the public RPC.
- Purchase receipt processing.
- Stocktake reconciliation.

The following operations still implement their own balance/ledger writes:
- Sale completion.
- Customer-return restocking.
- Stock transfer in/out.
- Quarantine release.

The movement table already permits all required movement types: `opening`, `received`, `issued`, `adjustment_in`, `adjustment_out`, `transfer_in`, and `transfer_out`. No new movement type is required for the shared posting work.

## 2. Target posting contract

Introduce a private, non-API-callable posting core that performs the canonical stock mutation. It must:

1. Validate that the product is a physical product belonging to the business.
2. Validate that the location is active and belongs to the business.
3. Create a zero balance row if needed, then lock the exact business/location/product row.
4. Enforce positive quantities with at most four decimal places.
5. Enforce no negative sellable stock for outgoing movements.
6. Calculate the before and after quantities from the locked balance.
7. Apply weighted-average cost for incoming stock with a known cost.
8. Use the current average cost for outgoing stock.
9. Preserve a supplied transfer reference when applicable.
10. Update the balance and insert the movement in the same transaction.
11. Return the inserted movement ID.

The core is an internal primitive, not a generic client-facing JSON endpoint. Public RPCs retain their own authentication, business-role, workflow and business-record validation before calling it. Its EXECUTE privilege must be restricted so authenticated and anon clients cannot call it directly.

## 3. Workflow responsibilities

| Workflow | Workflow-specific validation retained | Posting operation |
|---|---|---|
| Manual receipt / issue / adjustment | Owner/admin/manager; notes for adjustments | Shared core |
| Purchase receipt | Approved/partially received order; outstanding quantities; receipt records | Shared core |
| Sale completion | Sale is a valid draft; sale role permissions; grouped product quantities | Shared core, issued |
| Customer return | Completed sale; remaining returnable quantity; disposition and settlement | Shared core, received only for restock |
| Transfer | Active distinct locations; source availability; destination catalogue association; transfer record | Shared core, transfer_out + transfer_in |
| Stocktake | Draft session; all items counted; unchanged snapshot | Shared core, adjustment_in/out |
| Quarantine release | Valid lifecycle transition and role | Shared core, received |

Workflow-level functions must keep their outer database transaction. If any ledger posting or related business record fails, the entire workflow must roll back.

## 4. Important implementation safeguards

- Preserve current role differences. Sale completion permits staff/accountants under its existing rules, while manual inventory and transfers have stricter roles. The private core must not accidentally broaden client permissions.
- Preserve deterministic row-lock ordering for multi-product sales and multi-location transfers to reduce deadlock risk.
- Preserve transfer pair linkage on both movement rows and the transfer item record.
- Preserve the original sale cost snapshot when restocking a return; do not blindly use the current average cost.
- Preserve stocktake stale-snapshot protection.
- Do not remove legacy inventory mirrors during this phase.
- Do not rewrite existing movement history or balances during migration.
- Verify helper privileges, SECURITY DEFINER/empty search_path configuration, RLS assumptions and all public wrapper grants after implementation.
- Test each operation in a rolled-back transaction before relying on application testing.

## 5. Sale-discount persistence — implemented

Migrations `20261230_000008_persist_sale_level_discounts_and_partial_returns.sql`, `20261230_000009_atomic_sale_discount_line_allocation.sql`, and `20261230_000010_replace_legacy_sale_line_total_constraint.sql` implement the sale-discount integrity correction.

- `sales.sale_level_discount_minor` preserves the amount entered as the overall sale discount.
- `sale_items.sale_level_discount_allocation_minor` preserves the allocated amount on each sale line, separately from the manually entered line discount.
- The overall discount is allocated proportionally against each line's subtotal after line discounts and before tax, using deterministic largest-remainder allocation in integer minor units.
- Allocation amounts sum exactly to the entered overall discount. Tax remains separate and is not discounted by this operation.
- Each line total is recalculated as subtotal minus line discount minus allocated sale-level discount plus tax.
- `sales.discount_minor` remains the total of both discount types, preserving existing report and return consumers.
- `sales_return_items.sale_level_discount_minor` records the sale-level portion of each return line; its existing `discount_minor` records the combined returned discount.
- Partial returns use cumulative proportional rounding independently for each discount component. Multiple partial returns therefore reconcile exactly to the original line's subtotal, discounts, tax and total.
- The existing seven-argument `save_sale` RPC remains available for compatibility. The new eight-argument overload accepts the overall discount. Draft edits reset and reallocate the discount from the new inputs rather than accumulating old allocations.

The Sales UI now sends the overall discount to the database, restores it correctly when editing a draft, prevents an overall discount larger than the remaining item subtotal after line discounts, and prints the line and overall discount breakdown separately.

### Verification

An authenticated-owner transaction test used two sale lines, line-level discounts, tax and a 151-minor-unit overall discount. It verified:
- The sale header stored the entered overall discount separately.
- Line allocations summed exactly to 151.
- The sale header discount total included line and overall discounts.
- The final sale total matched the calculated subtotal minus all discounts plus tax.
- Three partial returns, including two partial returns against the same line, reconciled exactly to the original sale total and all discount components.
- A draft edit from an overall discount to zero cleared previous allocations and retained the line discount.
- An overall discount above the discountable subtotal was rejected.

All test transactions were rolled back. No test sale, return, cash transaction, credit note, or stock movement was retained.

## 6. Implementation order

1. **Complete:** Add and verify the restricted internal posting core.
2. **Complete:** Refactor the existing location movement function to delegate to the core without changing its public contract.
3. **Complete:** Migrate sale completion and test stock issue + sale atomicity.
4. Migrate returns, transfers and quarantine release one workflow at a time, preserving their special costing and references.
5. Run database privilege/security checks and end-to-end workflow tests.
6. **Complete:** Persist sale-level discounts and allocate them to lines; reconcile partial returns and verify rounding.
7. Update the dependency map only after implementation and verification are complete.

## 7. First implementation verification

Migration `20261230_000006_shared_location_inventory_posting_core.sql` was applied successfully. The existing guarded location movement function now delegates to the new private core. The core supports all existing movement types, including paired transfer movements, and accepts an optional transfer reference.

Verified in the live database:
- Authenticated callers can execute the existing guarded wrapper.
- Authenticated and anon callers cannot execute the private core directly.
- The core is SECURITY DEFINER with an empty search path.
- A temporary receipt movement executed successfully through the guarded wrapper under an authenticated owner context.
- The test transaction was rolled back; a follow-up query confirmed no test movement row remained.
- No existing inventory balance or movement history was changed by the migration.

Migration `20261230_000007_route_sale_completion_through_shared_posting_core.sql` was then applied. Sale completion retains its original draft, role, location, product and insufficient-stock checks, but delegates the actual stock issue and ledger insertion to the shared core. The stock rows are still preflight-locked in deterministic product order before posting.

A rolled-back authenticated-owner test created a temporary sale for 0.0001 units, completed it, and verified an `issued` movement with the correct before/after balance and average cost. The sale and movement were both absent after rollback. The shared core remains inaccessible directly to authenticated and anon roles.
