-- ============================================================================
-- TY EMPIRE — GLOBAL PRODUCT & PRICING HUB
-- Append-only, additive migration. Reuses currencies, exchange_rates,
-- suppliers, supplier_products, products, product_variants, categories,
-- markets, market_product_prices, notifications and audit_logs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Currency onboarding (GHS required by the global pricing brief)
-- ----------------------------------------------------------------------------
INSERT INTO public.currencies (code, numeric_code, name, symbol, minor_unit_exponent, is_active)
VALUES
  ('GHS', 936, 'Ghanaian Cedi', 'GH₵', 2, true)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Currency metadata (reporting currency, buffers, rounding, precision)
-- ----------------------------------------------------------------------------
CREATE TABLE public.currency_metadata (
  currency_code char(3) PRIMARY KEY REFERENCES public.currencies(code) ON DELETE RESTRICT,
  is_reporting_currency boolean NOT NULL DEFAULT false,
  is_supplier_currency boolean NOT NULL DEFAULT false,
  is_market_currency boolean NOT NULL DEFAULT false,
  display_precision smallint NOT NULL DEFAULT 2,
  buffer_basis_points integer NOT NULL DEFAULT 0,
  rounding_mode text NOT NULL DEFAULT 'half_up',
  rounding_increment_minor bigint NOT NULL DEFAULT 1,
  notes text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT currency_metadata_precision_range CHECK (display_precision BETWEEN 0 AND 4),
  CONSTRAINT currency_metadata_buffer_range CHECK (buffer_basis_points BETWEEN 0 AND 5000),
  CONSTRAINT currency_metadata_rounding_mode CHECK (rounding_mode IN ('half_up', 'up', 'down')),
  CONSTRAINT currency_metadata_increment_positive CHECK (rounding_increment_minor > 0)
);

CREATE UNIQUE INDEX currency_metadata_single_reporting_idx
  ON public.currency_metadata ((is_reporting_currency))
  WHERE is_reporting_currency;

CREATE TRIGGER currency_metadata_updated_at
BEFORE UPDATE ON public.currency_metadata
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.currency_metadata (
  currency_code, is_reporting_currency, is_supplier_currency, is_market_currency, display_precision
)
SELECT
  c.code,
  c.code = 'NGN',
  c.code IN ('CNY', 'USD'),
  true,
  c.minor_unit_exponent
FROM public.currencies c
ON CONFLICT (currency_code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Market exchange-rate snapshots (append-only effective rates per market)
-- ----------------------------------------------------------------------------
CREATE TABLE public.market_exchange_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES public.markets(id) ON DELETE CASCADE,
  base_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  quote_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  raw_rate numeric(20,10) NOT NULL,
  buffer_basis_points integer NOT NULL DEFAULT 0,
  effective_rate numeric(20,10) NOT NULL,
  source text NOT NULL,
  source_effective_at timestamptz,
  is_manual_override boolean NOT NULL DEFAULT false,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT market_exchange_rates_pair_distinct CHECK (base_currency_code <> quote_currency_code),
  CONSTRAINT market_exchange_rates_raw_positive CHECK (raw_rate > 0),
  CONSTRAINT market_exchange_rates_effective_positive CHECK (effective_rate > 0),
  CONSTRAINT market_exchange_rates_buffer_range CHECK (buffer_basis_points BETWEEN 0 AND 5000),
  CONSTRAINT market_exchange_rates_source_not_blank CHECK (btrim(source) <> '')
);

