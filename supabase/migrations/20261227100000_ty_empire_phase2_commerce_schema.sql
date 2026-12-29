BEGIN;

-- ============================================================================
-- TY COSMETICS & BEAUTY EMPIRE — PHASE 2 COMMERCE & IMPORTATION SCHEMA
-- Adds: profiles hardening, addresses, notifications, catalog extensions,
-- carts, inventory reservations, confidential suppliers, sourcing requests,
-- customer-facing quotations + isolated internal costs, hybrid orders,
-- fulfilments, payments, webhook idempotency, refunds, shipments,
-- business settings, newsletter subscribers, and append-only audit logs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ENUMS
-- ----------------------------------------------------------------------------

CREATE TYPE public.account_status AS ENUM (
  'active',
  'suspended',
  'deactivated'
);

CREATE TYPE public.product_type AS ENUM (
  'ready_stock',
  'import_on_demand'
);

CREATE TYPE public.attribute_display_type AS ENUM (
  'text',
  'swatch',
  'select'
);

CREATE TYPE public.cart_status AS ENUM (
  'active',
  'converted',
  'abandoned'
);

CREATE TYPE public.reservation_status AS ENUM (
  'active',
  'consumed',
  'released',
  'expired'
);

CREATE TYPE public.sourcing_request_status AS ENUM (
  'submitted',
  'under_review',
  'researching',
  'quotation_ready',
  'awaiting_customer',
  'accepted',
  'rejected',
  'cancelled',
  'procurement',
  'in_transit',
  'delivered',
  'completed'
);

CREATE TYPE public.quotation_status AS ENUM (
  'draft',
  'sent',
  'accepted',
  'rejected',
  'expired',
  'superseded',
  'cancelled'
);

CREATE TYPE public.order_type AS ENUM (
  'ready_stock',
  'import_on_demand',
  'hybrid'
);

CREATE TYPE public.order_status AS ENUM (
  'pending_payment',
  'confirmed',
  'partially_paid',
  'processing',
  'partially_fulfilled',
  'shipped',
  'delivered',
  'completed',
  'cancelled',
  'refunded'
);

CREATE TYPE public.payment_status AS ENUM (
  'unpaid',
  'deposit_paid',
  'partially_paid',
  'paid',
  'partially_refunded',
  'refunded'
);

CREATE TYPE public.fulfilment_status AS ENUM (
  'pending',
  'preparing',
  'ready_for_dispatch',
  'procurement',
  'in_transit',
  'customs',
  'arrived_nigeria',
  'out_for_delivery',
  'delivered',
  'cancelled'
);

CREATE TYPE public.payment_provider AS ENUM (
  'paystack',
  'bank_transfer',
  'manual_adjustment'
);

CREATE TYPE public.payment_type AS ENUM (
  'full',
  'deposit',
  'balance'
);

CREATE TYPE public.transaction_status AS ENUM (
  'pending',
  'processing',
  'succeeded',
  'failed',
  'reversed',
  'abandoned'
);

CREATE TYPE public.refund_status AS ENUM (
  'requested',
  'approved',
  'rejected',
  'processing',
  'processed',
  'failed'
);

CREATE TYPE public.shipment_status AS ENUM (
  'preparing',
  'supplier_dispatched',
  'in_transit',
  'customs_processing',
  'arrived_nigeria',
  'out_for_delivery',
  'delivered',
  'delayed',
  'returned'
);

CREATE TYPE public.notification_channel AS ENUM (
  'in_app',
  'email',
  'whatsapp'
);

-- ----------------------------------------------------------------------------
-- 2. SEQUENCES & HUMAN-READABLE NUMBER GENERATORS
-- ----------------------------------------------------------------------------

CREATE SEQUENCE public.sourcing_request_number_seq START 1;
CREATE SEQUENCE public.quotation_number_seq START 1;
CREATE SEQUENCE public.order_number_seq START 1;
CREATE SEQUENCE public.shipment_number_seq START 1;

CREATE FUNCTION public.next_sourcing_request_number()
RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'SREQ-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' ||
    lpad(nextval('public.sourcing_request_number_seq')::text, 4, '0');
$$;

CREATE FUNCTION public.next_quotation_number()
RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'QT-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' ||
    lpad(nextval('public.quotation_number_seq')::text, 4, '0');
$$;

CREATE FUNCTION public.next_order_number()
RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'TYE-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' ||
    lpad(nextval('public.order_number_seq')::text, 4, '0');
$$;

CREATE FUNCTION public.next_shipment_number()
RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'SHP-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' ||
    lpad(nextval('public.shipment_number_seq')::text, 4, '0');
$$;

-- ----------------------------------------------------------------------------
-- 3. CUSTOMER PROFILES HARDENING (fix phone regex + add required fields)
-- ----------------------------------------------------------------------------

ALTER TABLE public.customer_profiles
  DROP CONSTRAINT IF EXISTS customer_profiles_phone_check;

ALTER TABLE public.customer_profiles
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS last_name text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS account_status public.account_status NOT NULL DEFAULT 'active';

ALTER TABLE public.customer_profiles
  ADD CONSTRAINT customer_profiles_phone_check
    CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$');

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.customer_profiles(id, email, first_name, last_name, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'first_name'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'last_name'), ''),
    NULLIF(
      btrim(
        concat_ws(
          ' ',
          NEW.raw_user_meta_data ->> 'first_name',
          NEW.raw_user_meta_data ->> 'last_name'
        )
      ),
      ''
    )
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles(user_id, role)
  VALUES (NEW.id, 'customer'::public.user_role)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Prevent customers from modifying account_status directly on customer_profiles
