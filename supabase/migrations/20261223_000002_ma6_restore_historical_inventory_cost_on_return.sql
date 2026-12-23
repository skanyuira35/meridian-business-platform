-- MA6: restore stock at the historical average cost captured by the original sale issue.
do $ma6_cost$
declare
 v_definition text;
 v_old text := $old$
   after_qty:=st.quantity_on_hand+q;
   update public.location_inventory_stock set quantity_on_hand=after_qty,updated_at=now() where business_id=p_business_id and location_id=s.location_id and catalog_item_id=it.catalog_item_id;
   insert into public.location_inventory_movements(business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,unit_cost_minor,notes,created_by)
   values(p_business_id,s.location_id,it.catalog_item_id,'received',q,st.quantity_on_hand,after_qty,st.average_unit_cost_minor,'Customer return '||rno||' — restocked',u);
$old$;
 v_new text := $new$
   after_qty:=st.quantity_on_hand+q;
   select m.unit_cost_minor into v_unit_cost
   from public.location_inventory_movements m
   where m.business_id=p_business_id and m.location_id=s.location_id
     and m.catalog_item_id=it.catalog_item_id and m.movement_type='issued'
     and m.notes='Sale '||s.sale_number||' completed.'
   order by m.created_at asc limit 1;
   v_unit_cost:=coalesce(v_unit_cost,st.average_unit_cost_minor);
   if v_unit_cost is null then v_new_average:=st.average_unit_cost_minor;
   elsif st.quantity_on_hand=0 or st.average_unit_cost_minor is null then v_new_average:=v_unit_cost;
   else v_new_average:=round(((st.quantity_on_hand*st.average_unit_cost_minor)+(q*v_unit_cost))/after_qty,4); end if;
   update public.location_inventory_stock set quantity_on_hand=after_qty,average_unit_cost_minor=v_new_average,updated_at=now()
   where business_id=p_business_id and location_id=s.location_id and catalog_item_id=it.catalog_item_id;
   insert into public.location_inventory_movements(business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,unit_cost_minor,notes,created_by)
   values(p_business_id,s.location_id,it.catalog_item_id,'received',q,st.quantity_on_hand,after_qty,v_unit_cost,'Customer return '||rno||' — restocked',u);
$new$;
begin
 select pg_get_functiondef('private.process_sale_return(uuid,uuid,jsonb,text,uuid,text,text,text)'::regprocedure) into v_definition;
 v_definition:=replace(v_definition,'after_qty numeric(20,4); uid uuid;','after_qty numeric(20,4); uid uuid; v_unit_cost numeric(20,4); v_new_average numeric(20,4);');
 if position(v_old in v_definition)=0 then
  if position('v_unit_cost numeric(20,4)' in v_definition)>0 then return; end if;
  raise exception 'Expected MA6 stock restock block was not found.';
 end if;
 v_definition:=replace(v_definition,v_old,v_new);
 execute v_definition;
end
$ma6_cost$;