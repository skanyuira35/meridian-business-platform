
-- Allow authenticated users to execute internal purchase helpers through
-- the SECURITY INVOKER public RPC wrappers.
-- The private schema remains outside the exposed Data API schemas.
-- Each SECURITY DEFINER helper performs its own auth and role validation.

grant execute on function private.save_purchase_plan(
  uuid, text, date, text, text, jsonb, uuid
) to authenticated;

grant execute on function private.set_purchase_plan_status(
  uuid, uuid, text
) to authenticated;

grant execute on function private.save_purchase_order(
  uuid, uuid, text, date, date, bigint, text, jsonb, uuid, uuid
) to authenticated;

grant execute on function private.set_purchase_order_status(
  uuid, uuid, text
) to authenticated;

grant execute on function private.receive_purchase_order(
  uuid, uuid, text, text, jsonb
) to authenticated;