CREATE FUNCTION public.protect_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.account_status IS DISTINCT FROM OLD.account_status
     AND NOT public.has_user_role(ARRAY['super_admin']::public.user_role[])
     AND current_setting('role', true) <> 'service_role'
  THEN
    RAISE EXCEPTION 'Only super administrators can modify account status';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER customer_profiles_protect_privileged
BEFORE UPDATE ON public.customer_profiles
FOR EACH ROW
EXECUTE FUNCTION public.protect_profile_privileged_columns();

-- ----------------------------------------------------------------------------
-- 4. ADDRESSES & NOTIFICATIONS
-- ----------------------------------------------------------------------------

CREATE TABLE public.addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text,
  recipient_name text NOT NULL,
  phone text NOT NULL,
  street_line_1 text NOT NULL,
  street_line_2 text,
  landmark text,
  city text NOT NULL,
  lga text,
  state text NOT NULL,
  postal_code text,
  country_code char(2) NOT NULL DEFAULT 'NG',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT addresses_recipient_not_blank CHECK (btrim(recipient_name) <> ''),
  CONSTRAINT addresses_street_not_blank CHECK (btrim(street_line_1) <> ''),
  CONSTRAINT addresses_city_not_blank CHECK (btrim(city) <> ''),
  CONSTRAINT addresses_state_not_blank CHECK (btrim(state) <> ''),
  CONSTRAINT addresses_phone_check CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT addresses_country_code_format CHECK (country_code ~ '^[A-Z]{2}$')
);

CREATE INDEX addresses_user_id_idx ON public.addresses(user_id);
CREATE UNIQUE INDEX addresses_one_default_per_user_idx
  ON public.addresses(user_id)
  WHERE is_default;

CREATE TRIGGER addresses_updated_at
BEFORE UPDATE ON public.addresses
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel public.notification_channel NOT NULL DEFAULT 'in_app',
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text UNIQUE,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_type_not_blank CHECK (btrim(type) <> ''),
  CONSTRAINT notifications_title_not_blank CHECK (btrim(title) <> ''),
  CONSTRAINT notifications_metadata_object CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX notifications_user_unread_idx
  ON public.notifications(user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. CATALOGUE EXTENSIONS
-- ----------------------------------------------------------------------------

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS seo_title text,
  ADD COLUMN IF NOT EXISTS seo_description text;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sku text,
  ADD COLUMN IF NOT EXISTS brand text,
  ADD COLUMN IF NOT EXISTS short_description text,
  ADD COLUMN IF NOT EXISTS product_type public.product_type NOT NULL DEFAULT 'ready_stock',
  ADD COLUMN IF NOT EXISTS estimated_lead_days_min integer,
  ADD COLUMN IF NOT EXISTS estimated_lead_days_max integer,
  ADD COLUMN IF NOT EXISTS seo_title text,
  ADD COLUMN IF NOT EXISTS seo_description text;

ALTER TABLE public.products
  ADD CONSTRAINT products_lead_days_valid
    CHECK (
      (estimated_lead_days_min IS NULL OR estimated_lead_days_min >= 0)
      AND (estimated_lead_days_max IS NULL OR estimated_lead_days_max >= 0)
      AND (
        estimated_lead_days_min IS NULL
        OR estimated_lead_days_max IS NULL
        OR estimated_lead_days_max >= estimated_lead_days_min
      )
    );

CREATE UNIQUE INDEX products_sku_unique_idx
  ON public.products(sku)
  WHERE sku IS NOT NULL;
CREATE INDEX products_type_status_idx
  ON public.products(product_type, status);
CREATE INDEX products_featured_status_idx
  ON public.products(is_featured, status)
  WHERE is_featured;

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS weight_grams integer,
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

ALTER TABLE public.product_variants
  ADD CONSTRAINT product_variants_weight_nonnegative
    CHECK (weight_grams IS NULL OR weight_grams >= 0),
  ADD CONSTRAINT product_variants_sort_order_nonnegative
    CHECK (sort_order >= 0);

CREATE TABLE public.product_attributes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  display_type public.attribute_display_type NOT NULL DEFAULT 'text',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_attributes_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT product_attributes_slug_format CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

CREATE TRIGGER product_attributes_updated_at
BEFORE UPDATE ON public.product_attributes
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  storage_path text,
  url text NOT NULL,
  alt_text text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_images_url_not_blank CHECK (btrim(url) <> ''),
  CONSTRAINT product_images_sort_order_nonnegative CHECK (sort_order >= 0)
);

CREATE INDEX product_images_product_sort_idx
  ON public.product_images(product_id, sort_order);
CREATE UNIQUE INDEX product_images_one_primary_per_product_idx
  ON public.product_images(product_id)
  WHERE is_primary;

-- ----------------------------------------------------------------------------
-- 6. INVENTORY RESERVATIONS
-- ----------------------------------------------------------------------------

CREATE TABLE public.inventory_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  quantity integer NOT NULL,
  status public.reservation_status NOT NULL DEFAULT 'active',
  reference_type text NOT NULL,
  reference_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_reservations_qty_positive CHECK (quantity > 0),
  CONSTRAINT inventory_reservations_ref_not_blank CHECK (btrim(reference_type) <> '')
);

CREATE INDEX inventory_reservations_variant_status_idx
  ON public.inventory_reservations(variant_id, status);
CREATE INDEX inventory_reservations_expires_active_idx
  ON public.inventory_reservations(expires_at)
  WHERE status = 'active';
CREATE INDEX inventory_reservations_reference_idx
  ON public.inventory_reservations(reference_type, reference_id);

