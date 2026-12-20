-- Backfill location catalogue membership from all existing location stock and movement records.
-- This preserves products already stocked or moved before MA4 was introduced.
insert into public.location_catalog_items(business_id,location_id,catalog_item_id,created_by)
select distinct s.business_id,s.location_id,s.catalog_item_id,s.created_by
from public.location_inventory_stock s
on conflict do nothing;

insert into public.location_catalog_items(business_id,location_id,catalog_item_id,created_by)
select distinct m.business_id,m.location_id,m.catalog_item_id,m.created_by
from public.location_inventory_movements m
on conflict do nothing;
