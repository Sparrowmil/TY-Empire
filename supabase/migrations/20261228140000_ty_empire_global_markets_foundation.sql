-- TY Empire — Global Multi-Market Foundation (Phase A/B)
-- Introduces markets, currencies, exchange-rate snapshots, market pricing and
-- availability, payment/shipping provider configuration registries, and
-- tax/customs rule tables. Nigeria is seeded as the initial active market;
-- every other market must be configured and pass the activation guard.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. MARKET & CURRENCY ENUMS
-- ----------------------------------------------------------------------------

CREATE TYPE public.market_status AS ENUM (
  'draft',
  'configuration_required',
  'awaiting_provider_approval',
  'testing',
  'active',
  'suspended'
);

CREATE TYPE public.provider_config_status AS ENUM (
  'not_configured',
  'awaiting_approval',
  'testing',
  'configured',
  'verified',
  'disabled'
);

CREATE TYPE public.tax_type AS ENUM (
  'vat',
  'gst',
  'sales_tax',
  'customs_duty',
  'import_tax',
  'levy'
);

-- ----------------------------------------------------------------------------
-- 2. CURRENCIES, COUNTRIES & EXCHANGE-RATE SNAPSHOTS
-- ----------------------------------------------------------------------------

CREATE TABLE public.currencies (
  code char(3) PRIMARY KEY,
  numeric_code smallint,
  name text NOT NULL,
  symbol text NOT NULL,
  minor_unit_exponent smallint NOT NULL DEFAULT 2,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT currencies_code_format CHECK (code ~ '^[A-Z]{3}$'),
  CONSTRAINT currencies_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT currencies_symbol_not_blank CHECK (btrim(symbol) <> ''),
  CONSTRAINT currencies_numeric_code_range
    CHECK (numeric_code IS NULL OR (numeric_code >= 0 AND numeric_code <= 999)),
  CONSTRAINT currencies_exponent_range
    CHECK (minor_unit_exponent >= 0 AND minor_unit_exponent <= 4)
);

CREATE TABLE public.countries (
  code char(2) PRIMARY KEY,
  name text NOT NULL,
  default_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  dial_code text,
  requires_postal_code boolean NOT NULL DEFAULT true,
  default_locale text NOT NULL DEFAULT 'en',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT countries_code_format CHECK (code ~ '^[A-Z]{2}$'),
  CONSTRAINT countries_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT countries_locale_format CHECK (default_locale ~ '^[a-z]{2}(-[A-Z]{2})?$')
);

CREATE TABLE public.exchange_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  base_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  quote_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  rate numeric(20, 10) NOT NULL,
  source text NOT NULL,
  effective_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exchange_rates_rate_positive CHECK (rate > 0),
  CONSTRAINT exchange_rates_pair_distinct
    CHECK (base_currency_code <> quote_currency_code),
  CONSTRAINT exchange_rates_source_not_blank CHECK (btrim(source) <> '')
);

CREATE INDEX exchange_rates_pair_effective_idx
  ON public.exchange_rates(base_currency_code, quote_currency_code, effective_at DESC);

-- ----------------------------------------------------------------------------
-- 3. MARKETS, SETTINGS & MARKET CURRENCIES
-- ----------------------------------------------------------------------------

CREATE TABLE public.markets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  country_code char(2) NOT NULL REFERENCES public.countries(code) ON DELETE RESTRICT,
  base_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  locale text NOT NULL DEFAULT 'en',
  language_code text NOT NULL DEFAULT 'en',
  timezone text NOT NULL DEFAULT 'UTC',
  status public.market_status NOT NULL DEFAULT 'draft',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT markets_code_format CHECK (code ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  CONSTRAINT markets_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT markets_locale_format CHECK (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  CONSTRAINT markets_language_format CHECK (language_code ~ '^[a-z]{2,3}$')
);

CREATE UNIQUE INDEX markets_single_default_idx
  ON public.markets(is_default)
  WHERE is_default;

CREATE TABLE public.market_currencies (
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  display_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (market_id, currency_code),
  CONSTRAINT market_currencies_exponent_currency_format
    CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE UNIQUE INDEX market_currencies_single_default_idx
  ON public.market_currencies(market_id)
  WHERE is_default AND is_active;

CREATE TABLE public.market_settings (
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  key text NOT NULL,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_public boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (market_id, key),
  CONSTRAINT market_settings_key_format
    CHECK (key ~ '^[a-z0-9_]+(?:\.[a-z0-9_]+)*$')
);

-- ----------------------------------------------------------------------------
-- 4. MARKET CATALOGUE: LOCALIZED CONTENT, PRICES & AVAILABILITY
-- ----------------------------------------------------------------------------

CREATE TABLE public.localized_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  locale text NOT NULL,
  name text,
  short_description text,
  description text,
  seo_title text,
  seo_description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, locale),
  CONSTRAINT localized_products_locale_format
    CHECK (locale ~ '^[a-z]{2}(-[A-Z]{2})?$')
);

