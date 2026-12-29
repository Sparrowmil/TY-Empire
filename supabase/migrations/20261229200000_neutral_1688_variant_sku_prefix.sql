-- ----------------------------------------------------------------------------
-- Neutral customer-visible SKU prefix for imported 1688 variants.
-- Supplier platform identifiers remain only in admin-only sourcing_1688_map.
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
      v_sku := 'TY-'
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