CREATE INDEX market_exchange_rates_market_pair_idx
  ON public.market_exchange_rates(market_id, base_currency_code, quote_currency_code, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Supplier integrations, capabilities, import jobs and sync runs
-- ----------------------------------------------------------------------------
CREATE TABLE public.supplier_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL UNIQUE,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending_approval',
  environment text NOT NULL DEFAULT 'production',
  credential_env_vars jsonb NOT NULL DEFAULT '[]'::jsonb,
  documentation_url text,
  authorized_capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  connection_health text NOT NULL DEFAULT 'unknown',
  last_health_check_at timestamptz,
  last_sync_at timestamptz,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_integrations_provider_format CHECK (provider_key ~ '^[a-z0-9_]+$'),
  CONSTRAINT supplier_integrations_status_check CHECK (status IN (
    'pending_approval', 'awaiting_credentials', 'sandbox', 'connected', 'disabled', 'error'
  )),
  CONSTRAINT supplier_integrations_environment_check CHECK (environment IN ('sandbox', 'production')),
  CONSTRAINT supplier_integrations_health_check CHECK (connection_health IN (
    'unknown', 'healthy', 'degraded', 'unreachable', 'pending_approval'
  )),
  CONSTRAINT supplier_integrations_env_vars_array CHECK (jsonb_typeof(credential_env_vars) = 'array'),
  CONSTRAINT supplier_integrations_caps_array CHECK (jsonb_typeof(authorized_capabilities) = 'array')
);

CREATE TRIGGER supplier_integrations_updated_at
BEFORE UPDATE ON public.supplier_integrations
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.supplier_capabilities (
  provider_key text NOT NULL REFERENCES public.supplier_integrations(provider_key) ON DELETE CASCADE,
  capability text NOT NULL,
  status text NOT NULL,
  required_permission text,
  notes text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider_key, capability),
  CONSTRAINT supplier_capabilities_capability_format CHECK (capability ~ '^[a-z0-9_]+$'),
  CONSTRAINT supplier_capabilities_status_check CHECK (status IN (
    'available', 'pending_approval', 'restricted', 'not_supported', 'not_configured'
  ))
);

CREATE TRIGGER supplier_capabilities_updated_at
BEFORE UPDATE ON public.supplier_capabilities
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.supplier_import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL REFERENCES public.supplier_integrations(provider_key) ON DELETE RESTRICT,
  job_type text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  query text,
  input_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_count integer NOT NULL DEFAULT 0,
  error_message text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_import_jobs_type_check CHECK (job_type IN (
    'search', 'url_import', 'image_search', 'detail_fetch', 'sync'
  )),
  CONSTRAINT supplier_import_jobs_status_check CHECK (status IN (
    'queued', 'running', 'completed', 'failed', 'skipped_pending_approval'
  )),
  CONSTRAINT supplier_import_jobs_result_count_nonnegative CHECK (result_count >= 0),
  CONSTRAINT supplier_import_jobs_input_object CHECK (jsonb_typeof(input_payload) = 'object')
);

CREATE INDEX supplier_import_jobs_provider_created_idx
  ON public.supplier_import_jobs(provider_key, created_at DESC);

CREATE TABLE public.supplier_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL REFERENCES public.supplier_integrations(provider_key) ON DELETE RESTRICT,
  run_type text NOT NULL,
  status text NOT NULL DEFAULT 'running',
  items_checked integer NOT NULL DEFAULT 0,
  items_updated integer NOT NULL DEFAULT 0,
  items_flagged integer NOT NULL DEFAULT 0,
  error_message text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  triggered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT supplier_sync_runs_type_check CHECK (run_type IN (
    'product_details', 'price', 'variants', 'stock_status', 'supplier_status', 'discontinuation', 'manual'
  )),
  CONSTRAINT supplier_sync_runs_status_check CHECK (status IN (
    'running', 'completed', 'failed', 'skipped_pending_approval'
  )),
  CONSTRAINT supplier_sync_runs_counts_nonnegative CHECK (
    items_checked >= 0 AND items_updated >= 0 AND items_flagged >= 0
  ),
  CONSTRAINT supplier_sync_runs_details_object CHECK (jsonb_typeof(details) = 'object')
);

CREATE INDEX supplier_sync_runs_provider_started_idx
  ON public.supplier_sync_runs(provider_key, started_at DESC);

