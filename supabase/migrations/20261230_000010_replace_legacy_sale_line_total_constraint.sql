alter table public.sale_items
  drop constraint if exists sale_items_total_calculation_check;

notify pgrst,'reload schema';
