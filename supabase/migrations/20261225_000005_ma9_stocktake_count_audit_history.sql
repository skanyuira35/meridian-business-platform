-- MA9: retain an append-only audit record for every physical count entry or revision.
drop trigger if exists ma5_audit_location_stocktake_items
on public.location_stocktake_items;

create trigger ma5_audit_location_stocktake_items
after insert or update or delete on public.location_stocktake_items
for each row execute function private.capture_business_activity();