-- Seed honest, pending-approval connector registrations. No credentials or
-- unapproved endpoints are stored here; env var names are server-only slots.
INSERT INTO public.supplier_integrations (
  provider_key, display_name, status, environment, credential_env_vars,
  documentation_url, connection_health, notes
)
VALUES
  (
    '1688',
    '1688.com — Official Cross-Border API',
    'pending_approval',
    'production',
    '["TY_1688_CLIENT_ID","TY_1688_CLIENT_SECRET","TY_1688_ACCESS_TOKEN"]'::jsonb,
    'https://open.1688.com',
    'pending_approval',
    'Requires business registration, approved developer account, partner authorization and per-API permission approval. Live API calls stay disabled until approval is granted and documented endpoints are configured. Manual URL import fallback is available.'
  ),
  (
    'pinduoduo',
    'Pinduoduo — Affiliate & Merchant APIs',
    'pending_approval',
    'production',
    '["TY_PINDUODUO_CLIENT_ID","TY_PINDUODUO_CLIENT_SECRET","TY_PINDUODUO_AFFILIATE_TOKEN"]'::jsonb,
    'https://open.pinduoduo.com',
    'pending_approval',
    'DuoDuo Jinbao affiliate discovery is not wholesale purchasing access. Merchant store APIs are only for merchant-authorized stores. No approved sourcing/procurement capability is assumed. Manual URL import fallback is available.'
  ),
  (
    'alibaba',
    'Alibaba.com — Future Connector',
    'pending_approval',
    'production',
    '["TY_ALIBABA_CLIENT_ID","TY_ALIBABA_CLIENT_SECRET"]'::jsonb,
    null,
    'pending_approval',
    'Reserved future connector. No API access has been requested or approved. Manual URL import fallback is available.'
  )
ON CONFLICT (provider_key) DO NOTHING;

INSERT INTO public.supplier_capabilities (provider_key, capability, status, required_permission, notes)
VALUES
  ('1688', 'manual_url_import', 'available', NULL, 'Secure manual URL/manual data staging fallback while official API approval is pending.'),
  ('1688', 'search_products', 'pending_approval', '1688 keyword product search permission', 'Official 1688 cross-border keyword search.'),
  ('1688', 'search_by_url', 'pending_approval', '1688 product detail/URL lookup permission', 'Resolve a supported 1688 offer URL through official API.'),
  ('1688', 'search_by_image', 'pending_approval', '1688 image search permission', 'Official image-based product search.'),
  ('1688', 'product_details', 'pending_approval', '1688 product detail permission', 'Official product detail retrieval.'),
  ('1688', 'supplier_store_info', 'pending_approval', '1688 supplier/store permission', 'Official supplier and store information.'),
  ('1688', 'variants', 'pending_approval', '1688 SKU permission', 'Official SKU and variant retrieval.'),
  ('1688', 'pricing_tiers', 'pending_approval', '1688 pricing permission', 'Official tiered pricing retrieval.'),
  ('1688', 'moq', 'pending_approval', '1688 product detail permission', 'Official MOQ retrieval.'),
  ('1688', 'availability', 'pending_approval', '1688 inventory permission', 'Supplier availability is advisory and never TY-held stock.'),
  ('1688', 'product_updates', 'pending_approval', '1688 product update permission', 'Official product update retrieval.'),
  ('1688', 'status_sync', 'pending_approval', '1688 product status permission', 'Official product status synchronization.'),
  ('1688', 'translation', 'pending_approval', '1688 approved translation permission', 'Official product translation capability, if approved for the account.'),
  ('1688', 'cross_border_listing', 'pending_approval', '1688 cross-border listing permission', 'Approved cross-border listing functions.'),
  ('1688', 'orders', 'pending_approval', '1688 order permission', 'Supported order functions if approved.'),
  ('1688', 'logistics', 'pending_approval', '1688 logistics permission', 'Supported logistics functions if approved.'),
  ('pinduoduo', 'manual_url_import', 'available', NULL, 'Secure manual URL/manual data staging fallback.'),
  ('pinduoduo', 'affiliate_product_discovery', 'pending_approval', 'DuoDuo Jinbao affiliate credentials', 'Affiliate discovery only; never treated as wholesale purchasing access.'),
  ('pinduoduo', 'product_details', 'pending_approval', 'DuoDuo Jinbao affiliate credentials', 'Affiliate product data only where authorized.'),
  ('pinduoduo', 'variants', 'pending_approval', 'DuoDuo Jinbao affiliate credentials', 'Affiliate variant data only where authorized.'),
  ('pinduoduo', 'availability', 'pending_approval', 'DuoDuo Jinbao affiliate credentials', 'Affiliate availability data only where authorized.'),
  ('pinduoduo', 'product_updates', 'pending_approval', 'DuoDuo Jinbao affiliate credentials', 'Affiliate product update data only where authorized.'),
  ('pinduoduo', 'supplier_store_info', 'restricted', 'Merchant-authorized store API', 'Only for merchant-authorized stores. Not a general supplier directory.'),
  ('pinduoduo', 'orders', 'restricted', 'Merchant-authorized store API', 'Merchant store management only; no sourcing procurement assumed.'),
  ('pinduoduo', 'logistics', 'restricted', 'Merchant-authorized store API', 'Merchant store management only; no sourcing logistics assumed.'),
  ('pinduoduo', 'search_by_url', 'not_supported', NULL, 'No approved public URL lookup capability.'),
  ('pinduoduo', 'search_by_image', 'not_supported', NULL, 'No approved public image search capability.'),
  ('pinduoduo', 'pricing_tiers', 'not_supported', NULL, 'Affiliate data is not wholesale tiered pricing.'),
  ('pinduoduo', 'moq', 'not_supported', NULL, 'Affiliate data does not establish wholesale MOQ.'),
  ('pinduoduo', 'status_sync', 'restricted', 'Merchant-authorized store API', 'No approved sourcing status sync.'),
  ('pinduoduo', 'translation', 'not_supported', NULL, 'Not approved.'),
  ('pinduoduo', 'cross_border_listing', 'not_supported', NULL, 'Not approved.'),
  ('pinduoduo', 'sourcing_procurement', 'not_supported', NULL, 'No approved wholesale sourcing/procurement API; use the secure manual import fallback and sourcing workflow.'),
  ('alibaba', 'manual_url_import', 'available', NULL, 'Future connector; secure manual URL/manual data staging fallback only.'),
  ('alibaba', 'search_products', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'search_by_url', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'search_by_image', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'product_details', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'supplier_store_info', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'variants', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'pricing_tiers', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'moq', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'availability', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'product_updates', 'not_supported', 'Future connector approval', 'No API access requested or approved.'),
  ('alibaba', 'status_sync', 'not_supported', 'Future connector approval', 'No API access requested or approved.')
