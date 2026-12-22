# SKM Product Entitlements & Delivery Roadmap

**Product:** Sena Krest Maven (SKM)  
**Positioning:** Business, in view. Excel simplified for business.  
**Document status:** Working product specification and audit backlog  
**Last reviewed:** 2026-12-19  
**Scope:** Product capabilities, subscription entitlements, billing, gaps, delivery order and acceptance criteria.

> This document is the planning source of truth for the next product-development stage. It does not itself change production entitlements, prices, database records or application behaviour. Items marked proposed or to verify must not be treated as shipped.

---

## 1. Product direction

SKM is one business-management platform for businesses of different sizes and industries. It should replace scattered spreadsheets and disconnected tools with a coherent operational workspace.

The product must:
- Be useful on the free Starter plan, not a crippled demo.
- Make each paid tier visibly and functionally more capable.
- Scale from a single operator to multi-business organizations.
- Keep business data isolated by tenant and preserve each business's currency and timezone.
- Support international customers without confusing subscription billing currency with business transaction currency.
- Enforce plan limits centrally and consistently across UI, API/RPC and database operations.

## 2. Pricing principles (approved direction; exact USD price book pending)

The owner supplied these intended reference prices in KES:

| Plan | Monthly reference | Annual reference |
|---|---:|---:|
| Starter | Free | Free |
| Pro | KSh 1,300 | KSh 11,000 |
| Business | KSh 4,500 | KSh 37,000 |
| Enterprise | KSh 8,500 | KSh 78,000 |

Commercial direction:
- USD is SKM's canonical/base pricing currency.
- A customer can select a supported billing currency. The selected currency controls the displayed and payable regional price.
- Maintain controlled regional price books rather than recalculating customer prices from a live FX rate on every page view.
- Review regional prices periodically and record effective dates.
- Keep subscription billing currency independent from each business's operational currency.
- Preserve the agreed price reference while deriving and approving the actual USD and regional price points. Do not silently substitute rounded estimates.
- Annual pricing may be discounted, but margin, payment fees, taxes and support costs must be modelled before publication.
- No production prices or payment collection should be activated until explicitly approved.

## 3. Current foundation — discovered in the application/database review

The review identified these existing product areas. Their presence does not imply every workflow is complete or production-hardened; each module still needs a functional and permission audit.

### 3.1 Operational modules
- Product/service catalogue, product identifiers and pricing.
- Customer and supplier records.
- Inventory and stock movements.
- Purchasing, purchase plans/orders and receiving workflows.
- Sales, stock validation, receipts and payment recording.
- Expenses and profitability foundations.
- Customer credit, repayments and customer ledger.
- Supplier accounts, payables and supplier ledger.
- Cash/bank/mobile-money account foundations, transfers and financial transactions.
- Dashboard and reports.
- Team membership and role/permission foundations.
- Settings, profile, account security and help guide.

### 3.2 Platform foundations
- Supabase authentication and tenant-oriented business data.
- Business-specific ISO currency and timezone design.
- Integer minor-unit monetary storage.
- Subscription plan and entitlement records.
- Subscription history and plan-change request foundations.
- Add-on catalogue and usage-tracking foundations.
- PWA/mobile workspace foundations.

### 3.3 Important verification caveat
A database row, page, menu item, migration or entitlement flag is not proof of a complete user-facing feature. For every capability below, verify the end-to-end workflow, RLS, server-side enforcement, failure states, auditability and tests before calling it shipped.

---

## 4. Existing plan limits — baseline found during review

The live plan configuration was observed with the following limits. Re-read the live database before any migration or billing launch; this table is a snapshot, not a command to preserve every value unchanged.

| Limit | Starter | Pro | Business | Enterprise |
|---|---:|---:|---:|---|
| Businesses | 1 | 1 | 3 | Custom |
| Locations | 1 | 1 | 5 | Custom |
| Staff seats | 1 | 5 | 20 | Custom |
| Active catalogue items | 100 | 2,000 | 10,000 | Custom |
| Customers | 100 | Unlimited | Unlimited | Custom |
| Suppliers | 20 | Unlimited | Unlimited | Custom |
| Monthly transactions | 100 soft limit | Unlimited | Unlimited | Custom |

The existing configuration also contains feature-level flags/values for dashboards, inventory, reports, profit analysis, permissions, audit, automation, API, exports, multi-location and stock transfers.

**Known concern from review:** feature entitlements were observed using informational enforcement modes in places. A configured entitlement is not an access-control boundary. Audit and implement central enforcement before charging for gated capabilities.

---

## 5. Proposed customer-facing plan differentiation

This is a proposed product packaging baseline. It must be reconciled with the live entitlement schema and actual module readiness before being activated.

### Starter — useful essentials, free
For a new or small operation that needs reliable records.
- 1 business, 1 location, 1 staff seat.
- 100 active catalogue items.
- Core sales, purchases, expenses and payments.
- Basic inventory, customer and supplier management.
- Basic dashboard and essential reports.
- Basic statements/ledger visibility.
- Basic CSV/Excel import and export, subject to safe limits.
- Standard help resources and account security.

Starter must remain genuinely useful. Do not withhold basic data portability or security to force an upgrade.

### Pro — deeper control and insight
For a growing business that needs more capacity and analysis.
- Everything in Starter.
- 2,000 active catalogue items.
- 5 staff seats.
- Unlimited customers and suppliers.
- Advanced dashboard, charts and financial analysis.
- Sales, margin, expense and cash-flow comparisons.
- Stronger inventory insights and stock movement analysis.
- Customer and supplier statements and ageing.
- Full standard exports and enhanced Excel import.
- Standard role/permission controls.
- Basic workflow automation and scheduled reporting, once implemented.

