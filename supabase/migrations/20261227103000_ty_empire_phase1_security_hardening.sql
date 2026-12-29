BEGIN;

-- ============================================================================
-- TY COSMETICS & BEAUTY EMPIRE — PHASE 1 SECURITY AUDIT HARDENING
-- Append-only follow-up migration fixing findings from Phase 1 security audit.
-- Review carefully before applying to any live or staging database.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Fix NULL-role comparison bypass in protect_profile_privileged_columns()
--    and prevent customers from spoofing email or id on customer_profiles.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.protect_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF COALESCE(current_setting('role', true), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Profile ID cannot be modified';
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Profile email is managed by authentication and cannot be modified directly';
  END IF;

  IF NEW.account_status IS DISTINCT FROM OLD.account_status
     AND NOT public.has_user_role(ARRAY['super_admin']::public.user_role[])
  THEN
    RAISE EXCEPTION 'Only super administrators can modify account status';
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Restrict customer UPDATE on notifications strictly to is_read & read_at
-- ----------------------------------------------------------------------------

REVOKE UPDATE ON TABLE public.notifications FROM authenticated;
GRANT UPDATE (is_read, read_at) ON TABLE public.notifications TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Protect financial & ownership columns on orders from direct UPDATE
-- ----------------------------------------------------------------------------

CREATE FUNCTION public.protect_order_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF COALESCE(current_setting('role', true), '') = 'service_role'
     OR COALESCE(current_setting('ty.allow_order_financial_update', true), '') = 'true'
  THEN
    RETURN NEW;
  END IF;

  IF NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.order_type IS DISTINCT FROM OLD.order_type
     OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
     OR NEW.subtotal_kobo IS DISTINCT FROM OLD.subtotal_kobo
     OR NEW.discount_kobo IS DISTINCT FROM OLD.discount_kobo
     OR NEW.shipping_kobo IS DISTINCT FROM OLD.shipping_kobo
     OR NEW.tax_kobo IS DISTINCT FROM OLD.tax_kobo
     OR NEW.total_kobo IS DISTINCT FROM OLD.total_kobo
     OR NEW.deposit_required_kobo IS DISTINCT FROM OLD.deposit_required_kobo
     OR NEW.amount_paid_kobo IS DISTINCT FROM OLD.amount_paid_kobo
     OR NEW.payment_status IS DISTINCT FROM OLD.payment_status
  THEN
    RAISE EXCEPTION 'Order financial and payment columns can only be updated by trusted payment verification';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER orders_protect_privileged
BEFORE UPDATE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.protect_order_privileged_columns();

-- ----------------------------------------------------------------------------
-- 4. Block direct inventory reservations against import_on_demand variants
-- ----------------------------------------------------------------------------

CREATE FUNCTION public.prevent_import_inventory_reservation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_product_type public.product_type;
BEGIN
  IF NEW.movement_type IN ('reservation', 'release') THEN
    SELECT p.product_type
    INTO v_product_type
    FROM public.product_variants AS pv
    INNER JOIN public.products AS p ON p.id = pv.product_id
    WHERE pv.id = NEW.variant_id;

    IF v_product_type = 'import_on_demand' THEN
      RAISE EXCEPTION 'Import-on-demand products cannot reserve or release local warehouse inventory';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER inventory_movements_block_import_reservations
BEFORE INSERT ON public.inventory_movements
FOR EACH ROW
EXECUTE FUNCTION public.prevent_import_inventory_reservation();

-- ----------------------------------------------------------------------------
-- 5. Arithmetic integrity constraints on orders & quotations
-- ----------------------------------------------------------------------------

ALTER TABLE public.orders
  ADD CONSTRAINT orders_total_matches_components
  CHECK (
    total_kobo = GREATEST(subtotal_kobo - discount_kobo, 0) + shipping_kobo + tax_kobo
  );

ALTER TABLE public.quotations
  ADD CONSTRAINT quotations_total_matches_components
  CHECK (
    total_kobo = subtotal_kobo
      + shipping_kobo
      + insurance_kobo
      + duties_taxes_kobo
      + handling_fee_kobo
      + service_charge_kobo
      + local_delivery_kobo
  );

-- ----------------------------------------------------------------------------
-- 6. Prevent duplicate active reservations for same (variant, reference)
-- ----------------------------------------------------------------------------

CREATE UNIQUE INDEX inventory_reservations_active_ref_unique_idx
  ON public.inventory_reservations(variant_id, reference_type, reference_id)
  WHERE status = 'active';

CREATE OR REPLACE FUNCTION public.reserve_inventory_item(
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
  v_existing_id uuid;
  v_reservation_id uuid;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Reservation quantity must be positive';
  END IF;

  IF p_ttl_minutes IS NULL OR p_ttl_minutes < 1 OR p_ttl_minutes > 1440 THEN
    RAISE EXCEPTION 'Reservation TTL must be between 1 and 1440 minutes';
  END IF;

  -- Lock inventory row first to serialize concurrent reservations per variant
  SELECT i.quantity_on_hand - i.reserved_quantity
  INTO v_available
  FROM public.inventory AS i
  WHERE i.variant_id = p_variant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No inventory record exists for variant %', p_variant_id;
  END IF;

  -- Idempotency: return existing active reservation for same reference if unexpired
  SELECT ir.id
  INTO v_existing_id
  FROM public.inventory_reservations AS ir
  WHERE ir.variant_id = p_variant_id
    AND ir.reference_type = p_reference_type
    AND ir.reference_id = p_reference_id
    AND ir.status = 'active'
    AND ir.expires_at > now();

  IF v_existing_id IS NOT NULL THEN
    RETURN v_existing_id;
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

-- ----------------------------------------------------------------------------
-- 7. Fix accept_quotation_atomic to log actual prior sourcing_request status
--    and verify customer ownership on both quotation and sourcing request.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.accept_quotation_atomic(p_quotation_id uuid)
RETURNS public.quotations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_quote public.quotations;
  v_req_status public.sourcing_request_status;
  v_req_customer uuid;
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

  SELECT sr.status, sr.customer_id
  INTO v_req_status, v_req_customer
  FROM public.sourcing_requests AS sr
  WHERE sr.id = v_quote.sourcing_request_id
  FOR UPDATE;

  IF v_req_customer <> v_uid THEN
    RAISE EXCEPTION 'You are not authorized to accept this sourcing quotation';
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
    v_req_status,
    'accepted',
    'Customer accepted quotation ' || v_quote.quotation_number,
    true,
    v_uid
  );

  RETURN v_quote;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Atomic payment verification RPC (prevents concurrent lost updates on
--    deposit + balance payments and prevents order status regressions).
-- ----------------------------------------------------------------------------

CREATE FUNCTION public.record_verified_payment(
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

  -- Preserve advanced fulfilment statuses (never regress shipped/delivered back to confirmed)
  IF v_order.status IN ('pending_payment', 'partially_paid', 'confirmed') THEN
    v_order_status := CASE
      WHEN v_total_paid >= v_order.total_kobo THEN 'confirmed'::public.order_status
      ELSE 'partially_paid'::public.order_status
    END;
  ELSE
    v_order_status := v_order.status;
  END IF;

  UPDATE public.orders
  SET
    amount_paid_kobo = v_total_paid,
    payment_status = v_payment_status,
    status = v_order_status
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
    'order_status', v_order_status
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Enforce strict append-only immutability on audit_logs
-- ----------------------------------------------------------------------------

CREATE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are append-only and cannot be modified or deleted';
END;
$$;

CREATE TRIGGER audit_logs_immutable
BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW
EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- ----------------------------------------------------------------------------
-- 10. Lock down execute privileges on all new functions
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.protect_order_privileged_columns() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prevent_import_inventory_reservation() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prevent_audit_log_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_verified_payment(text, text, bigint, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.record_verified_payment(text, text, bigint, text, text) TO service_role;

COMMIT;
