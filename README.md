# MERIDIAN — Business Management Platform

A mobile-first, installable web application foundation for a multi-business platform. The first complete workflow will target independent retail businesses; the architecture is designed to support other business types later.

## Current status

This is **Stage 0: GitHub-ready frontend foundation**. It includes:
- React + TypeScript + Vite
- Tailwind CSS v4 setup
- Responsive dashboard shell and navigation
- Installable PWA configuration
- Supabase client setup via environment variables
- Initial business and product domain types
- Placeholder routes for Inventory, Sales, Expenses, Reports and Settings

The dashboard currently displays illustrative zero-state values only. No sales, inventory, authentication, payment processing, or cloud persistence is implemented yet.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- Git

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

The app runs locally at the URL Vite prints (usually `http://localhost:5173`). It can run in preview mode without Supabase credentials.

## Production build

```bash
npm run typecheck
npm run build
npm run preview
```

## GitHub setup

Create an empty GitHub repository, then from this folder run:

```bash
git init
git add .
git commit -m "chore: create MERIDIAN app foundation"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git
git push -u origin main
```

Replace the remote URL with your repository URL. Do not commit `.env.local` or secrets.

## Supabase setup (later stage)

1. Create a Supabase project.
2. Copy the project URL and public anon/publishable key into `.env.local`.
3. Never put a Supabase service-role key in browser code or GitHub.
4. Apply database migrations only after reviewing them and enabling row-level security.

## Architecture principles

- **Multi-tenant:** every business-owned record carries a `business_id`.
- **Isolation:** Supabase Row Level Security (RLS) must enforce access based on authenticated membership. UI filtering is never a security boundary.
- **Money:** store amounts as integer minor units (for example cents) with an explicit currency code. Avoid floating-point arithmetic for financial calculations.
- **Time:** store timestamps in UTC; use each business's IANA timezone for display and business-day reporting.
- **Business configuration:** currency, country, timezone and business type belong to the business profile, not global constants.
- **Auditability:** sales and stock movements should be recorded as transactions; do not silently overwrite historical sales to correct inventory.
- **Offline support:** add a deliberate local queue and conflict strategy before enabling offline sales. PWA installation alone does not make data entry safely offline.

## Planned data model

- `profiles` — user identity/profile metadata
- `businesses` — business profile, country, currency, timezone, type
- `business_members` — user-to-business membership and role
- `products` — business-specific product catalogue
- `stock_movements` — auditable stock changes
- `sales` and `sale_items` — sales and line items
- `expenses` — business expenses
- `customers` — customer records
- `customer_ledger_entries` — credit/debt movements
- `subscriptions` — plan and billing state

## Development sequence

1. Foundation (this release)
2. Authentication and business onboarding
3. Business profile and workspace switching
4. Retail inventory CRUD
5. Sales flow and stock movement ledger
6. Expenses and profit calculations
7. Reports and customer credit ledger
8. Billing, payment integrations and additional business templates

## Important

MERIDIAN is a working project name, not a confirmed trademark or available domain. Verify name, domain and company registration availability before public launch.

## Subscription foundation — Stage 2.14

SKM stores plan capabilities as database entitlements rather than scattering plan checks throughout the interface.

### Plan baseline

| Entitlement | Starter | Pro | Business | Enterprise |
| --- | ---: | ---: | ---: | --- |
| Businesses | 1 | 1 | 3 | Custom |
| Staff seats per business | 1 | 5 | 20 | Custom |
| Locations per business | 1 | 1 | 5 | Custom |
| Monthly transactions per business | 100 (soft) | Unlimited | Unlimited | Custom |
| Active catalogue items per business | 100 | 2,000 | 10,000 | Custom |
| Customers per business | 100 | Unlimited | Unlimited | Custom |
| Suppliers per business | 20 | Unlimited | Unlimited | Custom |

### Add-ons

- Extra staff seats — Pro and above
- Additional locations — Business and above
- Advanced analytics — Pro and above; included with Business and Enterprise
- Automation expansion — Pro and above
- Integration pack — Business and above
- Additional storage — available from Starter
- Premium support — Pro and above; included with Business, with Enterprise support configured separately

Plan changes and add-ons are recorded as approval requests. Requests do not change entitlements until approved. Downgrades must preserve existing records; excess usage is handled through restricted/read-only access rather than deleting data.

### Billing status

This stage uses simulated subscriptions only. Plan pricing, billing intervals, grace-period rules, payment provider selection and real payment collection remain deferred. No card details are stored or collected by this foundation.