### Business — multi-operation management
For organizations operating several businesses or locations.
- Everything in Pro.
- Up to 3 businesses.
- Up to 5 locations per business (confirm intended counting model).
- Up to 20 staff seats per business (confirm intended counting model).
- 10,000 active catalogue items per business (confirm intended counting model).
- Location-level inventory and stock transfers.
- Consolidated reporting across businesses/locations.
- Advanced staff permissions and approval workflows.
- Detailed activity/audit history.
- Advanced automation.
- Limited API/integration capacity with documented quotas.

### Enterprise — organizational scale and control
For larger organizations with advanced operational requirements.
- Everything in Business.
- Configurable/negotiated business, location, staff and catalogue capacity.
- Organization-wide dashboards and consolidated reporting.
- Advanced role design, administrative controls and audit retention.
- Expanded API/integration quotas and integration support.
- Custom workflows and approval chains.
- Data retention, backup and support options appropriate to contract.
- Priority support and agreed service terms.

**Enterprise price/capacity note:** the supplied reference price is an entry point, not evidence that unlimited capacity or high-touch support is economically viable at that price. Define fair-use limits and quote exceptional requirements separately.

---

## 6. Entitlement catalogue and implementation requirements

### 6.1 Capacity entitlements
Centralize and enforce:
- Business count.
- Locations per business.
- Staff seats per business or billing account (decision required).
- Active catalogue items.
- Customer and supplier counts.
- Monthly transaction counts and the definition of a transaction.
- File/storage capacity.
- API calls and integration connections.
- Automation runs and scheduled reports.
- Audit-log retention.
- Data export/backup frequency and retention.

Every limit needs:
1. A canonical entitlement key and unit.
2. A defined counting scope (billing account, business, location, user or period).
3. Server-side enforcement.
4. A clear upgrade path and usage display.
5. Grace-period/over-limit behaviour.
6. Tests for concurrency and boundary conditions.

### 6.2 Feature entitlements
Use stable keys rather than page-name checks. Candidate capabilities:
- dashboard.basic / dashboard.advanced / dashboard.consolidated
- reports.basic / reports.advanced / reports.scheduled
- analytics.profit / analytics.cashflow / analytics.forecast
- inventory.basic / inventory.advanced / inventory.multi_location / inventory.transfers
- team.roles.basic / team.roles.custom / team.approvals
- audit.basic / audit.advanced / audit.retention_days
- exports.basic / exports.advanced / imports.excel
- automation.basic / automation.advanced / automation.monthly_runs
- api.access / api.monthly_requests
- integrations.connections / integrations.advanced
- support.standard / support.priority

Do not create overlapping entitlements that make the same capability billable twice. Document whether a feature is included in a tier or supplied by an add-on.

### 6.3 Central enforcement
Implement a single entitlement service/policy layer with:
- Typed entitlement definitions and safe defaults.
- Server-side checks for privileged mutations and RPCs.
- UI capability/limit helpers for navigation and explanations (UI checks are not security).
- Tenant-scoped usage calculations.
- Consistent errors with upgrade guidance.
- Graceful downgrade behaviour: preserve records, prevent new over-limit creation, and never silently delete business data.
- Tests proving a user cannot bypass limits through direct API/RPC calls.

---

## 7. Product gaps and feature backlog

Priority labels:
- **P0:** required before paid subscriptions or before the affected plan is honestly marketed.
- **P1:** important core product capability.
- **P2:** differentiator/expansion feature.
- **Research:** requires provider, legal, cost or feasibility investigation.

### 7.1 Multi-business and multi-location operations — P0 for Business tier
Review found multi-business plan limits, but the user experience and location-specific data model require end-to-end verification and likely further implementation.

Deliver:
- Billing-account/business relationship and business switcher.
- Create, edit, archive and switch businesses.
- Location records with business ownership, timezone/address/contact metadata as appropriate.
- Location-specific stock balances and stock movements.
- Transfers with dispatch, receipt, partial receipt, cancellation and audit trail.
- Location-aware sales, purchases, expenses and cash accounts where relevant.
- Consolidated and per-location reporting.
- Permission scopes by business and location.
- Explicit handling of shared catalogue vs location-specific pricing/stock.
- Migration path for existing single-location data.

Acceptance:
- A member can only see businesses/locations they are authorized for.
- Transfers reconcile source and destination quantities without duplication.
- Reports can filter by location and consolidate without double counting.
- Starter/Pro cannot create additional locations through direct RPC/API calls.

### 7.2 Audit and activity history — P0 for Business/Enterprise
Deliver append-only, tenant-scoped audit events for sensitive actions:
- Product creation, edits and price changes.
- Stock adjustments, receiving and transfers.
- Sales, voids, returns, refunds and payment changes.
- Expense and supplier/customer ledger changes.
- Staff invitations, role changes and access revocation.
- Business/location/settings changes.
- Subscription, entitlement and add-on changes.
Include actor, business, location when relevant, action, entity type/id, timestamp, request/correlation ID and safe before/after data. Never store passwords, tokens or unnecessary personal data.

Acceptance:
- Events cannot be edited/deleted by ordinary business users.
- Sensitive operations create an event transactionally.
- Access to audit history is permission- and plan-controlled.
- Retention is explicit and tested.

### 7.3 Returns, refunds and credit notes — P1
Deliver:
- Full and partial sale returns linked to original sale lines.
- Return reasons and condition of returned goods.
- Restock, damaged, quarantine and write-off dispositions.
- Refunds by supported payment method and refund status.
- Customer credit notes/store credit where applicable.
- Correct reversal of revenue, tax, discounts and cost of goods.
- Audit trail and printable return/refund documents.

