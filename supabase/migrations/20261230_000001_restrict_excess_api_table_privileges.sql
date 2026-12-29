-- Remove non-operational table privileges from API roles.
-- RLS does not apply to TRUNCATE, so these grants must not be exposed.
revoke all on table public.business_expenses from anon;
revoke truncate, trigger, references on table public.business_expenses from authenticated;
revoke all on table public.business_locations from anon;
revoke truncate, trigger, references on table public.business_locations from authenticated;
revoke all on table public.location_inventory_movements from anon;
revoke truncate, trigger, references on table public.location_inventory_movements from authenticated;
revoke all on table public.location_inventory_stock from anon;
revoke truncate, trigger, references on table public.location_inventory_stock from authenticated;
revoke all on table public.stock_transfer_items from anon;
revoke truncate, trigger, references on table public.stock_transfer_items from authenticated;
revoke all on table public.stock_transfers from anon;
revoke truncate, trigger, references on table public.stock_transfers from authenticated;