ON CONFLICT (provider_key, capability) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. Pricing rules, staging sources, variant mappings and price history
-- ----------------------------------------------------------------------------
CREATE TABLE public.pricing_rule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  name text NOT NULL,
  scope text NOT NULL,
  scope_ref text,
  method text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  currency_code char(3) REFERENCES public.currencies(code) ON DELETE RESTRICT,
  minimum_margin_basis_points integer,
  margin_alert_threshold_basis_points integer NOT NULL DEFAULT 1500,
  promotional_discount_basis_points integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  effective_from timestamptz NOT NULL DEFAULT now(),
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pricing_rule_versions_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT pricing_rule_versions_scope_check CHECK (scope IN ('global', 'market', 'category', 'product', 'variant')),
  CONSTRAINT pricing_rule_versions_scope_ref_required CHECK (
    (scope = 'global' AND scope_ref IS NULL) OR (scope <> 'global' AND btrim(COALESCE(scope_ref, '')) <> '')
  ),
  CONSTRAINT pricing_rule_versions_method_check CHECK (method IN (
    'percentage_markup', 'target_gross_margin', 'fixed_fee', 'minimum_profit', 'manual_override'
  )),
  CONSTRAINT pricing_rule_versions_config_object CHECK (jsonb_typeof(config) = 'object'),
  CONSTRAINT pricing_rule_versions_min_margin_range CHECK (
    minimum_margin_basis_points IS NULL OR minimum_margin_basis_points BETWEEN 0 AND 10000
  ),
  CONSTRAINT pricing_rule_versions_alert_threshold_range CHECK (
    margin_alert_threshold_basis_points BETWEEN 0 AND 10000
  ),
  CONSTRAINT pricing_rule_versions_promo_range CHECK (
    promotional_discount_basis_points BETWEEN 0 AND 9000
  )
);

