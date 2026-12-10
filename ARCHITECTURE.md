# MERIDIAN Technical Architecture

## Product shape

One application with a shared platform core and business-type-specific workflows. Retail is the first supported workflow. Other business types should be introduced as configuration/templates and additional modules, not by duplicating the whole application.

## High-level components

```text
Browser / Installed PWA
        |
        v
React + TypeScript UI
        |
        v
Domain services (validation, calculations, workflows)
        |
        v
Supabase client (public anon key only)
        |
        v
Postgres + Auth + Row Level Security
```

## Tenant and authorization model

A user can belong to one or more businesses. `business_members` is the source of membership and role. All tenant-owned tables include `business_id`. RLS policies must verify that `auth.uid()` is an active member of the relevant business. Roles should be checked in database policies or trusted server-side functions for sensitive operations.

Suggested roles: `owner`, `manager`, `staff`, `viewer`.

## Financial data rules

- Store currency code per business using ISO 4217 (e.g. KES, USD, GBP).
- Store money in integer minor units; never use JavaScript floating-point values as the source of truth for balances.
- Record the unit cost used at the time of sale on each sale item so historical profit does not change when a product's purchase price is edited later.
- Distinguish gross profit from net profit. Net profit requires expense treatment and potentially taxes, fees and other adjustments.
- Use database transactions/RPC for a sale that creates sale rows and stock movements atomically.

## Offline strategy (future)

PWA installation and service-worker caching do not automatically make business operations safely offline. Before offline sales are enabled, implement a durable local outbox, unique operation IDs, idempotent sync, conflict handling, and clear pending/synced/error states. Never claim a sale is synced until the server confirms it.

## Security baseline

- RLS enabled on every tenant-owned table.
- No service-role secrets in client environment variables.
- Validate all inputs server-side/database-side, not only in React.
- Use least-privilege roles and audit sensitive changes.
- Avoid storing payment card details; use a compliant payment provider.
- Backups, retention and account deletion policies must be designed before production.