Acceptance:
- Cannot return more quantity/value than the original sale permits.
- Refund and stock effects are idempotent and reconcile with ledgers/reports.
- Original sale remains traceable.

### 7.4 Notifications and reminders — P1
Deliver an in-app notification centre with preferences and read state:
- Low-stock/reorder warnings.
- Overdue customer balances.
- Supplier bills due.
- Pending approvals.
- Failed imports/exports or integration events.
- Subscription renewal/payment failures.
- Security and team-membership events.
Add email/push channels only with user consent and deliverability controls. Avoid noisy duplicate alerts.

### 7.5 Data portability, backup and recovery — P0/P1
Deliver:
- CSV/XLSX exports for catalogue, customers, suppliers, inventory, sales, purchases, expenses and ledgers.
- Date/business/location filters and clear export timestamps.
- Excel/CSV import with preview, column mapping, validation, duplicate detection and error report.
- Import dry-run and idempotency safeguards.
- Downloadable business data archive.
- Documented backup and recovery strategy, including database/provider backups and restore testing.
- Data deletion/export workflows aligned with privacy and legal requirements.

Acceptance:
- Import never silently overwrites records.
- Failed rows are reported with actionable reasons.
- Exports respect tenant permissions and selected filters.
- Restore procedure is tested, not merely documented.

### 7.6 Quotations, invoicing and documents — P1
Verify existing receipt/invoice coverage first. Add where missing:
- Quotations/estimates with expiry and acceptance.
- Convert accepted quotation into sale/order without duplicate revenue.
- Professional invoices with numbering, due dates, tax and payment status.
- Customer statements and downloadable PDFs.
- Credit/debit notes where legally and operationally appropriate.
- Configurable business logo, address, contacts and document footer.

### 7.7 Inventory and purchasing intelligence — P1
- Barcode/QR scanning using device camera and compatible scanners.
- Product variants (size, colour, unit, pack) where needed.
- Batch/lot and expiry tracking for relevant industries.
- Serial-number tracking for relevant products.
- Stock counts and reconciliation.
- Purchase suggestions from sales velocity, lead time and reorder levels.
- Supplier price history and purchase cost comparisons.
- Stock ageing, dead stock and margin analysis.
- Multiple units of measure and conversion rules.

### 7.8 Financial and business intelligence — P1
Build on actual recorded data; never fabricate metrics.
- Revenue and sales trends by day/week/month.
- Gross profit and margin with transparent cost basis.
- Expenses by category and trend.
- Cash inflows/outflows and cash position.
- Receivables/payables ageing.
- Product and category performance.
- Stock valuation and stock movement.
- Business/location comparisons.
- Budget vs actual.
- Forecasting with assumptions and confidence caveats.
- Scheduled reports and downloadable management summaries.

Every metric needs a documented formula, treatment of refunds/discounts/tax, date basis, currency handling and reconciliation tests.

### 7.9 Automation and approvals — P1/P2
- Reorder reminders and draft purchase suggestions.
- Recurring expense templates.
- Scheduled reports.
- Approval workflows for discounts, refunds, stock adjustments and expenses.
- Threshold-based alerts.
- Configurable automation quotas and logs.
- Retry, pause and failure visibility.

### 7.10 Integrations — Research/P2
Potential integrations:
- M-Pesa payment collection/reconciliation.
- Bank statement imports and reconciliation.
- Accounting software.
- E-commerce and POS channels.
- KRA eTIMS and other jurisdictional tax systems.
- Email/SMS/WhatsApp notifications where lawful and supported.
- Public API and webhooks.

For each integration, document provider availability, credentials/secrets handling, fees, regional availability, compliance, rate limits, retry/idempotency and support ownership. Do not claim a tax/payment integration is available until certified/authorized as required and tested.

### 7.11 Industry workflows — P2
Keep the core platform generic, then add optional workflows for:
- Retail and wholesale.
- Restaurants/food service.
- Salons and personal services.
- Repair/service businesses.
- Small distribution and multi-branch operations.

Potential domain features: service bookings, service orders, recipes/ingredients, table/order workflows, bundles/kits, commissions and job costing. Validate demand before adding complexity to the core.

### 7.12 Business assistant — P2
A future assistant can answer questions using permission-filtered SKM data:
- "Which products made the most gross profit last month?"
- "Which customers have overdue balances?"
- "How did expenses change this quarter?"
- "What should I reorder?"
Must use authorized tenant data, cite the underlying records/period, explain formulas, avoid inventing figures and require confirmation before performing consequential actions.

---

## 8. Add-on catalogue review

The existing database contains these add-on concepts, but prices/billing intervals were not configured in the reviewed snapshot. Do not assume they are commercially ready.

| Add-on concept | Direction | Packaging rule |
|---|---|---|
| Additional storage | Keep | Metered capacity with clear retention and overage policy |
| Extra staff seats | Keep | Define whether seats apply per business or organization |
| Additional locations | Keep | Only useful once location architecture is complete |
| Advanced analytics | Redesign | Do not charge separately for analytics already included in Pro; sell distinct custom/forecasting/scheduled capabilities only |
| Automation expansion | Keep | Meter monthly runs and define included tier quotas |
| Integration pack | Keep | Define connectors, connection count and third-party costs |
| Premium support | Redesign | Define response targets, hours and eligible tiers |

Potential future add-ons:
- Additional businesses.
- API usage packs.
- Additional integration connections.
- Extended audit retention.
- Extended backup retention/storage.
- Messaging credits.
- Advanced custom dashboards.