CREATE UNIQUE INDEX pricing_rule_versions_active_scope_idx
  ON public.pricing_rule_versions (scope, COALESCE(scope_ref, ''))
  WHERE is_active;

CREATE INDEX pricing_rule_versions_scope_idx
  ON public.pricing_rule_versions(scope, scope_ref, version DESC);

CREATE TABLE public.supplier_product_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL REFERENCES public.supplier_integrations(provider_key) ON DELETE RESTRICT,
  source_marketplace text NOT NULL,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_store_identifier text NOT NULL,
  supplier_store_name text,
  supplier_product_id text NOT NULL,
  original_url text NOT NULL,
  original_name text NOT NULL,
  translated_name text,
  original_description text,
  edited_description text,
  images jsonb NOT NULL DEFAULT '[]'::jsonb,
  variants jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_sku_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  moq integer NOT NULL DEFAULT 1,
  supplier_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  supplier_unit_price_minor bigint NOT NULL DEFAULT 0,
  supplier_price_tiers jsonb NOT NULL DEFAULT '[]'::jsonb,
  price_retrieved_at timestamptz NOT NULL DEFAULT now(),
  staging_status text NOT NULL DEFAULT 'staged',
  product_status text NOT NULL DEFAULT 'draft',
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  product_type public.product_type NOT NULL DEFAULT 'import_on_demand',
  image_rights_basis text NOT NULL DEFAULT 'pending_verification',
  image_rights_notes text,
  source_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  pricing_preview jsonb NOT NULL DEFAULT '{}'::jsonb,
  import_job_id uuid REFERENCES public.supplier_import_jobs(id) ON DELETE SET NULL,
  imported_product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  approved_at timestamptz,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  published_at timestamptz,
  published_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_product_sources_marketplace_not_blank CHECK (btrim(source_marketplace) <> ''),
  CONSTRAINT supplier_product_sources_store_id_not_blank CHECK (btrim(supplier_store_identifier) <> ''),
  CONSTRAINT supplier_product_sources_product_id_not_blank CHECK (btrim(supplier_product_id) <> ''),
  CONSTRAINT supplier_product_sources_url_https CHECK (original_url ~ '^https://'),
  CONSTRAINT supplier_product_sources_name_not_blank CHECK (btrim(original_name) <> ''),
  CONSTRAINT supplier_product_sources_moq_positive CHECK (moq > 0),
  CONSTRAINT supplier_product_sources_price_nonnegative CHECK (supplier_unit_price_minor >= 0),
  CONSTRAINT supplier_product_sources_staging_status_check CHECK (staging_status IN (
    'staged', 'in_review', 'translated', 'priced', 'approved', 'published', 'rejected', 'archived'
  )),
  CONSTRAINT supplier_product_sources_product_status_check CHECK (product_status IN (
    'draft', 'review', 'approved', 'published', 'archived'
  )),
  CONSTRAINT supplier_product_sources_rights_basis_check CHECK (image_rights_basis IN (
    'supplier_authorized', 'ty_owned', 'pending_verification', 'unknown'
  )),
  CONSTRAINT supplier_product_sources_images_array CHECK (jsonb_typeof(images) = 'array'),
  CONSTRAINT supplier_product_sources_variants_array CHECK (jsonb_typeof(variants) = 'array'),
  CONSTRAINT supplier_product_sources_tiers_array CHECK (jsonb_typeof(supplier_price_tiers) = 'array'),
  CONSTRAINT supplier_product_sources_payload_object CHECK (jsonb_typeof(source_payload) = 'object'),
  CONSTRAINT supplier_product_sources_pricing_preview_object CHECK (jsonb_typeof(pricing_preview) = 'object'),
  CONSTRAINT supplier_product_sources_unique_identity UNIQUE (
    provider_key, supplier_store_identifier, supplier_product_id
  )
);

CREATE INDEX supplier_product_sources_staging_idx
  ON public.supplier_product_sources(staging_status, updated_at DESC);
