-- 1688 curated import-on-demand workflow, local-only implementation.
-- Additive to the existing multi-market/kobo commerce schema.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Pricing configuration singleton
-- ----------------------------------------------------------------------------

CREATE TABLE public.pricing_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  fx_rate_cny_to_ngn numeric(10,2) NOT NULL DEFAULT 0 CHECK (fx_rate_cny_to_ngn >= 0),
  freight_per_kg_ngn numeric(10,2) NOT NULL DEFAULT 0 CHECK (freight_per_kg_ngn >= 0),
  default_margin_multiplier numeric(5,2) NOT NULL DEFAULT 1 CHECK (default_margin_multiplier >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.pricing_settings ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER pricing_settings_updated_at
BEFORE UPDATE ON public.pricing_settings
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.pricing_settings (id, fx_rate_cny_to_ngn, freight_per_kg_ngn, default_margin_multiplier)
VALUES (1, 0, 0, 1.00)
ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON TABLE public.pricing_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pricing_settings TO authenticated, service_role;

CREATE POLICY "pricing_settings_admin_all"
ON public.pricing_settings
FOR ALL
TO authenticated
USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- ----------------------------------------------------------------------------
-- 2. Private supplier mapping for 1688 variants
-- ----------------------------------------------------------------------------

CREATE TABLE public.sourcing_1688_map (
  variant_id uuid PRIMARY KEY REFERENCES public.product_variants(id) ON DELETE CASCADE,
  offer_id text NOT NULL CHECK (btrim(offer_id) <> ''),
  source_url text NOT NULL CHECK (btrim(source_url) <> ''),
  store_name text,
  sku_id_1688 text,
  sku_chinese_label text NOT NULL CHECK (btrim(sku_chinese_label) <> ''),
  cost_cny numeric(10,2) NOT NULL CHECK (cost_cny >= 0),
  domestic_cny numeric(10,2) NOT NULL DEFAULT 0 CHECK (domestic_cny >= 0),
  moq integer NOT NULL DEFAULT 1 CHECK (moq > 0),
  last_synced_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.sourcing_1688_map ENABLE ROW LEVEL SECURITY;

CREATE INDEX sourcing_1688_map_offer_id_idx ON public.sourcing_1688_map(offer_id);

REVOKE ALL ON TABLE public.sourcing_1688_map FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sourcing_1688_map TO authenticated, service_role;

CREATE POLICY "sourcing_1688_map_admin_all"
ON public.sourcing_1688_map
FOR ALL
TO authenticated
USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- ----------------------------------------------------------------------------
-- 3. Additive compatibility columns on existing commerce tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.products
  ADD COLUMN image_paths text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.orders
  ADD COLUMN fulfillment_status text NOT NULL DEFAULT 'awaiting_payment';

CREATE INDEX orders_fulfillment_status_idx ON public.orders(fulfillment_status);

-- ----------------------------------------------------------------------------
-- 4. Landed-cost NGN price calculation
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.calculate_ngn_price(
  p_cost_cny numeric,
  p_domestic_cny numeric,
  p_weight_kg numeric,
  p_fx_rate numeric,
  p_freight_per_kg_ngn numeric,
  p_margin_multiplier numeric
)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_raw numeric;
BEGIN
  IF p_cost_cny IS NULL OR p_cost_cny < 0
    OR p_domestic_cny IS NULL OR p_domestic_cny < 0
    OR p_weight_kg IS NULL OR p_weight_kg < 0
    OR p_freight_per_kg_ngn IS NULL OR p_freight_per_kg_ngn < 0
  THEN
    RAISE EXCEPTION 'Costs, weight and freight values must be non-negative';
  END IF;

  IF p_fx_rate IS NULL OR p_fx_rate <= 0 THEN
    RAISE EXCEPTION 'CNY to NGN exchange rate must be positive';
  END IF;

  IF p_margin_multiplier IS NULL OR p_margin_multiplier <= 0 THEN
    RAISE EXCEPTION 'Profit margin multiplier must be positive';
  END IF;

  v_raw := ((p_cost_cny + p_domestic_cny) * p_fx_rate + (p_weight_kg * p_freight_per_kg_ngn))
    * p_margin_multiplier;

  -- Round to the nearest 100 NGN for customer-facing pricing.
  RETURN round(v_raw, -2);
END;
$$;

REVOKE ALL ON FUNCTION public.calculate_ngn_price(numeric, numeric, numeric, numeric, numeric, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_ngn_price(numeric, numeric, numeric, numeric, numeric, numeric) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Atomic admin-only 1688 product import
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.import_1688_product(
  p_product_id uuid,
  p_slug text,
  p_title text,
  p_description text,
  p_category_id uuid,
  p_image_paths text[],
  p_is_published boolean,
  p_offer_id text,
  p_source_url text,
  p_store_name text,
  p_fx_rate numeric,
  p_freight_per_kg_ngn numeric,
  p_margin_multiplier numeric,
  p_variants jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item jsonb;
  v_ord integer := 0;
  v_variant_id uuid;
  v_label text;
  v_sku text;
  v_chinese_label text;
  v_sku_id text;
  v_cost numeric;
  v_domestic numeric;
  v_weight numeric;
  v_moq integer;
  v_in_stock boolean;
  v_ngn numeric;
  v_price_kobo bigint;
  v_weight_grams integer;
  v_path text;
  v_image_index integer := 0;
BEGIN
  IF COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION 'Admin role is required to import 1688 products';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'Product id is required';
  END IF;
  IF p_slug IS NULL OR btrim(p_slug) = '' THEN
    RAISE EXCEPTION 'Product slug is required';
  END IF;
  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION 'Product title is required';
  END IF;
  IF p_category_id IS NULL THEN
    RAISE EXCEPTION 'Category is required';
  END IF;
  IF p_offer_id IS NULL OR btrim(p_offer_id) = '' THEN
    RAISE EXCEPTION '1688 offer id is required';
  END IF;
  IF p_source_url IS NULL OR btrim(p_source_url) = '' THEN
    RAISE EXCEPTION '1688 source URL is required';
  END IF;
  IF p_variants IS NULL OR jsonb_typeof(p_variants) <> 'array' OR jsonb_array_length(p_variants) = 0 THEN
    RAISE EXCEPTION 'At least one variant is required';
  END IF;

  INSERT INTO public.products(
    id,
    category_id,
    name,
    slug,
    description,
    short_description,
    status,
    currency_code,
    is_featured,
    product_type,
    estimated_lead_days_min,
    estimated_lead_days_max,
    image_paths
  )
  VALUES (
    p_product_id,
    p_category_id,
    btrim(p_title),
    btrim(p_slug),
    nullif(btrim(coalesce(p_description, '')), ''),
    nullif(left(btrim(coalesce(p_description, '')), 180), ''),
    CASE WHEN coalesce(p_is_published, false) THEN 'active'::public.product_status ELSE 'draft'::public.product_status END,
    'NGN',
    false,
    'import_on_demand',
    7,
    21,
    coalesce(p_image_paths, '{}'::text[])
  );

  IF p_image_paths IS NOT NULL THEN
    FOREACH v_path IN ARRAY p_image_paths LOOP
      v_path := btrim(coalesce(v_path, ''));
      IF v_path = '' THEN
        CONTINUE;
      END IF;
      v_image_index := v_image_index + 1;
      INSERT INTO public.product_images(
        product_id,
        storage_path,
        url,
        alt_text,
        sort_order,
        is_primary
      )
      VALUES (
        p_product_id,
        v_path,
        '/media/' || v_path,
        btrim(p_title),
        v_image_index - 1,
        v_image_index = 1
      );
    END LOOP;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_variants) LOOP
    v_ord := v_ord + 1;

    v_label := btrim(coalesce(v_item ->> 'label', v_item ->> 'name', ''));
    IF v_label = '' THEN
      RAISE EXCEPTION 'Variant % is missing a label', v_ord;
    END IF;

    v_chinese_label := btrim(coalesce(v_item ->> 'sku_chinese_label', ''));
    IF v_chinese_label = '' THEN
      RAISE EXCEPTION 'Variant % is missing the original Chinese SKU label', v_ord;
    END IF;

    v_sku := upper(btrim(coalesce(v_item ->> 'sku', '')));
    IF v_sku = '' THEN
      v_sku := '1688-'
        || left(trim(both '-' from regexp_replace(upper(btrim(p_slug)), '[^A-Z0-9]+', '-', 'g')), 40)
        || '-' || lpad(v_ord::text, 2, '0');
    END IF;
    IF v_sku !~ '^[A-Z0-9][A-Z0-9._-]{0,63}$' THEN
      RAISE EXCEPTION 'Variant % has an invalid SKU', v_ord;
    END IF;

    v_cost := (v_item ->> 'cost_cny')::numeric;
    v_domestic := coalesce((v_item ->> 'domestic_cny')::numeric, 0);
    v_weight := (v_item ->> 'weight_kg')::numeric;
    v_moq := coalesce((v_item ->> 'moq')::integer, 1);
    v_in_stock := coalesce((v_item ->> 'in_stock')::boolean, true);
    v_sku_id := nullif(btrim(coalesce(v_item ->> 'sku_id_1688', '')), '');

    IF v_moq <= 0 THEN
      RAISE EXCEPTION 'Variant % MOQ must be at least 1', v_ord;
    END IF;

    v_ngn := public.calculate_ngn_price(
      v_cost,
      v_domestic,
      v_weight,
      p_fx_rate,
      p_freight_per_kg_ngn,
      p_margin_multiplier
    );

    IF v_ngn <= 0 THEN
      RAISE EXCEPTION 'Variant % calculated price must be greater than zero', v_ord;
    END IF;

    v_price_kobo := round(v_ngn * 100)::bigint;
    v_weight_grams := round(v_weight * 1000)::integer;
    v_variant_id := gen_random_uuid();

    INSERT INTO public.product_variants(
      id,
      product_id,
      sku,
      name,
      attributes,
      unit_price_kobo,
      compare_at_price_kobo,
      is_active,
      weight_grams,
      sort_order
    )
    VALUES (
      v_variant_id,
      p_product_id,
      v_sku,
      v_label,
      '{}'::jsonb,
      v_price_kobo,
      NULL,
      v_in_stock,
      v_weight_grams,
      v_ord - 1
    );

    INSERT INTO public.sourcing_1688_map(
      variant_id,
      offer_id,
      source_url,
      store_name,
      sku_id_1688,
      sku_chinese_label,
      cost_cny,
      domestic_cny,
      moq,
      last_synced_at
    )
    VALUES (
      v_variant_id,
      btrim(p_offer_id),
      btrim(p_source_url),
      nullif(btrim(coalesce(p_store_name, '')), ''),
      v_sku_id,
      v_chinese_label,
      v_cost,
      v_domestic,
      v_moq,
      now()
    );
  END LOOP;

  RETURN p_product_id;
END;
$$;

REVOKE ALL ON FUNCTION public.import_1688_product(
  uuid, text, text, text, uuid, text[], boolean, text, text, text,
  numeric, numeric, numeric, jsonb
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_1688_product(
  uuid, text, text, text, uuid, text[], boolean, text, text, text,
  numeric, numeric, numeric, jsonb
) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. Recalculate mapped 1688 variant prices when pricing settings change
-- ----------------------------------------------------------------------------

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
  WHERE m.variant_id = pv.variant_id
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

-- ----------------------------------------------------------------------------
-- 7. Extend verified payment recording with 1688 fulfilment state
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_verified_payment(
  p_reference text,
  p_provider_transaction_id text,
  p_amount_kobo bigint,
  p_currency_code text,
  p_channel text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_payment public.payments;
  v_order public.orders;
  v_total_paid bigint;
  v_payment_status public.payment_status;
  v_order_status public.order_status;
  v_fulfillment_status text;
BEGIN
  IF p_currency_code <> 'NGN' THEN
    RAISE EXCEPTION 'Unsupported currency code %', p_currency_code;
  END IF;

  IF p_amount_kobo IS NULL OR p_amount_kobo <= 0 THEN
    RAISE EXCEPTION 'Verified payment amount must be positive kobo';
  END IF;

  SELECT *
  INTO v_payment
  FROM public.payments
  WHERE payment_reference = p_reference
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found for reference %', p_reference;
  END IF;

  IF v_payment.status = 'succeeded' THEN
    RETURN jsonb_build_object(
      'result', 'duplicate_payment',
      'payment_id', v_payment.id,
      'order_id', v_payment.order_id
    );
  END IF;

  IF v_payment.amount_kobo <> p_amount_kobo THEN
    RAISE EXCEPTION 'Amount mismatch for reference %: expected %, received %',
      p_reference, v_payment.amount_kobo, p_amount_kobo;
  END IF;

  IF v_payment.currency_code <> p_currency_code THEN
    RAISE EXCEPTION 'Currency mismatch for reference %', p_reference;
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE id = v_payment.order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % not found for payment %', v_payment.order_id, v_payment.id;
  END IF;

  PERFORM set_config('ty.allow_order_financial_update', 'true', true);

  UPDATE public.payments
  SET
    status = 'succeeded',
    provider_transaction_id = p_provider_transaction_id,
    channel = COALESCE(p_channel, channel),
    verified_at = now()
  WHERE id = v_payment.id;

  INSERT INTO public.payment_allocations(payment_id, order_id, amount_kobo)
  VALUES (v_payment.id, v_payment.order_id, v_payment.amount_kobo)
  ON CONFLICT (payment_id, order_id) DO NOTHING;

  SELECT COALESCE(SUM(pa.amount_kobo), 0)
  INTO v_total_paid
  FROM public.payment_allocations AS pa
  WHERE pa.order_id = v_order.id;

  IF v_total_paid >= v_order.total_kobo THEN
    v_payment_status := 'paid';
  ELSIF v_order.deposit_required_kobo > 0
        AND v_order.deposit_required_kobo < v_order.total_kobo
        AND v_total_paid >= v_order.deposit_required_kobo THEN
    v_payment_status := 'deposit_paid';
  ELSE
    v_payment_status := 'partially_paid';
  END IF;

  IF v_order.status IN ('pending_payment', 'partially_paid', 'confirmed') THEN
    v_order_status := CASE
      WHEN v_total_paid >= v_order.total_kobo THEN 'confirmed'::public.order_status
      ELSE 'partially_paid'::public.order_status
    END;
  ELSE
    v_order_status := v_order.status;
  END IF;

  v_fulfillment_status := v_order.fulfillment_status;
  IF v_total_paid >= v_order.total_kobo
    AND v_order.fulfillment_status = 'awaiting_payment'
  THEN
    IF EXISTS (
      SELECT 1
      FROM public.order_items AS oi
      LEFT JOIN public.sourcing_1688_map AS m ON m.variant_id = oi.variant_id
      WHERE oi.order_id = v_order.id
        AND (oi.fulfilment_type = 'import_on_demand' OR m.variant_id IS NOT NULL)
    ) THEN
      v_fulfillment_status := 'pending_1688_purchase';
    END IF;
  END IF;

  UPDATE public.orders
  SET
    amount_paid_kobo = v_total_paid,
    payment_status = v_payment_status,
    status = v_order_status,
    fulfillment_status = v_fulfillment_status
  WHERE id = v_order.id;

  INSERT INTO public.order_events(
    order_id,
    event_type,
    description,
    metadata,
    is_customer_visible
  )
  VALUES (
    v_order.id,
    'payment_verified',
    'Verified payment ' || p_reference,
    jsonb_build_object(
      'reference', p_reference,
      'provider_transaction_id', p_provider_transaction_id,
      'amount_kobo', v_payment.amount_kobo,
      'total_paid_kobo', v_total_paid
    ),
    true
  );

  RETURN jsonb_build_object(
    'result', 'processed',
    'payment_id', v_payment.id,
    'order_id', v_order.id,
    'total_paid_kobo', v_total_paid,
    'payment_status', v_payment_status,
    'order_status', v_order_status,
    'fulfillment_status', v_fulfillment_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_verified_payment(text, text, bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_verified_payment(text, text, bigint, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 8. Private local Storage bucket + admin-only object mutation policies
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-media',
  'product-media',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "product_media_admin_select" ON storage.objects;
DROP POLICY IF EXISTS "product_media_admin_insert" ON storage.objects;
DROP POLICY IF EXISTS "product_media_admin_update" ON storage.objects;
DROP POLICY IF EXISTS "product_media_admin_delete" ON storage.objects;

CREATE POLICY "product_media_admin_select"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'product-media'
  AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
);

CREATE POLICY "product_media_admin_insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'product-media'
  AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
);

CREATE POLICY "product_media_admin_update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'product-media'
  AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
)
WITH CHECK (
  bucket_id = 'product-media'
  AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
);

CREATE POLICY "product_media_admin_delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'product-media'
  AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
);

COMMIT;