CREATE TRIGGER inventory_reservations_updated_at
BEFORE UPDATE ON public.inventory_reservations
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- Atomic stock reservation: prevents concurrent overselling and blocks import-only products
CREATE FUNCTION public.reserve_inventory_item(
  p_variant_id uuid,
  p_quantity integer,
  p_reference_type text,
  p_reference_id uuid,
  p_ttl_minutes integer DEFAULT 30
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_product_type public.product_type;
  v_available integer;
  v_reservation_id uuid;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Reservation quantity must be positive';
  END IF;

  IF p_ttl_minutes IS NULL OR p_ttl_minutes < 1 OR p_ttl_minutes > 1440 THEN
    RAISE EXCEPTION 'Reservation TTL must be between 1 and 1440 minutes';
  END IF;

  SELECT p.product_type
  INTO v_product_type
  FROM public.product_variants AS pv
  INNER JOIN public.products AS p ON p.id = pv.product_id
  WHERE pv.id = p_variant_id AND pv.is_active AND p.status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant % is not active or does not exist', p_variant_id;
  END IF;

  IF v_product_type = 'import_on_demand' THEN
    RAISE EXCEPTION 'Import-on-demand products cannot reserve local warehouse inventory';
  END IF;

  SELECT i.quantity_on_hand - i.reserved_quantity
  INTO v_available
  FROM public.inventory AS i
  WHERE i.variant_id = p_variant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No inventory record exists for variant %', p_variant_id;
  END IF;

  IF v_available < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock for variant %: requested %, available %',
      p_variant_id, p_quantity, v_available;
  END IF;

  INSERT INTO public.inventory_movements(
    variant_id,
    movement_type,
    quantity_delta,
    reserved_delta,
    reference_type,
    reference_id,
    note,
    created_by
  )
  VALUES (
    p_variant_id,
    'reservation',
    0,
    p_quantity,
    p_reference_type,
    p_reference_id,
    'Atomic checkout reservation',
    auth.uid()
  );

  INSERT INTO public.inventory_reservations(
    variant_id,
    quantity,
    status,
    reference_type,
    reference_id,
    expires_at,
    created_by
  )
  VALUES (
    p_variant_id,
    p_quantity,
    'active',
    p_reference_type,
    p_reference_id,
    now() + make_interval(mins => p_ttl_minutes),
    auth.uid()
  )
  RETURNING id INTO v_reservation_id;

  RETURN v_reservation_id;
END;
$$;

CREATE FUNCTION public.release_expired_reservations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec record;
  v_count integer := 0;
BEGIN
  FOR v_rec IN
    SELECT id, variant_id, quantity, reference_type, reference_id
    FROM public.inventory_reservations
    WHERE status = 'active' AND expires_at <= now()
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.inventory_reservations
    SET status = 'expired'
    WHERE id = v_rec.id;

    INSERT INTO public.inventory_movements(
      variant_id,
      movement_type,
      quantity_delta,
      reserved_delta,
      reference_type,
      reference_id,
      note
    )
    VALUES (
      v_rec.variant_id,
      'release',
      0,
      -v_rec.quantity,
      v_rec.reference_type,
      v_rec.reference_id,
      'Expired reservation released automatically'
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. CARTS
-- ----------------------------------------------------------------------------

CREATE TABLE public.carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  session_key text UNIQUE,
  status public.cart_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT carts_owner_present CHECK (user_id IS NOT NULL OR session_key IS NOT NULL)
);

CREATE TRIGGER carts_updated_at
BEFORE UPDATE ON public.carts
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id uuid NOT NULL REFERENCES public.carts(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  quantity integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cart_id, variant_id),
  CONSTRAINT cart_items_quantity_positive CHECK (quantity > 0 AND quantity <= 99)
);

CREATE INDEX cart_items_cart_id_idx ON public.cart_items(cart_id);

CREATE TRIGGER cart_items_updated_at
BEFORE UPDATE ON public.cart_items
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. SUPPLIERS (STRICTLY CONFIDENTIAL — NO CUSTOMER ACCESS)
-- ----------------------------------------------------------------------------

CREATE TABLE public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  country_code char(2) NOT NULL,
  contact_name text,
  email text,
  phone text,
  website_url text,
  marketplace text,
  currency_code char(3) NOT NULL DEFAULT 'USD',
  lead_time_days integer,
  internal_notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT suppliers_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT suppliers_country_format CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT suppliers_currency_format CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT suppliers_lead_time_nonnegative CHECK (lead_time_days IS NULL OR lead_time_days >= 0)
);

CREATE INDEX suppliers_active_country_idx ON public.suppliers(is_active, country_code);

CREATE TRIGGER suppliers_updated_at
BEFORE UPDATE ON public.suppliers
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.supplier_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  supplier_sku text,
  supplier_url text,
  unit_cost_minor bigint NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'USD',
  moq integer NOT NULL DEFAULT 1,
  internal_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_products_cost_nonnegative CHECK (unit_cost_minor >= 0),
  CONSTRAINT supplier_products_currency_format CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT supplier_products_moq_positive CHECK (moq > 0)
);

CREATE INDEX supplier_products_supplier_idx ON public.supplier_products(supplier_id);
CREATE INDEX supplier_products_product_idx ON public.supplier_products(product_id);

CREATE TRIGGER supplier_products_updated_at
BEFORE UPDATE ON public.supplier_products
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. SOURCING REQUESTS
-- ----------------------------------------------------------------------------