CREATE TABLE public.market_product_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  selling_price_minor bigint NOT NULL,
  compare_at_price_minor bigint,
  tax_inclusive boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market_id, variant_id, currency_code),
  CONSTRAINT market_product_prices_currency_format
    CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT market_product_prices_selling_nonnegative
    CHECK (selling_price_minor >= 0),
  CONSTRAINT market_product_prices_compare_nonnegative
    CHECK (compare_at_price_minor IS NULL OR compare_at_price_minor >= 0),
  CONSTRAINT market_product_prices_compare_not_below_selling
    CHECK (compare_at_price_minor IS NULL OR compare_at_price_minor >= selling_price_minor)
);

CREATE TABLE public.market_product_availability (
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  is_available boolean NOT NULL DEFAULT true,
  availability_note text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (market_id, product_id)
);

-- ----------------------------------------------------------------------------
-- 5. PAYMENT PROVIDER REGISTRY & PER-MARKET CONFIGURATION
-- ----------------------------------------------------------------------------

CREATE TABLE public.payment_providers (
  code text PRIMARY KEY,
  name text NOT NULL,
  adapter_key text NOT NULL,
  supports_refunds boolean NOT NULL DEFAULT false,
  supports_partial_payments boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_providers_code_format CHECK (code ~ '^[a-z0-9_]+$'),
  CONSTRAINT payment_providers_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT payment_providers_adapter_not_blank CHECK (btrim(adapter_key) <> '')
);

CREATE TABLE public.payment_provider_currencies (
  provider_code text NOT NULL REFERENCES public.payment_providers(code) ON DELETE CASCADE,
  currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  PRIMARY KEY (provider_code, currency_code)
);

-- Stores only non-secret configuration. Secret keys always come from server
-- environment variables resolved by the provider adapter, never from the DB.
CREATE TABLE public.payment_provider_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  provider_code text NOT NULL REFERENCES public.payment_providers(code) ON DELETE RESTRICT,
  currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  environment text NOT NULL DEFAULT 'test',
  is_enabled boolean NOT NULL DEFAULT false,
  status public.provider_config_status NOT NULL DEFAULT 'not_configured',
  public_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market_id, provider_code, currency_code, environment),
  CONSTRAINT payment_provider_configs_environment_check
    CHECK (environment IN ('test', 'live')),
  CONSTRAINT payment_provider_configs_public_config_object
    CHECK (jsonb_typeof(public_config) = 'object')
);

-- ----------------------------------------------------------------------------
-- 6. SHIPPING REGISTRY, ZONES, METHODS & RATES
-- ----------------------------------------------------------------------------

CREATE TABLE public.shipping_providers (
  code text PRIMARY KEY,
  name text NOT NULL,
  provider_type text NOT NULL DEFAULT 'manual',
  adapter_key text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipping_providers_code_format CHECK (code ~ '^[a-z0-9_]+$'),
  CONSTRAINT shipping_providers_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT shipping_providers_type_check
    CHECK (provider_type IN ('manual', 'api'))
);

CREATE TABLE public.shipping_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  regions text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market_id, code),
  CONSTRAINT shipping_zones_code_format CHECK (code ~ '^[a-z0-9-]+$'),
  CONSTRAINT shipping_zones_name_not_blank CHECK (btrim(name) <> '')
);

