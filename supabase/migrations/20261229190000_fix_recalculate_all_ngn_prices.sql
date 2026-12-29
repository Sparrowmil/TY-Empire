-- Fix recalculate_all_ngn_prices join: product_variants primary key is id, not variant_id.
-- Append-only correction to 20261229170000_ty_empire_1688_import_system.sql.

BEGIN;

CREATE OR REPLACE FUNCTION public.recalculate_all_ngn_prices()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_settings public.pricing_settings;
  v_count integer := 0;
BEGIN
  IF COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION 'Admin role is required to recalculate NGN prices';
  END IF;

  SELECT * INTO v_settings FROM public.pricing_settings WHERE id = 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pricing settings have not been configured';
  END IF;
  IF v_settings.fx_rate_cny_to_ngn <= 0 THEN
    RAISE EXCEPTION 'CNY to NGN exchange rate must be positive';
  END IF;
  IF v_settings.default_margin_multiplier <= 0 THEN
    RAISE EXCEPTION 'Profit margin multiplier must be positive';
  END IF;

  UPDATE public.product_variants AS pv
  SET unit_price_kobo = round(
    public.calculate_ngn_price(
      m.cost_cny,
      m.domestic_cny,
      coalesce(pv.weight_grams, 0)::numeric / 1000,
      v_settings.fx_rate_cny_to_ngn,
      v_settings.freight_per_kg_ngn,
      v_settings.default_margin_multiplier
    ) * 100
  )::bigint
  FROM public.sourcing_1688_map AS m
  WHERE m.variant_id = pv.id
    AND EXISTS (
      SELECT 1 FROM public.products AS p
      WHERE p.id = pv.product_id AND p.status = 'active'
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_all_ngn_prices() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalculate_all_ngn_prices() TO authenticated, service_role;

COMMIT;