Commercial controls:
- Every add-on must have a clear feature key, eligibility, price book, billing interval, usage unit, cancellation behaviour and refund policy.
- Prevent duplicate purchase of included features.
- Show recurring vs one-time charges clearly.
- Do not sell a capability until it exists and is supportable.

---

## 9. International currency and billing architecture

### 9.1 Keep three concepts separate
1. **Canonical pricing currency:** USD.
2. **Customer billing currency:** chosen from supported regional price books.
3. **Business operating currency:** each business's own ISO currency for its sales, purchases, expenses and accounts.

A customer may pay SKM in USD while recording business transactions in KES. These values must never be mixed.

### 9.2 Price book requirements
- Currency code, plan, interval, amount in integer minor units.
- Region/market eligibility.
- Effective-from/effective-to timestamps.
- Published/draft status and version.
- Tax treatment and whether displayed price includes tax.
- Provider price/price ID mapping.
- Existing-subscription grandfathering policy.
- Rounding and FX review policy.
- Explicit fallback when a currency is unsupported.

Never change an existing subscription's currency or price silently. Show the selected billing currency and renewal amount before checkout.

### 9.3 Subscription lifecycle
Implement:
- Checkout and verified payment webhook.
- Pending, trial (if offered), active, past-due, paused, cancelled and expired states.
- Idempotent webhook processing.
- Renewal and invoice/receipt history.
- Failed payment retries and grace period.
- Cancellation at period end and immediate cancellation policy.
- Upgrade proration policy.
- Downgrade at renewal with data-preserving over-limit mode.
- Refund and dispute handling.
- Reconciliation between provider transactions and SKM subscription records.

Payment providers and regional payment methods must be researched before selection. Never trust a client-side "payment successful" callback as proof of payment.

---

## 10. Security, tenancy and reliability requirements

- Preserve strict business_id/tenant isolation and RLS.
- Verify every RPC and server action checks membership and required role.
- Keep service-role credentials server-side only.
- Use least-privilege roles and scoped location permissions.
- Protect uploads with private storage, ownership checks, file limits and safe content handling.
- Add audit events for sensitive changes.
- Use idempotency for payment, import, transfer, refund and webhook operations.
- Use database transactions for multi-record financial/stock operations.
- Maintain integer minor-unit money; no floating-point currency arithmetic.
- Define tax and rounding behaviour explicitly.
- Add rate limits and abuse controls for public APIs.
- Test backup restoration and incident recovery.
- Provide account export and deletion processes consistent with applicable law.
- Do not expose one business's records in another business's search, exports, reports, notifications or assistant responses.

---

## 11. Suggested delivery sequence

This is a dependency-aware order, not a promise that every item is completed in one release.

### Phase A — Verify and harden the foundation (P0)
- [ ] Re-audit all current modules and end-to-end flows.
- [ ] Inventory all plan entitlements and add-ons from live DB.
- [ ] Define canonical entitlement keys, units and scopes.
- [ ] Implement central entitlement resolution and server-side enforcement.
- [ ] Define downgrade/over-limit behaviour without deleting data.
- [ ] Verify business switcher and billing-account relationships.
- [ ] Design and migrate location architecture.
- [ ] Add audit-event foundation.
- [ ] Add automated RLS/role/entitlement tests.

### Phase B — Complete core business workflows (P1)
- [ ] Returns, refunds and credit notes.
- [ ] Quotations and full invoicing (after checking current documents).
- [ ] Excel/CSV import with preview and validation.
- [ ] Complete exports and backup/recovery workflow.
- [ ] Notification centre and reminders.
- [ ] Stock counts, barcode scanning and replenishment suggestions.
- [ ] Customer/supplier ageing and statements.

### Phase C — Make plan value visible (P1)
- [ ] Dashboard and reports redesigned around Starter/Pro/Business/Enterprise capabilities.
- [ ] Charts with real data and documented formulas.
- [ ] Advanced financial and stock analytics.
- [ ] Multi-location and consolidated reporting.
- [ ] Advanced roles, approvals and audit viewer.
- [ ] Scheduled reports and automation.

### Phase D — Monetization readiness (P0 before paid launch)
- [ ] Approve USD base price points derived from the owner's KES reference prices.
- [ ] Create regional currency price books.
- [ ] Approve tax, invoicing and refund policies.
- [ ] Select payment provider(s) after fee/coverage review.
- [ ] Implement verified webhooks and subscription lifecycle.
- [ ] Implement billing history, receipts and customer self-service.
- [ ] Test upgrades, downgrades, failed renewals, cancellations and refunds.
- [ ] Confirm support and operating costs against plan prices.
- [ ] Launch paid plans only after end-to-end acceptance.

### Phase E — Expansion (P2/Research)
- [ ] M-Pesa/bank integrations and reconciliation.
- [ ] Tax/eTIMS integration research and authorized implementation.
- [ ] Public API and webhooks.
- [ ] Industry-specific workflows.
- [ ] Permission-aware business intelligence assistant.

---

## 12. Release gates and acceptance checklist

A feature is not "done" merely because its page exists. Before release, verify:

- [ ] User can complete the full workflow on desktop and mobile.
- [ ] Loading, empty, success and error states are handled.
- [ ] Validation prevents invalid and duplicate financial/stock operations.
- [ ] Tenant RLS and role permissions are tested with at least two businesses/accounts.
- [ ] Direct RPC/API attempts cannot bypass authorization or plan limits.
- [ ] Money calculations use integer minor units and correct currency.
- [ ] Reports reconcile to underlying transactions.
- [ ] Audit trail exists for sensitive operations.
- [ ] Downgrade preserves existing data and explains restrictions.
- [ ] Accessibility, responsive layout and performance are acceptable.
- [ ] Automated tests and CI pass.
- [ ] Database migration is safe, reviewed and reproducible.
- [ ] Documentation and help content are updated.
- [ ] Production deployment is verified before claiming release.