CREATE TABLE public.shipping_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  provider_code text NOT NULL REFERENCES public.shipping_providers(code) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  service_level text NOT NULL DEFAULT 'standard',
  origin_type text NOT NULL DEFAULT 'unassigned',
  incoterm text,
  estimated_days_min integer,
  estimated_days_max integer,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market_id, code),
  CONSTRAINT shipping_methods_code_format CHECK (code ~ '^[a-z0-9-]+$'),
  CONSTRAINT shipping_methods_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT shipping_methods_origin_type_check
    CHECK (origin_type IN ('warehouse', 'supplier_direct', 'third_party', 'unassigned')),
  CONSTRAINT shipping_methods_incoterm_check
    CHECK (incoterm IS NULL OR incoterm IN ('DDP', 'DAP', 'DDU', 'EXW', 'FOB', 'CIF')),
  CONSTRAINT shipping_methods_estimates_nonnegative
    CHECK ((estimated_days_min IS NULL OR estimated_days_min >= 0)
       AND (estimated_days_max IS NULL OR estimated_days_max >= 0)),
  CONSTRAINT shipping_methods_estimate_order
    CHECK (estimated_days_min IS NULL OR estimated_days_max IS NULL
       OR estimated_days_max >= estimated_days_min)
);

CREATE TABLE public.shipping_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  method_id uuid NOT NULL REFERENCES public.shipping_methods(id) ON DELETE CASCADE,
  zone_id uuid NOT NULL REFERENCES public.shipping_zones(id) ON DELETE CASCADE,
  currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  min_weight_grams integer NOT NULL DEFAULT 0,
  max_weight_grams integer,
  base_price_minor bigint NOT NULL,
  per_kg_minor bigint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipping_rates_currency_format CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT shipping_rates_weight_bounds
    CHECK (min_weight_grams >= 0
       AND (max_weight_grams IS NULL OR max_weight_grams >= min_weight_grams)),
  CONSTRAINT shipping_rates_prices_nonnegative
    CHECK (base_price_minor >= 0 AND per_kg_minor >= 0)
);

CREATE INDEX shipping_rates_method_zone_idx
  ON public.shipping_rates(method_id, zone_id)
  WHERE is_active;

-- ----------------------------------------------------------------------------
-- 7. WAREHOUSES, TAX RULES, CUSTOMS RULES & RETURN POLICIES
-- ----------------------------------------------------------------------------

CREATE TABLE public.warehouses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE RESTRICT,
  country_code char(2) NOT NULL REFERENCES public.countries(code) ON DELETE RESTRICT,
  city text,
  address_line text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT warehouses_code_format CHECK (code ~ '^[a-z0-9-]+$'),
  CONSTRAINT warehouses_name_not_blank CHECK (btrim(name) <> '')
);

CREATE TABLE public.tax_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  country_code char(2) NOT NULL REFERENCES public.countries(code) ON DELETE RESTRICT,
  region text,
  name text NOT NULL,
  tax_type public.tax_type NOT NULL,
  rate_basis_points integer NOT NULL,
  applies_to text NOT NULL DEFAULT 'goods',
  is_estimated boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tax_rules_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT tax_rules_rate_range CHECK (rate_basis_points >= 0 AND rate_basis_points <= 10000),
  CONSTRAINT tax_rules_applies_to_check CHECK (applies_to IN ('goods', 'shipping', 'both'))
);

CREATE TABLE public.customs_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  destination_country_code char(2) NOT NULL REFERENCES public.countries(code) ON DELETE RESTRICT,
  origin_country_code char(2) REFERENCES public.countries(code) ON DELETE RESTRICT,
  hs_code_prefix text,
  name text NOT NULL,
  duty_basis_points integer,
  incoterm text,
  is_estimated boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customs_rules_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT customs_rules_duty_range
    CHECK (duty_basis_points IS NULL OR (duty_basis_points >= 0 AND duty_basis_points <= 10000)),
  CONSTRAINT customs_rules_incoterm_check
    CHECK (incoterm IS NULL OR incoterm IN ('DDP', 'DAP')),
  CONSTRAINT customs_rules_hs_format
    CHECK (hs_code_prefix IS NULL OR hs_code_prefix ~ '^[0-9]{2,10}$')
);