CREATE TABLE public.sourcing_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number text NOT NULL UNIQUE DEFAULT public.next_sourcing_request_number(),
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_name text NOT NULL,
  description text NOT NULL,
  product_url text,
  supplier_marketplace text,
  source_country text,
  quantity integer NOT NULL DEFAULT 1,
  preferred_variant text,
  customer_budget_kobo bigint,
  additional_instructions text,
  status public.sourcing_request_status NOT NULL DEFAULT 'submitted',
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sourcing_requests_name_not_blank CHECK (btrim(product_name) <> ''),
  CONSTRAINT sourcing_requests_desc_not_blank CHECK (btrim(description) <> ''),
  CONSTRAINT sourcing_requests_qty_positive CHECK (quantity > 0),
  CONSTRAINT sourcing_requests_budget_nonnegative CHECK (
    customer_budget_kobo IS NULL OR customer_budget_kobo >= 0
  )
);

CREATE INDEX sourcing_requests_customer_idx
  ON public.sourcing_requests(customer_id, created_at DESC);
CREATE INDEX sourcing_requests_status_idx
  ON public.sourcing_requests(status, created_at DESC);
CREATE INDEX sourcing_requests_assigned_idx
  ON public.sourcing_requests(assigned_to);

CREATE TRIGGER sourcing_requests_updated_at
BEFORE UPDATE ON public.sourcing_requests
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.sourcing_request_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sourcing_request_id uuid NOT NULL REFERENCES public.sourcing_requests(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sourcing_request_images_size_valid CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  CONSTRAINT sourcing_request_images_mime_valid CHECK (
    mime_type IN ('image/jpeg', 'image/png', 'image/webp')
  )
);

CREATE INDEX sourcing_request_images_req_idx
  ON public.sourcing_request_images(sourcing_request_id);

CREATE TABLE public.sourcing_request_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sourcing_request_id uuid NOT NULL REFERENCES public.sourcing_requests(id) ON DELETE CASCADE,
  from_status public.sourcing_request_status,
  to_status public.sourcing_request_status NOT NULL,
  note text,
  is_customer_visible boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sourcing_request_events_req_created_idx
  ON public.sourcing_request_events(sourcing_request_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 10. QUOTATIONS (CUSTOMER-FACING) & ISOLATED INTERNAL COSTS
-- ----------------------------------------------------------------------------

CREATE TABLE public.quotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_number text NOT NULL UNIQUE DEFAULT public.next_quotation_number(),
  sourcing_request_id uuid NOT NULL REFERENCES public.sourcing_requests(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  version integer NOT NULL DEFAULT 1,
  status public.quotation_status NOT NULL DEFAULT 'draft',
  currency_code char(3) NOT NULL DEFAULT 'NGN',
  subtotal_kobo bigint NOT NULL DEFAULT 0,
  shipping_kobo bigint NOT NULL DEFAULT 0,
  insurance_kobo bigint NOT NULL DEFAULT 0,
  duties_taxes_kobo bigint NOT NULL DEFAULT 0,
  handling_fee_kobo bigint NOT NULL DEFAULT 0,
  service_charge_kobo bigint NOT NULL DEFAULT 0,
  local_delivery_kobo bigint NOT NULL DEFAULT 0,
  total_kobo bigint NOT NULL,
  deposit_basis_points integer NOT NULL DEFAULT 10000,
  deposit_required_kobo bigint NOT NULL,
  estimated_delivery_min_days integer,
  estimated_delivery_max_days integer,
  valid_until timestamptz NOT NULL,
  customer_notes text,
  sent_at timestamptz,
  accepted_at timestamptz,
  rejected_at timestamptz,
  rejection_reason text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sourcing_request_id, version),
  CONSTRAINT quotations_currency_format CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT quotations_version_positive CHECK (version > 0),
  CONSTRAINT quotations_amounts_nonnegative CHECK (
    subtotal_kobo >= 0
    AND shipping_kobo >= 0
    AND insurance_kobo >= 0
    AND duties_taxes_kobo >= 0
    AND handling_fee_kobo >= 0
    AND service_charge_kobo >= 0
    AND local_delivery_kobo >= 0
    AND total_kobo >= 0
    AND deposit_required_kobo >= 0
    AND deposit_required_kobo <= total_kobo
  ),
  CONSTRAINT quotations_deposit_bp_valid CHECK (
    deposit_basis_points >= 0 AND deposit_basis_points <= 10000
  )
);

CREATE INDEX quotations_customer_idx ON public.quotations(customer_id, created_at DESC);
CREATE INDEX quotations_sourcing_idx ON public.quotations(sourcing_request_id, version DESC);
CREATE INDEX quotations_status_valid_idx ON public.quotations(status, valid_until);