## 13. Open product decisions

These must be decided before the related implementation is finalized:
1. Do staff-seat limits apply per business or across the whole billing account?
2. Are catalogue limits per business or shared across an organization?
3. Does a location have its own cash/bank accounts, pricing and tax configuration?
4. Which industries should receive the first specialized workflows?
5. Which payment provider(s) will support the initial launch markets?
6. Which currencies will be supported at launch, and which regional price books are required?
7. What is the exact Enterprise fair-use capacity and support commitment?
8. Which data exports/imports belong in Starter vs paid tiers?
9. What are the audit and backup retention periods by plan?
10. Which analytics are genuinely advanced enough to differentiate Pro from Starter?

## 14. Guardrails for future implementation

- Do not alter production plan prices or entitlements based only on this document.
- Do not advertise a capability until its end-to-end implementation is verified.
- Do not add a second billing charge for a capability already included in a plan.
- Do not delete or truncate customer data when a subscription is downgraded.
- Do not weaken tenant isolation for convenience.
- Do not use fabricated/demo numbers in real customer reports.
- Prefer additive, reversible migrations and staged rollouts.
- Update this document when a decision is approved or a feature ships; record status and relevant PR/migration references.

---

**North-star test:** A business that currently relies on spreadsheets should be able to move its records into SKM, run daily operations, understand its financial and stock position, and grow into more advanced controls without needing to rebuild its workflow in another system.


---

## 15. Phase A — verified baseline audit (2026-12-19)

This section records a read-only review of the connected Supabase project and the current `main` branch. It supersedes earlier assumptions where the live schema or application differs. No production schema, plan values, prices or user data were changed during this audit.

### 15.1 Verified platform state

- Supabase project was reachable and reported `ACTIVE_HEALTHY` on PostgreSQL 17.
- The live migration history currently ends with `profile_avatar_storage` (2026-12-15).
- Every inspected public table has RLS enabled.
- The public `business_invitations` table has no direct RLS policies and no `anon`/`authenticated` table privileges. This appears intentional: invitation workflows are exposed through controlled RPC wrappers/private functions. Do not add broad direct table policies simply to remove the linter notice.
- Live plan entitlement enforcement modes currently total: 14 `hard`, 1 `soft`, and 61 `informational`.
- Two active simulated Starter subscriptions and their billing-account/business links were present in the reviewed database snapshot.
- No public table with a name matching locations, audit, or activity was found in the live schema inventory.

### 15.2 Verified application gaps

- `src/App.tsx` loads the earliest-created business and limits the query to one result. There is no business switcher in the current app shell.
- `src/pages/BusinessOnboarding.tsx` calls `create_business` directly. It does not initialize/link the billing account as part of the same client flow.
- `ensure_billing_account` is currently called from Settings and Subscriptions. Its database function backfills owned businesses into the billing account when called.
- The current `create_business` SECURITY DEFINER RPC validates authentication and business input, but does not check the owner's active subscription or enforce `businesses.max` before inserting a new business.
- Business and subscription foundations exist, but the app's one-business loading behaviour means multi-business plan capacity is not yet a complete user-facing capability.
- Location-specific inventory and audit-event foundations are absent from the live public schema inventory.

### 15.3 Security review interpretation

- Supabase Security Advisor reported the two public SECURITY DEFINER RPCs `create_business` and `transfer_business_ownership`. The live definitions use an empty search path and check `auth.uid()`; ownership transfer also verifies the caller is the current owner and the recipient is already a member. Their authenticated execution is deliberate for controlled RPC use, but their privilege boundaries and regression tests remain part of Phase A.
- Supabase Security Advisor reported leaked-password protection disabled. Enablement should be reviewed as an Auth configuration hardening task, with the expected sign-in/password UX considered.
- The RLS-without-policy advisory for `business_invitations` is not, by itself, a reason to add a policy: direct client table access is revoked and the team workflow uses controlled RPCs.
- No public table without RLS was found in the reviewed inventory.

### 15.4 Phase A implementation order

1. **P0 — Business creation and billing-account integrity:** make business creation, billing-account association and the initial Starter subscription coherent; enforce the active plan's business-count entitlement inside the trusted database operation. Ensure concurrent create attempts cannot exceed the limit.
2. **P0 — Business selection:** replace the single earliest-business lookup with an authorized business list and explicit active-business selection. Preserve the current single-business experience and ensure every module receives the selected business ID.
3. **P0 — Central entitlement policy:** define typed keys, units, scope and resolution rules; enforce capacity at trusted mutation boundaries before extending feature gating.
4. **P0 — Role/RLS verification:** test two unrelated users, multiple businesses, each membership role, direct table access and RPC bypass attempts. Keep invitations RPC-only unless the access design changes.
5. **P0 — Audit-event foundation:** design append-only tenant-scoped events and transactional recording for sensitive operations.
6. **P0 — Location architecture:** design business-owned locations, location-scoped stock and transfer invariants before enabling multi-location plan entitlements.
7. **P0 — Auth hardening:** review and enable leaked-password protection, then test signup, sign-in, password change and recovery.
8. Add automated regression coverage and run CI before production rollout.

### 15.5 Decisions inferred from the existing entitlement model

- Staff-seat capacity is currently named `team.seats_per_business`, so its natural scope is per business unless the product owner explicitly changes it.
- Catalogue capacity is named `catalogue.active_items_per_business`, so its natural scope is per business.
- Business count is an organization/billing-account capacity, not a per-business count.
- Location capacity is currently named `locations.per_business`, but must not be enforced as an operational feature until the location model exists.