CREATE TABLE public.market_return_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  title text NOT NULL,
  summary text,
  body text NOT NULL,
  return_window_days integer,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market_id),
  CONSTRAINT market_return_policies_title_not_blank CHECK (btrim(title) <> ''),
  CONSTRAINT market_return_policies_body_not_blank CHECK (btrim(body) <> ''),
  CONSTRAINT market_return_policies_window_nonnegative
    CHECK (return_window_days IS NULL OR return_window_days >= 0)
);

-- ----------------------------------------------------------------------------
-- 8. MARKET REFERENCES ON EXISTING COMMERCE TABLES
--    Existing *_kobo columns now represent integer minor units of the row's
--    currency_code (NGN kobo for the Nigerian market). Names are retained for
--    backwards compatibility.
-- ----------------------------------------------------------------------------

ALTER TABLE public.carts
  ADD COLUMN IF NOT EXISTS market_id uuid REFERENCES public.markets(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS market_id uuid REFERENCES public.markets(id) ON DELETE SET NULL;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS market_id uuid REFERENCES public.markets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS settlement_currency_code char(3) REFERENCES public.currencies(code) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS fx_rate_to_settlement numeric(20, 10);

ALTER TABLE public.payments
  ADD CONSTRAINT payments_settlement_currency_format
    CHECK (settlement_currency_code IS NULL OR settlement_currency_code ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT payments_fx_rate_positive
    CHECK (fx_rate_to_settlement IS NULL OR fx_rate_to_settlement > 0);

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS market_id uuid REFERENCES public.markets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS destination_country_code char(2) REFERENCES public.countries(code) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS shipping_method_id uuid REFERENCES public.shipping_methods(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS warehouse_id uuid REFERENCES public.warehouses(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.orders.total_kobo IS
  'Minor units of orders.currency_code using the currency minor_unit_exponent (NGN kobo for Nigeria). Column name kept for backwards compatibility.';
COMMENT ON COLUMN public.payments.amount_kobo IS
  'Minor units of payments.currency_code using the currency minor_unit_exponent. Original transaction currency is preserved and never converted in place.';

-- ----------------------------------------------------------------------------
-- 9. MARKET ACTIVATION GUARD
--    A market may only enter 'active' when it has an enabled payment provider
--    configuration, an active shipping method, and verified legal + customer
--    support compliance settings. Admins cannot bypass this from the UI.
-- ----------------------------------------------------------------------------

CREATE FUNCTION public.market_configuration_complete(p_market_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.markets AS m
    JOIN public.countries AS c
      ON c.code = m.country_code AND c.is_active
    JOIN public.currencies AS cur
      ON cur.code = m.base_currency_code AND cur.is_active
    WHERE m.id = p_market_id
      AND EXISTS (
        SELECT 1
        FROM public.payment_provider_configs AS ppc
        JOIN public.payment_providers AS p
          ON p.code = ppc.provider_code AND p.is_active
        JOIN public.market_currencies AS mc
          ON mc.market_id = ppc.market_id
         AND mc.currency_code = ppc.currency_code
         AND mc.is_active
        WHERE ppc.market_id = m.id
          AND ppc.is_enabled
          AND ppc.status IN ('configured', 'verified')
      )
      AND EXISTS (
        SELECT 1
        FROM public.shipping_methods AS sm
        JOIN public.shipping_providers AS sp
          ON sp.code = sm.provider_code AND sp.is_active
        WHERE sm.market_id = m.id
          AND sm.is_active
      )
      AND EXISTS (
        SELECT 1 FROM public.market_settings AS ms
        WHERE ms.market_id = m.id
          AND ms.key = 'compliance.legal_reviewed'
          AND ms.value @> '{"verified": true}'::jsonb
      )
      AND EXISTS (
        SELECT 1 FROM public.market_settings AS ms
        WHERE ms.market_id = m.id
          AND ms.key = 'compliance.support_ready'
          AND ms.value @> '{"verified": true}'::jsonb
      )
  );
$$;

CREATE FUNCTION public.enforce_market_activation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'active'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'active')
     AND NOT public.market_configuration_complete(NEW.id) THEN
    RAISE EXCEPTION
      'Market cannot be activated until payment, shipping, legal review, and customer support readiness are configured and verified.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER markets_enforce_activation
BEFORE INSERT OR UPDATE OF status ON public.markets
FOR EACH ROW
EXECUTE FUNCTION public.enforce_market_activation();

-- ----------------------------------------------------------------------------
-- 10. REFERENCE SEED DATA (NO FABRICATED TAX RATES, FX RATES OR CREDENTIALS)
-- ----------------------------------------------------------------------------

INSERT INTO public.currencies (code, numeric_code, name, symbol, minor_unit_exponent)
VALUES
  ('NGN', 566, 'Nigerian Naira', '₦', 2),
  ('USD', 840, 'US Dollar', '$', 2),
  ('GBP', 826, 'Pound Sterling', '£', 2),
  ('EUR', 978, 'Euro', '€', 2),
  ('CAD', 124, 'Canadian Dollar', 'C$', 2),
  ('AED', 784, 'UAE Dirham', 'د.إ', 2),
  ('CNY', 156, 'Chinese Yuan', '¥', 2),
  ('AUD', 36, 'Australian Dollar', 'A$', 2)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.countries (code, name, default_currency_code, dial_code, requires_postal_code, default_locale)
VALUES
  ('NG', 'Nigeria', 'NGN', '+234', false, 'en-NG'),
  ('GB', 'United Kingdom', 'GBP', '+44', true, 'en-GB'),
  ('US', 'United States', 'USD', '+1', true, 'en-US'),
  ('CA', 'Canada', 'CAD', '+1', true, 'en-CA'),
  ('AE', 'United Arab Emirates', 'AED', '+971', true, 'ar-AE'),
  ('CN', 'China', 'CNY', '+86', true, 'zh-CN'),
  ('AU', 'Australia', 'AUD', '+61', true, 'en-AU')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.payment_providers (code, name, adapter_key, supports_refunds, supports_partial_payments)
VALUES
  ('paystack', 'Paystack', 'paystack', true, true),
  ('bank_transfer', 'Bank Transfer', 'manual_bank_transfer', true, true),
  ('manual_adjustment', 'Manual Adjustment', 'manual_adjustment', false, true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.payment_provider_currencies (provider_code, currency_code)
VALUES
  ('paystack', 'NGN'),
  ('bank_transfer', 'NGN')
ON CONFLICT DO NOTHING;

INSERT INTO public.shipping_providers (code, name, provider_type, adapter_key)
VALUES
  ('ty_empire_manual', 'TY Empire Local Delivery (Manual)', 'manual', 'manual')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.markets (id, code, name, country_code, base_currency_code, locale, language_code, timezone, status, is_default)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'nigeria',
  'Nigeria',
  'NG',
  'NGN',
  'en-NG',
  'en',
  'Africa/Lagos',
  'draft',
  false
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.market_currencies (market_id, currency_code, is_default, is_active, display_order)
SELECT m.id, 'NGN', true, true, 1
FROM public.markets AS m
WHERE m.code = 'nigeria'
ON CONFLICT (market_id, currency_code) DO NOTHING;

-- Nigeria's verified readiness reflects existing published policy pages and
-- the published concierge contact; admins update these as operations evolve.
INSERT INTO public.market_settings (market_id, key, value, is_public)
SELECT m.id, s.key, s.value, s.is_public
FROM public.markets AS m
CROSS JOIN (
  VALUES
    (
      'compliance.legal_reviewed',
      '{"verified": true, "note": "Published Terms of Service, Privacy Policy, Returns & Refunds, and Shipping & Delivery pages exist in the storefront."}'::jsonb,
      false
    ),
    (
      'compliance.support_ready',
      '{"verified": true, "note": "Customer concierge contact is published in business_settings.business.contact and the storefront."}'::jsonb,
      false
    )
) AS s(key, value, is_public)
WHERE m.code = 'nigeria'
ON CONFLICT (market_id, key) DO NOTHING;

INSERT INTO public.payment_provider_configs (market_id, provider_code, currency_code, environment, is_enabled, status, public_config)
SELECT m.id, 'paystack', 'NGN', 'test', true, 'configured', '{}'::jsonb
FROM public.markets AS m
WHERE m.code = 'nigeria'
ON CONFLICT (market_id, provider_code, currency_code, environment) DO NOTHING;

INSERT INTO public.shipping_zones (market_id, code, name, regions)
SELECT m.id, z.code, z.name, z.regions
FROM public.markets AS m
CROSS JOIN (
  VALUES
    ('lagos', 'Lagos State', ARRAY['Lagos']::text[]),
    ('nigeria-wide', 'Rest of Nigeria', ARRAY[]::text[])
) AS z(code, name, regions)
WHERE m.code = 'nigeria'
ON CONFLICT (market_id, code) DO NOTHING;

INSERT INTO public.shipping_methods (market_id, provider_code, code, name, service_level, origin_type)
SELECT m.id, 'ty_empire_manual', 'ng-local-delivery', 'Nigeria Local Delivery', 'standard', 'unassigned'
FROM public.markets AS m
WHERE m.code = 'nigeria'
ON CONFLICT (market_id, code) DO NOTHING;

-- Rates mirror the existing configurable delivery fee baselines in
-- business_settings.commerce.delivery_fees (Lagos vs interstate).
INSERT INTO public.shipping_rates (method_id, zone_id, currency_code, base_price_minor, per_kg_minor)
SELECT sm.id, sz.id, 'NGN',
       CASE sz.code WHEN 'lagos' THEN 350000 ELSE 550000 END,
       0
FROM public.shipping_methods AS sm
JOIN public.markets AS m ON m.id = sm.market_id AND m.code = 'nigeria'
JOIN public.shipping_zones AS sz ON sz.market_id = m.id
WHERE sm.code = 'ng-local-delivery'
  AND NOT EXISTS (
    SELECT 1 FROM public.shipping_rates AS sr
    WHERE sr.method_id = sm.id AND sr.zone_id = sz.id
  );

UPDATE public.markets
SET status = 'active', is_default = true
WHERE code = 'nigeria' AND status <> 'active';

-- ----------------------------------------------------------------------------
-- 11. ROW LEVEL SECURITY POLICIES
-- ----------------------------------------------------------------------------

ALTER TABLE public.currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.localized_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_product_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_product_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_provider_currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_provider_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customs_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_return_policies ENABLE ROW LEVEL SECURITY;

-- Public reference data
CREATE POLICY "Public read active currencies" ON public.currencies
  FOR SELECT TO anon, authenticated USING (is_active);
CREATE POLICY "Staff read currencies" ON public.currencies
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Super admins manage currencies" ON public.currencies
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin']::public.user_role[]));

CREATE POLICY "Public read active countries" ON public.countries
  FOR SELECT TO anon, authenticated USING (is_active);
CREATE POLICY "Staff read countries" ON public.countries
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Super admins manage countries" ON public.countries
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin']::public.user_role[]));

-- Exchange rates: staff read, finance/admin write
CREATE POLICY "Authorized staff read exchange rates" ON public.exchange_rates
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Finance and super admins manage exchange rates" ON public.exchange_rates
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]));

-- Markets: public sees active markets only; staff read all; managers write
CREATE POLICY "Public read active markets" ON public.markets
  FOR SELECT TO anon, authenticated USING (status = 'active');
CREATE POLICY "Staff read markets" ON public.markets
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage markets" ON public.markets
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Public read active market currencies" ON public.market_currencies
  FOR SELECT TO anon, authenticated
  USING (
    is_active
    AND EXISTS (SELECT 1 FROM public.markets m WHERE m.id = market_id AND m.status = 'active')
  );
CREATE POLICY "Staff read market currencies" ON public.market_currencies
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage market currencies" ON public.market_currencies
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Public read public market settings" ON public.market_settings
  FOR SELECT TO anon, authenticated
  USING (
    is_public
    AND EXISTS (SELECT 1 FROM public.markets m WHERE m.id = market_id AND m.status = 'active')
  );
CREATE POLICY "Staff read market settings" ON public.market_settings
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage market settings" ON public.market_settings
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

-- Localized content, prices & availability
CREATE POLICY "Public read localized products" ON public.localized_products
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Catalog managers manage localized products" ON public.localized_products
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Public read active market prices" ON public.market_product_prices
  FOR SELECT TO anon, authenticated
  USING (
    is_active
    AND EXISTS (SELECT 1 FROM public.markets m WHERE m.id = market_id AND m.status = 'active')
  );
CREATE POLICY "Staff read market prices" ON public.market_product_prices
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Catalog managers manage market prices" ON public.market_product_prices
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Public read market availability" ON public.market_product_availability
  FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.markets m WHERE m.id = market_id AND m.status = 'active'));