CREATE TRIGGER quotations_updated_at
BEFORE UPDATE ON public.quotations
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- Strictly confidential procurement & margin table (zero customer access!)
CREATE TABLE public.quotation_internal_costs (
  quotation_id uuid PRIMARY KEY REFERENCES public.quotations(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_reference text,
  foreign_currency_code char(3) NOT NULL DEFAULT 'USD',
  supplier_cost_minor bigint NOT NULL,
  exchange_rate_to_ngn numeric(18, 6) NOT NULL,
  exchange_rate_captured_at timestamptz NOT NULL DEFAULT now(),
  supplier_cost_ngn_kobo bigint NOT NULL,
  internal_shipping_cost_kobo bigint NOT NULL DEFAULT 0,
  internal_duties_cost_kobo bigint NOT NULL DEFAULT 0,
  internal_margin_kobo bigint NOT NULL DEFAULT 0,
  internal_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT qic_currency_format CHECK (foreign_currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT qic_fx_positive CHECK (exchange_rate_to_ngn > 0),
  CONSTRAINT qic_costs_nonnegative CHECK (
    supplier_cost_minor >= 0
    AND supplier_cost_ngn_kobo >= 0
    AND internal_shipping_cost_kobo >= 0
    AND internal_duties_cost_kobo >= 0
  )
);

CREATE TRIGGER quotation_internal_costs_updated_at
BEFORE UPDATE ON public.quotation_internal_costs
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.quotation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_id uuid NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  description text NOT NULL,
  variant_notes text,
  quantity integer NOT NULL,
  unit_price_kobo bigint NOT NULL,
  line_total_kobo bigint NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  CONSTRAINT quotation_items_desc_not_blank CHECK (btrim(description) <> ''),
  CONSTRAINT quotation_items_qty_positive CHECK (quantity > 0),
  CONSTRAINT quotation_items_amounts_nonnegative CHECK (
    unit_price_kobo >= 0 AND line_total_kobo = unit_price_kobo * quantity
  )
);

CREATE INDEX quotation_items_quotation_idx ON public.quotation_items(quotation_id);

-- Atomic quotation acceptance protecting against duplicate acceptance & expiry
CREATE FUNCTION public.accept_quotation_atomic(p_quotation_id uuid)
RETURNS public.quotations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_quote public.quotations;
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT *
  INTO v_quote
  FROM public.quotations
  WHERE id = p_quotation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quotation not found';
  END IF;

  IF v_quote.customer_id <> v_uid THEN
    RAISE EXCEPTION 'You are not authorized to accept this quotation';
  END IF;

  IF v_quote.status <> 'sent' THEN
    RAISE EXCEPTION 'Quotation cannot be accepted from status %', v_quote.status;
  END IF;

  IF v_quote.valid_until <= now() THEN
    UPDATE public.quotations SET status = 'expired' WHERE id = p_quotation_id;
    RAISE EXCEPTION 'Quotation has expired';
  END IF;

  UPDATE public.quotations
  SET status = 'accepted', accepted_at = now()
  WHERE id = p_quotation_id
  RETURNING * INTO v_quote;

  UPDATE public.sourcing_requests
  SET status = 'accepted'
  WHERE id = v_quote.sourcing_request_id;

  INSERT INTO public.sourcing_request_events(
    sourcing_request_id,
    from_status,
    to_status,
    note,
    is_customer_visible,
    created_by
  )
  VALUES (
    v_quote.sourcing_request_id,
    'awaiting_customer',
    'accepted',
    'Customer accepted quotation ' || v_quote.quotation_number,
    true,
    v_uid
  );

  RETURN v_quote;
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. ORDERS, ORDER ITEMS, FULFILMENTS & EVENTS
-- ----------------------------------------------------------------------------

CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE DEFAULT public.next_order_number(),
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  order_type public.order_type NOT NULL DEFAULT 'ready_stock',
  status public.order_status NOT NULL DEFAULT 'pending_payment',
  payment_status public.payment_status NOT NULL DEFAULT 'unpaid',
  customer_email text NOT NULL,
  customer_phone text,
  delivery_address_snapshot jsonb NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'NGN',
  subtotal_kobo bigint NOT NULL,
  discount_kobo bigint NOT NULL DEFAULT 0,
  shipping_kobo bigint NOT NULL DEFAULT 0,
  tax_kobo bigint NOT NULL DEFAULT 0,
  total_kobo bigint NOT NULL,
  deposit_required_kobo bigint NOT NULL DEFAULT 0,
  amount_paid_kobo bigint NOT NULL DEFAULT 0,
  outstanding_balance_kobo bigint GENERATED ALWAYS AS
    (GREATEST(total_kobo - amount_paid_kobo, 0)) STORED,
  terms_accepted_at timestamptz,
  customer_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_currency_format CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT orders_address_object CHECK (jsonb_typeof(delivery_address_snapshot) = 'object'),
  CONSTRAINT orders_amounts_valid CHECK (
    subtotal_kobo >= 0
    AND discount_kobo >= 0
    AND shipping_kobo >= 0
    AND tax_kobo >= 0
    AND total_kobo >= 0
    AND deposit_required_kobo >= 0
    AND deposit_required_kobo <= total_kobo
    AND amount_paid_kobo >= 0
  )
);

CREATE INDEX orders_customer_idx ON public.orders(customer_id, created_at DESC);
CREATE INDEX orders_status_idx ON public.orders(status, created_at DESC);
CREATE INDEX orders_payment_status_idx ON public.orders(payment_status, created_at DESC);

CREATE TRIGGER orders_updated_at
BEFORE UPDATE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  fulfilment_type public.product_type NOT NULL,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  quotation_id uuid REFERENCES public.quotations(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  variant_name text,
  sku text,
  unit_price_kobo bigint NOT NULL,
  quantity integer NOT NULL,
  line_total_kobo bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_items_name_not_blank CHECK (btrim(product_name) <> ''),
  CONSTRAINT order_items_qty_positive CHECK (quantity > 0),
  CONSTRAINT order_items_amounts_valid CHECK (
    unit_price_kobo >= 0 AND line_total_kobo = unit_price_kobo * quantity
  )
);

CREATE INDEX order_items_order_idx ON public.order_items(order_id);

CREATE TABLE public.fulfilments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  fulfilment_type public.product_type NOT NULL,
  status public.fulfilment_status NOT NULL DEFAULT 'pending',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, fulfilment_type)
);

CREATE INDEX fulfilments_order_idx ON public.fulfilments(order_id);
CREATE INDEX fulfilments_status_idx ON public.fulfilments(status);