These are implementation interpretations of the current schema, not a change to production plan values.

### 15.6 Current status

- [x] Read-only repository and roadmap review.
- [x] Read-only live schema, migration and security-advisor review.
- [x] Confirmed the app currently selects only one business.
- [x] Confirmed the business creation RPC does not enforce `businesses.max`.
- [ ] Implement atomic business creation, billing association and plan-cap enforcement.
- [ ] Implement explicit business switching.
- [ ] Implement the central entitlement policy and boundary tests.
- [ ] Implement audit and location foundations.
- [ ] Complete Auth hardening and CI verification.


### 15.7 MA1 — business creation and subscription integrity (implemented 2026-12-19)

**Status: implemented and applied to the connected Supabase production project.**

Migration: `20261219_000001_ma1_business_creation_subscription_integrity.sql`

Changes:
- Business creation now initializes or retrieves the authenticated owner's billing account inside the same transaction.
- A first-time owner receives the simulated Starter subscription and initialization event atomically with the business.
- The new business, owner membership and billing-account association are committed together.
- The current subscription's `businesses.max` entitlement is read from `plan_entitlements`; only a numeric, hard-enforced configured limit is accepted. Missing or custom/unconfigured capacity fails closed.
- Active owned businesses are counted before creation. Archived businesses do not consume the active-business allowance.
- An owner-scoped transaction advisory lock serializes concurrent create attempts, including first-business bootstrap.
- The billing-account helper reconciles links for businesses the authenticated user currently owns, including businesses whose ownership was transferred.
- Past-due or suspended billing accounts are not allowed to create additional businesses.
- Existing plan prices, plan entitlement values, business records and subscription records were not modified.

Verification performed:
- [x] Rollback-only first-business test: business, owner membership, billing account, Starter subscription and billing link all created as one unit.
- [x] Rollback-only Starter capacity test: a second active business is rejected at a limit of one.
- [x] Rollback-only billing-link reconciliation test.
- [x] Applied migration recorded in Supabase migration history as `20261219104245`.
- [x] Post-migration inventory: two active simulated Starter subscriptions remain; zero owned active businesses without billing links; zero billing-link orphans; no temporary test user remains.
- [ ] Verify the real onboarding flow in the deployed application using a fresh test account.
- [ ] Add automated concurrent-request and RPC regression tests to the project test workflow.

**Operational note:** This migration enforces business capacity in the trusted database RPC. The next MA1 follow-up is an end-to-end deployed onboarding test and automated regression coverage; business switching remains a separate next milestone.


### 15.8 MA1 follow-up — ownership transfer capacity (implemented 2026-12-19)

Migration: `20261219_000002_ma1_transfer_business_subscription_integrity.sql`

The ownership-transfer RPC now:
- Locks the current and receiving owners in a deterministic order.
- Initializes or retrieves the receiving owner's billing account and Starter subscription when needed.
- Requires a configured numeric hard business-capacity entitlement.
- Rejects transfers that would put the receiving owner above their active-business limit.
- Moves the business billing-account association to the new owner in the same transaction as the membership and ownership-history changes.
- Keeps the transfer atomic: a capacity or billing error leaves the existing owner and billing link unchanged.

Rollback-only tests passed:
- [x] Reject transfer to a Starter recipient who already owns their one allowed active business.
- [x] Permit transfer when the recipient's temporary test capacity is two.
- [x] Verify the owner membership and billing-account link move together.
- [x] Verify the rejection path leaves the previous owner unchanged.

The follow-up migration was applied to Supabase and recorded in migration history. Post-apply checks confirm both MA1 RPCs are updated, the two existing active simulated Starter subscriptions remain unchanged, and no active owned business is missing a billing-account link.

Updated remaining MA1 work:
- [ ] Verify real onboarding and ownership-transfer flows in the deployed application using a safe test account.
- [ ] Add automated concurrent-request and RPC regression tests to the project test workflow.

### 15.9 MA2 — location and per-location inventory database foundation (implemented 2026-12-20)

**Status: migration applied to the connected Supabase production project. Database foundation is in place; the location-management and inventory UI integration remains pending.**

Migration: `20261220_000001_ma2_location_inventory_foundation.sql`

Changes:
- Added `business_locations` with business-scoped identity, unique names/codes, active state, and one default location per business.
- Backfilled one `Main location` default for every existing business; new business creation automatically receives the same default location in the business-creation transaction.
- Added `create_business_location`, a SECURITY DEFINER RPC that checks role, active subscription, and the current plan's numeric hard `locations.per_business` entitlement under a business-scoped transaction lock.
- Added `location_inventory_stock` and `location_inventory_movements` as the per-location inventory ledger.
- Seeded current stock balances and historical movement records into each business's default location.
- Added a controlled stock-transfer RPC with paired transfer-out/transfer-in ledger records, quantity validation, stable per-item transaction locking, and no-negative-stock enforcement.
- Added location attribution to sales and purchase receipts. Existing records were assigned to their business's default location; new records are assigned and validated by database triggers.
- Added synchronization triggers so the existing business-wide inventory workflows remain visible in the default location ledger during the frontend transition. Transfers affecting the default location are mirrored back to the legacy inventory table.
- Added member-only read RLS policies and revoked direct client writes to location and inventory-ledger tables; mutations are routed through trusted database functions.
- No plan prices, plan entitlement values, or subscription records were changed.

