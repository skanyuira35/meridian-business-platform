create index if not exists business_locations_created_by_idx
  on public.business_locations(created_by);
create index if not exists location_inventory_stock_business_catalog_idx
  on public.location_inventory_stock(business_id,catalog_item_id);
create index if not exists location_inventory_stock_created_by_idx
  on public.location_inventory_stock(created_by);
create index if not exists location_inventory_movements_created_by_idx
  on public.location_inventory_movements(created_by);
create index if not exists purchase_receipt_items_business_catalog_idx
  on public.purchase_receipt_items(business_id,catalog_item_id);
create index if not exists purchase_receipt_items_business_order_idx
  on public.purchase_receipt_items(business_id,purchase_order_id);
create index if not exists purchase_receipt_items_business_order_item_idx
  on public.purchase_receipt_items(business_id,purchase_order_item_id);
create index if not exists purchase_receipts_business_location_idx
  on public.purchase_receipts(business_id,location_id);
create index if not exists sales_business_location_idx
  on public.sales(business_id,location_id);
create index if not exists stock_transfer_items_business_catalog_idx
  on public.stock_transfer_items(business_id,catalog_item_id);
create index if not exists stock_transfer_items_source_movement_idx
  on public.stock_transfer_items(source_movement_id);
create index if not exists stock_transfer_items_destination_movement_idx
  on public.stock_transfer_items(destination_movement_id);
create index if not exists stock_transfer_items_business_transfer_idx
  on public.stock_transfer_items(business_id,transfer_id);
create index if not exists stock_transfer_items_transfer_idx
  on public.stock_transfer_items(transfer_id);
create index if not exists stock_transfers_business_source_location_idx
  on public.stock_transfers(business_id,source_location_id);
create index if not exists stock_transfers_business_destination_location_idx
  on public.stock_transfers(business_id,destination_location_id);
create index if not exists stock_transfers_transferred_by_idx
  on public.stock_transfers(transferred_by);