CREATE TRIGGER fulfilments_updated_at
BEFORE UPDATE ON public.fulfilments
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  description text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_customer_visible boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX order_events_order_created_idx
  ON public.order_events(order_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 12. PAYMENTS, ALLOCATIONS, WEBHOOK IDEMPOTENCY & REFUNDS
-- ----------------------------------------------------------------------------

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_reference text NOT NULL UNIQUE,
  provider public.payment_provider NOT NULL DEFAULT 'paystack',
  provider_transaction_id text,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  payment_type public.payment_type NOT NULL DEFAULT 'full',
  amount_kobo bigint NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'NGN',
  status public.transaction_status NOT NULL DEFAULT 'pending',
  channel text,
  authorization_url text,
  verified_at timestamptz,
  failure_reason text,
  raw_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_amount_positive CHECK (amount_kobo > 0),
  CONSTRAINT payments_currency_format CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT payments_ref_not_blank CHECK (btrim(payment_reference) <> '')
);

CREATE INDEX payments_order_idx ON public.payments(order_id, created_at DESC);
CREATE INDEX payments_customer_idx ON public.payments(customer_id, created_at DESC);
CREATE INDEX payments_status_idx ON public.payments(status);
CREATE UNIQUE INDEX payments_provider_tx_unique_idx
  ON public.payments(provider, provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;

CREATE TRIGGER payments_updated_at
BEFORE UPDATE ON public.payments
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  amount_kobo bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_allocations_positive CHECK (amount_kobo > 0),
  UNIQUE (payment_id, order_id)
);

CREATE TABLE public.webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider public.payment_provider NOT NULL,
  event_id text NOT NULL,
  event_type text NOT NULL,
  signature_valid boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL,
  processing_status text NOT NULL DEFAULT 'received',
  error_message text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (provider, event_id)
);

CREATE INDEX webhook_events_status_idx ON public.webhook_events(processing_status, received_at DESC);

CREATE TABLE public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_reference text NOT NULL UNIQUE,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  amount_kobo bigint NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'NGN',
  reason text NOT NULL,
  status public.refund_status NOT NULL DEFAULT 'requested',
  provider_refund_id text,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refunds_amount_positive CHECK (amount_kobo > 0),
  CONSTRAINT refunds_reason_not_blank CHECK (btrim(reason) <> ''),
  CONSTRAINT refunds_currency_format CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE INDEX refunds_order_idx ON public.refunds(order_id);
CREATE INDEX refunds_status_idx ON public.refunds(status);

CREATE TRIGGER refunds_updated_at
BEFORE UPDATE ON public.refunds
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 13. SHIPMENTS & TRACKING EVENTS
-- ----------------------------------------------------------------------------

CREATE TABLE public.shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_number text NOT NULL UNIQUE DEFAULT public.next_shipment_number(),
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  fulfilment_id uuid REFERENCES public.fulfilments(id) ON DELETE SET NULL,
  sourcing_request_id uuid REFERENCES public.sourcing_requests(id) ON DELETE SET NULL,
  carrier text,
  shipping_method text,
  tracking_number text,
  origin_country text,
  destination_city text,
  status public.shipment_status NOT NULL DEFAULT 'preparing',
  dispatched_at timestamptz,
  estimated_arrival_at timestamptz,
  actual_arrival_at timestamptz,
  delivered_at timestamptz,
  internal_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX shipments_order_idx ON public.shipments(order_id);
CREATE INDEX shipments_sourcing_idx ON public.shipments(sourcing_request_id);
CREATE INDEX shipments_status_idx ON public.shipments(status);
CREATE INDEX shipments_tracking_idx ON public.shipments(tracking_number)
  WHERE tracking_number IS NOT NULL;

CREATE TRIGGER shipments_updated_at
BEFORE UPDATE ON public.shipments
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.shipment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  status public.shipment_status NOT NULL,
  location text,
  description text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  is_customer_visible boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX shipment_events_shipment_idx
  ON public.shipment_events(shipment_id, occurred_at DESC);

-- ----------------------------------------------------------------------------
-- 14. BUSINESS SETTINGS, NEWSLETTER & AUDIT LOGS
-- ----------------------------------------------------------------------------

CREATE TABLE public.business_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  description text,
  is_public boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_settings_key_format CHECK (key ~ '^[a-z0-9_]+(?:\.[a-z0-9_]+)*$')
);

CREATE TRIGGER business_settings_updated_at
BEFORE UPDATE ON public.business_settings
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.newsletter_subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'subscribed',
  subscribed_at timestamptz NOT NULL DEFAULT now(),
  unsubscribed_at timestamptz,
  CONSTRAINT newsletter_email_check CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT newsletter_status_check CHECK (status IN ('subscribed', 'unsubscribed'))
);

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role public.user_role,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  before_state jsonb,
  after_state jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_logs_action_not_blank CHECK (btrim(action) <> ''),
  CONSTRAINT audit_logs_entity_not_blank CHECK (btrim(entity_type) <> '')
);

CREATE INDEX audit_logs_entity_idx ON public.audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX audit_logs_actor_idx ON public.audit_logs(actor_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 15. ROW LEVEL SECURITY (ALL NEW TABLES)
-- ----------------------------------------------------------------------------

ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_attributes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sourcing_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sourcing_request_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sourcing_request_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotation_internal_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfilments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Addresses: owner CRUD + support/admin read
CREATE POLICY "Users manage own addresses" ON public.addresses
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Support and admins read addresses" ON public.addresses
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'customer_support']::public.user_role[]));

-- Notifications: owner read & mark read
CREATE POLICY "Users read own notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users mark own notifications read" ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admins read notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'customer_support']::public.user_role[]));

-- Product attributes & images: public read active, catalog managers write
CREATE POLICY "Public read product attributes" ON public.product_attributes
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "Catalog managers manage product attributes" ON public.product_attributes
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Public read active product images" ON public.product_images
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products AS p
      WHERE p.id = product_id AND p.status = 'active'
    )
  );