CREATE POLICY "Staff read market availability" ON public.market_product_availability
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Catalog managers manage market availability" ON public.market_product_availability
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

-- Payment provider registry
CREATE POLICY "Public read active payment providers" ON public.payment_providers
  FOR SELECT TO anon, authenticated USING (is_active);
CREATE POLICY "Staff read payment providers" ON public.payment_providers
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Super admins manage payment providers" ON public.payment_providers
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin']::public.user_role[]));

CREATE POLICY "Public read payment provider currencies" ON public.payment_provider_currencies
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Super admins manage payment provider currencies" ON public.payment_provider_currencies
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin']::public.user_role[]));

CREATE POLICY "Public read enabled payment configs" ON public.payment_provider_configs
  FOR SELECT TO anon, authenticated
  USING (
    is_enabled
    AND status IN ('configured', 'verified')
    AND EXISTS (SELECT 1 FROM public.markets m WHERE m.id = market_id AND m.status = 'active')
  );
CREATE POLICY "Staff read payment configs" ON public.payment_provider_configs
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Super admins manage payment configs" ON public.payment_provider_configs
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin']::public.user_role[]));

-- Shipping registry
CREATE POLICY "Public read active shipping providers" ON public.shipping_providers
  FOR SELECT TO anon, authenticated USING (is_active);