CREATE INDEX supplier_product_sources_provider_idx
  ON public.supplier_product_sources(provider_key, created_at DESC);

CREATE TRIGGER supplier_product_sources_updated_at
BEFORE UPDATE ON public.supplier_product_sources
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.supplier_variant_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_source_id uuid NOT NULL REFERENCES public.supplier_product_sources(id) ON DELETE CASCADE,
  supplier_sku text NOT NULL,
  supplier_variant_name text NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  supplier_price_minor bigint NOT NULL DEFAULT 0,
  currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  moq integer NOT NULL DEFAULT 1,
  is_available boolean NOT NULL DEFAULT true,
  mapped_variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_variant_sources_sku_not_blank CHECK (btrim(supplier_sku) <> ''),
  CONSTRAINT supplier_variant_sources_name_not_blank CHECK (btrim(supplier_variant_name) <> ''),
  CONSTRAINT supplier_variant_sources_price_nonnegative CHECK (supplier_price_minor >= 0),
  CONSTRAINT supplier_variant_sources_moq_positive CHECK (moq > 0),
  CONSTRAINT supplier_variant_sources_attributes_object CHECK (jsonb_typeof(attributes) = 'object'),
  CONSTRAINT supplier_variant_sources_unique_sku UNIQUE (product_source_id, supplier_sku)
);

CREATE INDEX supplier_variant_sources_mapped_idx
  ON public.supplier_variant_sources(mapped_variant_id);

CREATE TRIGGER supplier_variant_sources_updated_at
BEFORE UPDATE ON public.supplier_variant_sources
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.supplier_price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_source_id uuid NOT NULL REFERENCES public.supplier_product_sources(id) ON DELETE CASCADE,
  supplier_variant_source_id uuid REFERENCES public.supplier_variant_sources(id) ON DELETE SET NULL,
  supplier_sku text,
  unit_price_minor bigint NOT NULL,
  currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  moq integer,
  is_available boolean,
  source text NOT NULL,
  changed boolean NOT NULL DEFAULT false,
  observed_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT supplier_price_history_price_nonnegative CHECK (unit_price_minor >= 0),
  CONSTRAINT supplier_price_history_source_not_blank CHECK (btrim(source) <> '')
);