CREATE POLICY "Staff read all product images" ON public.product_images
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Catalog managers manage product images" ON public.product_images
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

-- Inventory reservations: staff read only; writes via RPC/service_role
CREATE POLICY "Staff read inventory reservations" ON public.inventory_reservations
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

-- Carts & cart_items: owner only
CREATE POLICY "Users manage own cart" ON public.carts
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users manage own cart items" ON public.cart_items
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.carts AS c
      WHERE c.id = cart_id AND c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts AS c
      WHERE c.id = cart_id AND c.user_id = auth.uid()
    )
  );

-- Suppliers & supplier_products: STRICTLY confidential (sourcing, finance read, super_admin)
CREATE POLICY "Authorized staff read suppliers" ON public.suppliers
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer', 'finance_officer']::public.user_role[]));

CREATE POLICY "Sourcing staff manage suppliers" ON public.suppliers
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Authorized staff read supplier products" ON public.supplier_products
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer', 'finance_officer']::public.user_role[]));

CREATE POLICY "Sourcing staff manage supplier products" ON public.supplier_products
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

-- Sourcing requests: customer own read/create, sourcing full, other staff read
CREATE POLICY "Customers read own sourcing requests" ON public.sourcing_requests
  FOR SELECT TO authenticated USING (customer_id = auth.uid());

CREATE POLICY "Customers create own sourcing requests" ON public.sourcing_requests
  FOR INSERT TO authenticated
  WITH CHECK (customer_id = auth.uid() AND status = 'submitted' AND assigned_to IS NULL);

CREATE POLICY "Staff read sourcing requests" ON public.sourcing_requests
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer', 'store_manager', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Sourcing staff update sourcing requests" ON public.sourcing_requests
  FOR UPDATE TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Customers read own sourcing images" ON public.sourcing_request_images
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.sourcing_requests sr WHERE sr.id = sourcing_request_id AND sr.customer_id = auth.uid()));

CREATE POLICY "Customers add own sourcing images" ON public.sourcing_request_images
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.sourcing_requests sr WHERE sr.id = sourcing_request_id AND sr.customer_id = auth.uid()));

CREATE POLICY "Staff manage sourcing images" ON public.sourcing_request_images
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Customers read visible sourcing events" ON public.sourcing_request_events
  FOR SELECT TO authenticated
  USING (
    is_customer_visible
    AND EXISTS (SELECT 1 FROM public.sourcing_requests sr WHERE sr.id = sourcing_request_id AND sr.customer_id = auth.uid())
  );

CREATE POLICY "Staff read all sourcing events" ON public.sourcing_request_events
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer', 'store_manager', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Sourcing staff insert sourcing events" ON public.sourcing_request_events
  FOR INSERT TO authenticated
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

-- Quotations (customer-facing ONLY)
CREATE POLICY "Customers read sent own quotations" ON public.quotations
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid() AND status <> 'draft');

CREATE POLICY "Staff read quotations" ON public.quotations
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer', 'finance_officer', 'store_manager', 'customer_support']::public.user_role[]));

CREATE POLICY "Sourcing staff manage quotations" ON public.quotations
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Customers read own quotation items" ON public.quotation_items
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.quotations q WHERE q.id = quotation_id AND q.customer_id = auth.uid() AND q.status <> 'draft'));

CREATE POLICY "Staff read quotation items" ON public.quotation_items
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer', 'finance_officer', 'store_manager', 'customer_support']::public.user_role[]));

CREATE POLICY "Sourcing staff manage quotation items" ON public.quotation_items
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

-- Quotation internal costs: STRICTLY confidential (zero customer access)
CREATE POLICY "Authorized staff read quotation internal costs" ON public.quotation_internal_costs
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer', 'finance_officer']::public.user_role[]));

CREATE POLICY "Sourcing staff manage quotation internal costs" ON public.quotation_internal_costs
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'sourcing_officer']::public.user_role[]));

-- Orders, items, fulfilments, events: customers read own; writes via server/admin
CREATE POLICY "Customers read own orders" ON public.orders
  FOR SELECT TO authenticated USING (customer_id = auth.uid());

CREATE POLICY "Staff read orders" ON public.orders
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Managers update orders" ON public.orders
  FOR UPDATE TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

CREATE POLICY "Customers read own order items" ON public.order_items
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.customer_id = auth.uid()));

CREATE POLICY "Staff read order items" ON public.order_items
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Customers read own fulfilments" ON public.fulfilments
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.customer_id = auth.uid()));

CREATE POLICY "Staff read fulfilments" ON public.fulfilments
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Fulfilment staff update fulfilments" ON public.fulfilments
  FOR UPDATE TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Customers read visible order events" ON public.order_events
  FOR SELECT TO authenticated
  USING (
    is_customer_visible
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.customer_id = auth.uid())
  );

CREATE POLICY "Staff read order events" ON public.order_events
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

-- Payments, allocations, webhooks, refunds
CREATE POLICY "Customers read own payments" ON public.payments
  FOR SELECT TO authenticated USING (customer_id = auth.uid());

CREATE POLICY "Finance and admins read payments" ON public.payments
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer', 'store_manager', 'customer_support']::public.user_role[]));

CREATE POLICY "Customers read own payment allocations" ON public.payment_allocations
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.customer_id = auth.uid()));

CREATE POLICY "Finance and admins read allocations" ON public.payment_allocations
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer', 'store_manager']::public.user_role[]));

CREATE POLICY "Finance and admins read webhooks" ON public.webhook_events
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]));

CREATE POLICY "Customers read own refunds" ON public.refunds
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.customer_id = auth.uid()));