CREATE POLICY "Staff read shipping providers" ON public.shipping_providers
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage shipping providers" ON public.shipping_providers
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Public read active shipping zones" ON public.shipping_zones
  FOR SELECT TO anon, authenticated
  USING (
    is_active
    AND EXISTS (SELECT 1 FROM public.markets m WHERE m.id = market_id AND m.status = 'active')
  );
CREATE POLICY "Staff read shipping zones" ON public.shipping_zones
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage shipping zones" ON public.shipping_zones
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Public read active shipping methods" ON public.shipping_methods
  FOR SELECT TO anon, authenticated
  USING (
    is_active
    AND EXISTS (SELECT 1 FROM public.markets m WHERE m.id = market_id AND m.status = 'active')
  );
CREATE POLICY "Staff read shipping methods" ON public.shipping_methods
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage shipping methods" ON public.shipping_methods
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Public read active shipping rates" ON public.shipping_rates
  FOR SELECT TO anon, authenticated
  USING (
    is_active
    AND EXISTS (
      SELECT 1 FROM public.shipping_methods sm
      JOIN public.markets m ON m.id = sm.market_id AND m.status = 'active'
      WHERE sm.id = method_id AND sm.is_active
    )
  );
CREATE POLICY "Staff read shipping rates" ON public.shipping_rates
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage shipping rates" ON public.shipping_rates
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