CREATE INDEX supplier_price_history_source_idx
  ON public.supplier_price_history(product_source_id, observed_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Private landed-cost calculations and product price snapshot fields
-- ----------------------------------------------------------------------------
CREATE TABLE public.product_cost_calculations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cost_version bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  product_source_id uuid REFERENCES public.supplier_product_sources(id) ON DELETE SET NULL,
  supplier_variant_source_id uuid REFERENCES public.supplier_variant_sources(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  reporting_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 1,
  supplier_unit_price_minor bigint NOT NULL,
  supplier_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  supplier_fx_rate_to_reporting numeric(20,10) NOT NULL,
  supplier_fx_source text NOT NULL,
  supplier_fx_effective_at timestamptz,
  buffer_basis_points integer NOT NULL DEFAULT 0,
  input_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_landed_cost_minor bigint NOT NULL,
  pricing_rule_version_id uuid REFERENCES public.pricing_rule_versions(id) ON DELETE SET NULL,
  calculated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  calculated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_cost_calculations_quantity_positive CHECK (quantity > 0),
  CONSTRAINT product_cost_calculations_price_nonnegative CHECK (supplier_unit_price_minor >= 0),
  CONSTRAINT product_cost_calculations_fx_positive CHECK (supplier_fx_rate_to_reporting > 0),
  CONSTRAINT product_cost_calculations_fx_source_not_blank CHECK (btrim(supplier_fx_source) <> ''),
  CONSTRAINT product_cost_calculations_buffer_range CHECK (buffer_basis_points BETWEEN 0 AND 5000),
  CONSTRAINT product_cost_calculations_landed_nonnegative CHECK (total_landed_cost_minor >= 0),
  CONSTRAINT product_cost_calculations_input_object CHECK (jsonb_typeof(input_snapshot) = 'object'),
  CONSTRAINT product_cost_calculations_breakdown_object CHECK (jsonb_typeof(breakdown) = 'object')
);

CREATE INDEX product_cost_calculations_source_idx
  ON public.product_cost_calculations(product_source_id, calculated_at DESC);

ALTER TABLE public.market_product_prices
  ADD COLUMN IF NOT EXISTS source_cost_calculation_id uuid REFERENCES public.product_cost_calculations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pricing_rule_version_id uuid REFERENCES public.pricing_rule_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reporting_currency_code char(3) REFERENCES public.currencies(code) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS exchange_rate numeric(20,10),
  ADD COLUMN IF NOT EXISTS exchange_rate_source text,
  ADD COLUMN IF NOT EXISTS exchange_rate_effective_at timestamptz,
  ADD COLUMN IF NOT EXISTS price_calculated_at timestamptz,
  ADD COLUMN IF NOT EXISTS margin_basis_points_at_approval integer,
  ADD COLUMN IF NOT EXISTS priced_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 7. Margin protection alerts and order pricing snapshots
-- ----------------------------------------------------------------------------
CREATE TABLE public.pricing_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_source_id uuid REFERENCES public.supplier_product_sources(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  market_id uuid REFERENCES public.markets(id) ON DELETE SET NULL,
  currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  current_price_minor bigint,
  estimated_landed_cost_minor bigint,
  estimated_price_minor bigint,
  margin_basis_points integer NOT NULL,
  threshold_basis_points integer NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  acknowledged_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  acknowledged_at timestamptz,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pricing_alerts_status_check CHECK (status IN ('open', 'acknowledged', 'resolved', 'dismissed')),
  CONSTRAINT pricing_alerts_reason_not_blank CHECK (btrim(reason) <> ''),
  CONSTRAINT pricing_alerts_amounts_nonnegative CHECK (
    (current_price_minor IS NULL OR current_price_minor >= 0)
    AND (estimated_landed_cost_minor IS NULL OR estimated_landed_cost_minor >= 0)
    AND (estimated_price_minor IS NULL OR estimated_price_minor >= 0)
  )
);

CREATE INDEX pricing_alerts_status_idx
  ON public.pricing_alerts(status, created_at DESC);

CREATE TABLE public.order_pricing_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  market_id uuid REFERENCES public.markets(id) ON DELETE SET NULL,
  order_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  payment_currency_code char(3) NOT NULL REFERENCES public.currencies(code) ON DELETE RESTRICT,
  payment_provider_code text,
  settlement_currency_code char(3) REFERENCES public.currencies(code) ON DELETE RESTRICT,
  exchange_rate numeric(20,10),
  exchange_rate_source text,
  fx_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  items_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_pricing_snapshots_fx_positive CHECK (exchange_rate IS NULL OR exchange_rate > 0),
  CONSTRAINT order_pricing_snapshots_fx_object CHECK (jsonb_typeof(fx_snapshot) = 'object'),
  CONSTRAINT order_pricing_snapshots_items_array CHECK (jsonb_typeof(items_snapshot) = 'array')
);

-- Customer country/market preference (advisory convenience, address remains
-- authoritative at checkout; no IP geolocation is stored here).
ALTER TABLE public.customer_profiles
  ADD COLUMN IF NOT EXISTS preferred_market_id uuid REFERENCES public.markets(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 8. RLS POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.currency_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_product_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_variant_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_cost_calculations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_pricing_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff read currency metadata" ON public.currency_metadata
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));
CREATE POLICY "Finance manage currency metadata" ON public.currency_metadata
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]));

CREATE POLICY "Staff read market exchange rates" ON public.market_exchange_rates
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Finance manage market exchange rates" ON public.market_exchange_rates
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]));

