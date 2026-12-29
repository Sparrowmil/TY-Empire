-- The Supabase public schema grants EXECUTE on new functions to anon and
-- authenticated by default. Earlier REVOKE ... FROM PUBLIC statements do not
-- remove those explicit grants, so privileged SECURITY DEFINER RPCs must also
-- be revoked from both client roles.

BEGIN;

REVOKE ALL ON FUNCTION public.reserve_inventory_item(uuid, integer, text, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_inventory_item(uuid, integer, text, uuid, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.release_expired_reservations()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_reservations()
  TO service_role;

REVOKE ALL ON FUNCTION public.record_verified_payment(text, text, bigint, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_payment(text, text, bigint, text, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.apply_inventory_movement()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_inventory_movement()
  TO service_role;

REVOKE ALL ON FUNCTION public.create_inventory_for_variant()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_inventory_for_variant()
  TO service_role;

REVOKE ALL ON FUNCTION public.accept_quotation_atomic(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_quotation_atomic(uuid)
  TO authenticated, service_role;

COMMIT;