Post-apply verification:
- [x] Migration recorded in Supabase migration history.
- [x] All 3 existing businesses have exactly one active default location.
- [x] All 3 existing businesses were backfilled; no business is missing a default location.
- [x] Existing stock balances match their default-location ledger balances.
- [x] Existing inventory movement history was backfilled with no missing mirror rows.
- [x] Existing sales and purchase receipts all have a valid location attribution.
- [ ] Add and test the location management UI.
- [ ] Switch inventory screens and sales/purchase receiving workflows to select and operate on locations.
- [ ] Run authenticated end-to-end tests for location capacity and inter-location transfers on a multi-location test business.
- [ ] Add location-filtered and consolidated reporting.

**Compatibility note:** Until the frontend is switched to location-aware reads and writes, the original inventory screens continue to use the legacy business-wide tables. Those writes are mirrored to the default location. The new transfer RPC operates on the location ledger and keeps the default-location legacy balance synchronized. Non-default location operations will be exposed through the location-aware frontend in the next delivery step.


### 15.10 MA3 — location-aware operations and frontend integration (implemented on develop; production rollout pending)

**Status: implemented, preview accepted by the project owner, merged to `main`, and production deployment READY on 2026-12-21.**

Database migrations:
- `20261220_000002_ma3_location_aware_operations.sql`
- `20261220_000003_ma3_location_rpc_hardening.sql`
- `20261220_000004_ma3_preserve_staff_sale_completion.sql`
- `20261220_000005_ma3_receipt_location_ledger_link.sql`
- `20261220_000006_ma3_location_management.sql`
- `20261220_000007_ma3_location_query_indexes.sql`
- `20261220_000008_ma3_private_location_rpcs.sql`
- `20261220_000009_ma3_location_reactivation_capacity.sql`

Database changes:
- Added a location-aware inventory movement RPC for opening stock, receipts, issues and adjustments, with per-location balance locks, average-cost handling and append-only movements.
- Replaced sale completion's stock deduction path: completed sales now validate and deduct stock from the sale's recorded location, append a location movement and retain the legacy default-location balance mirror.
- Added a controlled draft-sale location assignment RPC. The frontend assigns new and edited drafts to the active location before completion.
- Added location-aware purchase-order receiving. A receipt now increases stock at its selected location and records the location on the receipt.
- Added `purchase_receipt_items.location_inventory_movement_id` while preserving the nullable legacy movement reference. This avoids falsely linking a non-default-location receipt to a business-wide legacy movement row.
- Added location-specific reorder levels and secure location update/deactivation/reactivation operations. The default location cannot be deactivated; a location with non-zero stock or draft sales cannot be deactivated; reactivation re-checks the plan's hard location capacity.
- Kept the public location mutation APIs as invoker wrappers over private SECURITY DEFINER functions with explicit authenticated grants and authorization checks.
- Added indexes for location-scoped sales, receipts, transfer history and movement relationships.
- Existing plan prices, plan limits and subscription records were not changed.

Frontend changes committed to `develop`:
- Added a shared active-location context with per-user/per-business persistence and a visible location selector.
- Added location creation, editing, safe deactivation and reactivation UI with plan-capacity display.
- Inventory now reads balances and movement history from the selected location and writes movements/reorder levels through location-aware RPCs.
- Sales drafts are assigned to the active location; sales lists and printed receipts show the location. Sale completion is location-aware in the database.
- Purchase receiving uses the active location; purchase-order history shows the locations where receipts were recorded.
- Added a stock-transfer screen with source/destination selection, product/quantity validation, transfer history and paired ledger records.
- Reports now support both selected-location and all-locations views for sales and stock valuation. Purchase orders and operating expenses remain business-wide and are labelled as such.

Rollback-only database verification:
- [x] Create and assign a sale draft to a temporary non-default location, complete it, and verify the location balance is deducted by the sale quantity.
- [x] Verify sale completion appends an `issued` location movement.
- [x] Seed stock at a temporary source location, transfer to a second location, and verify source/destination balances and exactly two linked transfer movements.
- [x] Create, submit, approve and receive a temporary purchase order into a non-default location; verify receipt location, location stock, and movement linkage.
- [x] All temporary records were rolled back; no test locations, orders, receipts, sales or stock movements were retained.
- [x] Security Advisor no longer flags the new location creation, transfer or sale-location update APIs as public SECURITY DEFINER functions.
- [x] The remaining RLS-without-policy finding is the existing RPC-only `business_invitations` design; no broad table policy was added.
- [x] Vercel preview build passed on commit `a4cc81d08d4139797c85b742f327e3dda77c86f0` (`sena-krest-maven-git-develop-meridian-e81c.vercel.app`).
- [ ] Inspect the deployed UI and complete authenticated manual testing.
- [ ] Manually test location creation on a plan with capacity for multiple locations, stock adjustment, transfers, sale completion and purchase receiving.
- [ ] Verify default-location legacy stock mirror against real authenticated workflows.
- [ ] Add automated browser and database regression tests for multi-location operations.
- [ ] Review the remaining pre-existing Auth leaked-password protection advisory and older SECURITY DEFINER RPC advisories.
- [ ] Promote the tested `develop` branch to production only after preview acceptance.

**Important compatibility note:** The legacy inventory tables remain synchronized with the default location for existing workflows. The location-aware sales and purchase-receiving paths now operate against the location ledger. Production application code has not been promoted from `develop`; the connected database migrations are already applied, so the frontend preview and manual verification are required before production promotion.


### 15.11 MA4 — location-specific product and service catalogues (implemented on develop; preview verification pending)

**Status: implemented, preview accepted by the project owner, merged to `main`, and production deployment READY on 2026-12-21.**

