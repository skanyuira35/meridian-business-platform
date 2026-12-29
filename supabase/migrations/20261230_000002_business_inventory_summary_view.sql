-- Business-wide inventory read model.
-- One row per product, aggregating the canonical location-level balances.
create or replace view public.business_inventory_summary
with (security_invoker = true)
as
select
  s.business_id,
  s.catalog_item_id,
  sum(s.quantity_on_hand)::numeric(20,4) as quantity_on_hand
from public.location_inventory_stock s
group by s.business_id, s.catalog_item_id;

comment on view public.business_inventory_summary is
  'Read-only business-wide inventory projection aggregated from canonical location_inventory_stock balances. RLS is evaluated as the querying user.';

revoke all on table public.business_inventory_summary from anon, public;
grant select on table public.business_inventory_summary to authenticated;