CREATE POLICY "Staff read supplier integrations" ON public.supplier_integrations
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Sourcing admins manage supplier integrations" ON public.supplier_integrations
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Staff read supplier capabilities" ON public.supplier_capabilities
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Sourcing admins manage supplier capabilities" ON public.supplier_capabilities
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Staff read supplier import jobs" ON public.supplier_import_jobs
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Sourcing admins manage supplier import jobs" ON public.supplier_import_jobs
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Staff read supplier sync runs" ON public.supplier_sync_runs
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Sourcing admins manage supplier sync runs" ON public.supplier_sync_runs
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Staff read supplier product sources" ON public.supplier_product_sources
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Catalog and sourcing manage supplier product sources" ON public.supplier_product_sources
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Staff read supplier variant sources" ON public.supplier_variant_sources
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Catalog and sourcing manage supplier variant sources" ON public.supplier_variant_sources
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Staff read supplier price history" ON public.supplier_price_history
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Catalog and sourcing append supplier price history" ON public.supplier_price_history
  FOR INSERT TO authenticated
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Staff read pricing rule versions" ON public.pricing_rule_versions
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Finance and catalog manage pricing rule versions" ON public.pricing_rule_versions
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'finance_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'finance_officer']::public.user_role[]));

CREATE POLICY "Staff read product cost calculations" ON public.product_cost_calculations
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Catalog and finance append product cost calculations" ON public.product_cost_calculations
  FOR INSERT TO authenticated
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));

CREATE POLICY "Staff read pricing alerts" ON public.pricing_alerts
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer']::public.user_role[]));
CREATE POLICY "Finance and catalog manage pricing alerts" ON public.pricing_alerts
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'finance_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'finance_officer']::public.user_role[]));

CREATE POLICY "Staff read order pricing snapshots" ON public.order_pricing_snapshots
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

-- ----------------------------------------------------------------------------
-- 9. LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.currency_metadata,
  public.market_exchange_rates,
  public.supplier_integrations,
  public.supplier_capabilities,
  public.supplier_import_jobs,
  public.supplier_sync_runs,
  public.supplier_product_sources,
  public.supplier_variant_sources,
  public.supplier_price_history,
  public.pricing_rule_versions,
  public.product_cost_calculations,
  public.pricing_alerts,
  public.order_pricing_snapshots
FROM anon, authenticated;

GRANT SELECT ON TABLE
  public.currency_metadata,
  public.market_exchange_rates,
  public.supplier_integrations,
  public.supplier_capabilities,
  public.supplier_import_jobs,
  public.supplier_sync_runs,
  public.supplier_product_sources,
  public.supplier_variant_sources,
  public.supplier_price_history,
  public.pricing_rule_versions,
  public.product_cost_calculations,
  public.pricing_alerts,
  public.order_pricing_snapshots
TO authenticated;

GRANT INSERT, UPDATE ON TABLE
  public.currency_metadata,
  public.market_exchange_rates,
  public.supplier_integrations,
  public.supplier_capabilities,
  public.supplier_import_jobs,
  public.supplier_sync_runs,
  public.supplier_product_sources,
  public.supplier_variant_sources,
  public.pricing_rule_versions,
  public.pricing_alerts
TO authenticated;

GRANT INSERT ON TABLE
  public.supplier_price_history,
  public.product_cost_calculations
TO authenticated;

GRANT ALL ON TABLE
  public.currency_metadata,
  public.market_exchange_rates,
  public.supplier_integrations,
  public.supplier_capabilities,
  public.supplier_import_jobs,
  public.supplier_sync_runs,
  public.supplier_product_sources,
  public.supplier_variant_sources,
  public.supplier_price_history,
  public.pricing_rule_versions,
  public.product_cost_calculations,
  public.pricing_alerts,
  public.order_pricing_snapshots
TO service_role;

-- ----------------------------------------------------------------------------
-- 10. Fx provider policy registry (approved FX data providers only)
-- ----------------------------------------------------------------------------
INSERT INTO public.business_settings (key, value, description, is_public)
VALUES (
  'fx.providers',
  '{"manual": {"status": "available", "notes": "Manual rate entry with source and timestamp."}, "approved_fx_provider": {"status": "not_configured", "notes": "No external FX data provider credentials are configured on this deployment. Only manual rates may be recorded."}}'::jsonb,
  'Approved FX data provider policy. Manual rates are available; external provider sync requires approved credentials.',
  false
)
ON CONFLICT (key) DO NOTHING;