-- Warehouses: staff only
CREATE POLICY "Staff read warehouses" ON public.warehouses
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage warehouses" ON public.warehouses
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

-- Tax & customs rules: confidential staff configuration (never implied to customers)
CREATE POLICY "Authorized staff read tax rules" ON public.tax_rules
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Finance and super admins manage tax rules" ON public.tax_rules
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]));

CREATE POLICY "Authorized staff read customs rules" ON public.customs_rules
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Finance and super admins manage customs rules" ON public.customs_rules
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]));

-- Return policies
CREATE POLICY "Public read active return policies" ON public.market_return_policies
  FOR SELECT TO anon, authenticated
  USING (
    is_active
    AND EXISTS (SELECT 1 FROM public.markets m WHERE m.id = market_id AND m.status = 'active')
  );
CREATE POLICY "Staff read return policies" ON public.market_return_policies
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Market managers manage return policies" ON public.market_return_policies
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

-- ----------------------------------------------------------------------------
-- 12. LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE
  public.currencies,
  public.countries,
  public.exchange_rates,
  public.markets,
  public.market_currencies,
  public.market_settings,
  public.localized_products,
  public.market_product_prices,
  public.market_product_availability,
  public.payment_providers,
  public.payment_provider_currencies,
  public.payment_provider_configs,
  public.shipping_providers,
  public.shipping_zones,
  public.shipping_methods,
  public.shipping_rates,
  public.warehouses,
  public.tax_rules,
  public.customs_rules,
  public.market_return_policies
