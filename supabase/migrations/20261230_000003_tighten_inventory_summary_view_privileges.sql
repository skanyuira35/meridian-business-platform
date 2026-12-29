-- Keep the new read model strictly read-only for API users.
revoke all on table public.business_inventory_summary from anon, public, authenticated;
grant select on table public.business_inventory_summary to authenticated;

-- Remove maintenance privilege inherited by API roles on protected business tables.
revoke maintain on table public.business_expenses from anon, authenticated;
revoke maintain on table public.business_locations from anon, authenticated;
revoke maintain on table public.location_inventory_movements from anon, authenticated;
revoke maintain on table public.location_inventory_stock from anon, authenticated;
revoke maintain on table public.stock_transfer_items from anon, authenticated;
revoke maintain on table public.stock_transfers from anon, authenticated;