CREATE POLICY "Finance and admins manage refunds" ON public.refunds
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'finance_officer']::public.user_role[]));

-- Shipments & events
CREATE POLICY "Customers read own shipments" ON public.shipments
  FOR SELECT TO authenticated
  USING (
    (order_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.customer_id = auth.uid()))
    OR (sourcing_request_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.sourcing_requests sr WHERE sr.id = sourcing_request_id AND sr.customer_id = auth.uid()))
  );

CREATE POLICY "Staff read shipments" ON public.shipments
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Ops staff manage shipments" ON public.shipments
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]));

CREATE POLICY "Customers read visible shipment events" ON public.shipment_events
  FOR SELECT TO authenticated
  USING (
    is_customer_visible
    AND EXISTS (
      SELECT 1 FROM public.shipments s
      WHERE s.id = shipment_id
        AND (
          (s.order_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = s.order_id AND o.customer_id = auth.uid()))
          OR (s.sourcing_request_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.sourcing_requests sr WHERE sr.id = s.sourcing_request_id AND sr.customer_id = auth.uid()))
        )
    )
  );

CREATE POLICY "Staff read shipment events" ON public.shipment_events
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Ops staff insert shipment events" ON public.shipment_events
  FOR INSERT TO authenticated
  WITH CHECK (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer']::public.user_role[]));

-- Business settings
CREATE POLICY "Public read public settings" ON public.business_settings
  FOR SELECT TO anon, authenticated USING (is_public);

CREATE POLICY "Staff read all settings" ON public.business_settings
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager', 'sourcing_officer', 'finance_officer', 'customer_support']::public.user_role[]));

CREATE POLICY "Super admins manage settings" ON public.business_settings
  FOR ALL TO authenticated
  USING (public.has_user_role(ARRAY['super_admin']::public.user_role[]))
  WITH CHECK (public.has_user_role(ARRAY['super_admin']::public.user_role[]));

-- Newsletter
CREATE POLICY "Anyone can subscribe to newsletter" ON public.newsletter_subscribers
  FOR INSERT TO anon, authenticated WITH CHECK (status = 'subscribed');

CREATE POLICY "Admins read newsletter subscribers" ON public.newsletter_subscribers
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin', 'store_manager']::public.user_role[]));

-- Audit logs: append-only, super_admin read
CREATE POLICY "Super admins read audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.has_user_role(ARRAY['super_admin']::public.user_role[]));

-- ----------------------------------------------------------------------------
-- 16. LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE
  public.addresses,
  public.notifications,
  public.product_attributes,
  public.product_images,
  public.inventory_reservations,
  public.carts,
  public.cart_items,
  public.suppliers,
  public.supplier_products,
  public.sourcing_requests,
  public.sourcing_request_images,
  public.sourcing_request_events,
  public.quotations,
  public.quotation_internal_costs,
  public.quotation_items,
  public.orders,
  public.order_items,
  public.fulfilments,
  public.order_events,
  public.payments,
  public.payment_allocations,
  public.webhook_events,
  public.refunds,
  public.shipments,
  public.shipment_events,
  public.business_settings,
  public.newsletter_subscribers,
  public.audit_logs
FROM anon, authenticated;

-- Public read
GRANT SELECT ON TABLE public.product_attributes, public.product_images, public.business_settings TO anon, authenticated;
GRANT INSERT ON TABLE public.newsletter_subscribers TO anon, authenticated;

-- Authenticated user-owned & role-gated tables
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.addresses, public.carts, public.cart_items TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.notifications TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.product_attributes, public.product_images TO authenticated;
GRANT SELECT ON TABLE public.inventory_reservations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.suppliers, public.supplier_products TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.sourcing_requests TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.sourcing_request_images TO authenticated;
GRANT SELECT, INSERT ON TABLE public.sourcing_request_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.quotations, public.quotation_internal_costs, public.quotation_items TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.orders, public.fulfilments TO authenticated;
GRANT SELECT ON TABLE public.order_items, public.order_events, public.payments, public.payment_allocations, public.webhook_events, public.audit_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.refunds, public.shipments TO authenticated;
GRANT SELECT, INSERT ON TABLE public.shipment_events TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.business_settings TO authenticated;
GRANT SELECT ON TABLE public.newsletter_subscribers TO authenticated;

-- Service role full access
GRANT ALL ON TABLE
  public.addresses,
  public.notifications,
  public.product_attributes,
  public.product_images,
  public.inventory_reservations,
  public.carts,
  public.cart_items,
  public.suppliers,
  public.supplier_products,
  public.sourcing_requests,
  public.sourcing_request_images,
  public.sourcing_request_events,
  public.quotations,
  public.quotation_internal_costs,
  public.quotation_items,
  public.orders,
  public.order_items,
  public.fulfilments,
  public.order_events,
  public.payments,
  public.payment_allocations,
  public.webhook_events,
  public.refunds,
  public.shipments,
  public.shipment_events,
  public.business_settings,
  public.newsletter_subscribers,
  public.audit_logs
TO service_role;

-- Sequence & function execute privileges
REVOKE ALL ON FUNCTION public.next_sourcing_request_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.next_quotation_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.next_order_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.next_shipment_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.protect_profile_privileged_columns() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_inventory_item(uuid, integer, text, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_expired_reservations() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_quotation_atomic(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.accept_quotation_atomic(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reserve_inventory_item(uuid, integer, text, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_expired_reservations() TO service_role;
GRANT EXECUTE ON FUNCTION public.next_sourcing_request_number() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.next_quotation_number() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.next_order_number() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.next_shipment_number() TO authenticated, service_role;

COMMIT;
