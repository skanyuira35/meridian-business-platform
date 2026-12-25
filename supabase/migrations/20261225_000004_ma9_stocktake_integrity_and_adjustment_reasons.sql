-- MA9: enforce one open stocktake per location and require adjustment reasons.
create unique index if not exists location_stocktakes_one_draft_per_location
on public.location_stocktakes(business_id, location_id)
where status = 'draft';

create or replace function private.require_inventory_adjustment_note()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  if new.movement_type in ('adjustment_in', 'adjustment_out')
     and nullif(pg_catalog.btrim(new.notes), '') is null then
    raise exception 'A reason is required for every inventory adjustment.';
  end if;
  return new;
end;
$fn$;

drop trigger if exists require_inventory_adjustment_note
on public.location_inventory_movements;

create trigger require_inventory_adjustment_note
before insert on public.location_inventory_movements
for each row execute function private.require_inventory_adjustment_note();