Migrations:
- `20261220_000010_ma4_location_catalogues.sql`
- `20261220_000011_ma4_location_catalogue_purchase_receiving.sql` (migration history entry name; replaces the location-aware receiving RPC)
- `20261220_000012_ma4_location_catalogue_category_sync.sql` (migration history entry name; synchronizes category membership when an item is registered at a location)

Changes:
- Added location membership tables for catalogue products/services and categories.
- Existing catalogue entries were backfilled into each business's default location; no existing catalogue, sales, purchase or inventory records were deleted or rewritten.
- Products & Services now loads only the entries assigned to the active location. New products/services and categories are assigned to the active location.
- Sales, purchase planning, purchase-order product selection and Inventory now read the active location's catalogue.
- Stock transfers automatically register the transferred product in the destination location catalogue while preserving the existing source-stock validation and paired movement ledger.
- Purchase receiving automatically registers received products in the receiving location catalogue.
- Category membership is synchronized automatically when a product is registered at a location.
- Existing business-scoped catalogue item identities and historical foreign keys are preserved. The same transferred product retains its catalogue identity across locations; separately created products can exist only at the locations where they are registered.

Verification:
- [x] Applied location catalogue schema and RLS migration.
- [x] Backfilled existing products/services and categories to default locations.
- [x] Applied transfer RPC update with destination catalogue registration.
- [x] Applied purchase receiving update with receiving-location catalogue registration.
- [x] Applied category membership synchronization trigger.
- [ ] Verify preview build and authenticated UI location switching.
- [ ] Test creating different products/services/categories in two locations.
- [ ] Test a transfer to a destination where the product was not previously registered, then confirm it appears there with the transferred stock.
- [ ] Test purchase receiving into a location that does not yet list the product.
- [ ] Verify sales and purchase product selectors show only the active location catalogue.
- [ ] Promote to production only after preview acceptance.

- `20261220_000013_ma4_backfill_existing_location_catalogues.sql` backfills products already present in non-default location stock/movement history so existing branches do not lose catalogue visibility.
- [x] Rollback-only transfer test: a product absent from the destination catalogue was registered there by the transfer RPC and its destination stock balance increased; the transaction was rolled back, leaving live data unchanged.
- [x] Existing test-business stock and movement records are now represented in their respective location catalogues.
- [ ] Vercel preview build remains unverified: the last preview build exposed a TypeScript insert-result typing issue, which was corrected afterward; Vercel's deployment API then returned its free daily deployment limit (retry after 24 hours). No production deployment was made.


### 15.12 MA3/MA4 production acceptance — 2026-12-21

- [x] Project owner confirmed the corrected preview functionality was tested and accepted.
- [x] MA3/MA4 merged through PR #2 into `main` (merge commit `f2208e2ddaa881a0bcab419d00ba74b2a7330d10`).
- [x] Vercel production deployment reached `READY`; production aliases include `https://sena-krest-maven.vercel.app`.
- [x] The `develop` branch was recreated from the accepted production baseline for MA5.

### 15.13 MA5 — audit and activity history (in progress on develop)

**Delivery approach:** one cohesive MA5 implementation and one preview acceptance cycle, rather than separate feature releases. Keep all MA5 work on `develop`; do not merge to `main` until the complete preview is accepted.

**Database implementation applied to the connected Supabase project:**
- Added `public.business_activity_logs`, a business-scoped audit history with actor, role, action, entity, location snapshot, changed fields, before/after JSON, request ID and timestamp.
- Added database capture triggers to 28 operational tables spanning business/location/team changes, catalogue, inventory and stock movements, purchasing and receiving, sales and payments, expenses, cash transactions, supplier invoices and stock transfers.
- Audit writes occur in the same database transaction as the underlying operation. Failed or rolled-back operations therefore do not leave false activity records.
- Captured snapshots redact invitation token hashes and credential-like fields.
- Added indexes for business/time, entity history and location/time.
- Enabled RLS and granted authenticated users read-only access. The row policy limits access to owner, admin, manager and accountant roles for that business.
- Added append-only protection: application roles cannot insert, update or delete audit records; an internal trigger rejects changes/deletions. Actor IDs and location labels are retained as historical snapshots rather than mutable foreign-key references.
- Added regression checks in `supabase/tests/ma5_activity_history.sql`.

**Frontend implementation committed to `develop`:**
- Added the Activity history workspace and navigation entry.
- Added newest-first activity timeline, action and record-type filters, date range, text search, expandable before/after snapshots, refresh, pagination and CSV export.
- Access is restricted in the UI to owner, admin, manager and accountant roles; database RLS remains the enforcement boundary.

**Verification completed so far:**
- [x] Applied MA5 database migrations to the connected Supabase project.
- [x] Confirmed 28 operational audit triggers are installed.
- [x] Rollback-only UPDATE test captured actor, role and changed field correctly.
- [x] Rollback-only INSERT and DELETE tests captured both actions correctly.
- [x] Verified an authorized owner can read their business audit history under RLS.
- [x] Verified append-only protection and direct-write restrictions using database regression checks.
- [x] Confirmed the MA5 security checks introduced no new Supabase security-advisor findings; existing Auth leaked-password protection and two earlier public SECURITY DEFINER warnings remain.
- [ ] Complete the MA5 Vercel preview build and inspect build logs.
- [ ] Test the Activity history UI with an authorized role and a restricted staff role.
- [ ] Verify representative sales, stock, transfer, purchase, payment, expense and team changes appear with the expected actor and location.
- [ ] Complete owner acceptance of the whole MA5 preview before opening/merging the production PR.

**Current MA5 release gate:** database foundation and core frontend are committed; the complete preview build and authenticated UI verification remain before MA5 can be considered complete.