FROM anon, authenticated;

GRANT SELECT ON TABLE
  public.currencies,
  public.countries,
  public.markets,
  public.market_currencies,
  public.market_settings,
  public.localized_products,
  public.market_product_prices,
  public.market_product_availability,
  public.payment_providers,
  public.payment_provider_currencies,
  public.payment_provider_configs,
  public.shipping_providers,
  public.shipping_zones,
  public.shipping_methods,
  public.shipping_rates,
  public.market_return_policies
TO anon, authenticated;

GRANT SELECT ON TABLE public.exchange_rates, public.warehouses, public.tax_rules, public.customs_rules
TO authenticated;

GRANT INSERT, UPDATE, DELETE ON TABLE
  public.currencies,
  public.countries,
  public.exchange_rates,
  public.markets,
  public.market_currencies,
  public.market_settings,
  public.localized_products,
  public.market_product_prices,
  public.market_product_availability,
  public.payment_providers,
  public.payment_provider_currencies,
  public.payment_provider_configs,
  public.shipping_providers,
  public.shipping_zones,
  public.shipping_methods,
  public.shipping_rates,
  public.warehouses,
  public.tax_rules,
  public.customs_rules,
  public.market_return_policies
TO authenticated;

GRANT ALL ON TABLE
  public.currencies,
  public.countries,
  public.exchange_rates,
  public.markets,
  public.market_currencies,
  public.market_settings,
  public.localized_products,
  public.market_product_prices,
  public.market_product_availability,
  public.payment_providers,
  public.payment_provider_currencies,
  public.payment_provider_configs,
  public.shipping_providers,
  public.shipping_zones,
  public.shipping_methods,
  public.shipping_rates,
  public.warehouses,
  public.tax_rules,
  public.customs_rules,
  public.market_return_policies
TO service_role;

-- Guard functions are internal; clients never call them directly.
REVOKE ALL ON FUNCTION public.market_configuration_complete(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_market_activation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.market_configuration_complete(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 13. UPDATED_AT TRIGGERS
-- ----------------------------------------------------------------------------

CREATE TRIGGER currencies_updated_at BEFORE UPDATE ON public.currencies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER countries_updated_at BEFORE UPDATE ON public.countries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER markets_updated_at BEFORE UPDATE ON public.markets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER market_currencies_updated_at BEFORE UPDATE ON public.market_currencies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER market_settings_updated_at BEFORE UPDATE ON public.market_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER localized_products_updated_at BEFORE UPDATE ON public.localized_products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER market_product_prices_updated_at BEFORE UPDATE ON public.market_product_prices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER payment_providers_updated_at BEFORE UPDATE ON public.payment_providers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER payment_provider_configs_updated_at BEFORE UPDATE ON public.payment_provider_configs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER shipping_providers_updated_at BEFORE UPDATE ON public.shipping_providers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER shipping_zones_updated_at BEFORE UPDATE ON public.shipping_zones
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER shipping_methods_updated_at BEFORE UPDATE ON public.shipping_methods
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER shipping_rates_updated_at BEFORE UPDATE ON public.shipping_rates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER warehouses_updated_at BEFORE UPDATE ON public.warehouses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER tax_rules_updated_at BEFORE UPDATE ON public.tax_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER customs_rules_updated_at BEFORE UPDATE ON public.customs_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER market_return_policies_updated_at BEFORE UPDATE ON public.market_return_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMIT;
