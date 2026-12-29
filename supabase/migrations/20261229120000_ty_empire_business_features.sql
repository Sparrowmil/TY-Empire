-- TY Empire business features: official contact details, atomic checkout
-- order placement and customer quotation rejection. Additive only.

-- 1. Official public contact line and WhatsApp concierge.
UPDATE public.business_settings
SET value = jsonb_build_object(
      'email', 'concierge@tybeautyempire.com',
      'phone', '+234 816 161 7386',
      'whatsapp', '+234 816 161 7386',
      'address', 'Lagos, Nigeria',
      'hours', 'Mon–Sat, 9:00am–6:00pm WAT'
    ),
    updated_at = now()
WHERE key = 'business.contact';

-- 2. Customer rejection of a sent quotation (mirrors accept_quotation_atomic).
CREATE OR REPLACE FUNCTION public.reject_quotation_atomic(
  p_quotation_id uuid,
  p_reason text DEFAULT NULL
)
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
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_quote
  FROM public.quotations
  WHERE id = p_quotation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quotation not found';
  END IF;

  IF v_quote.customer_id <> v_uid THEN
    RAISE EXCEPTION 'You are not authorized to reject this quotation';
  END IF;

  SELECT sr.status, sr.customer_id
  INTO v_req_status, v_req_customer
  FROM public.sourcing_requests AS sr
  WHERE sr.id = v_quote.sourcing_request_id
  FOR UPDATE;

  IF v_req_customer <> v_uid THEN
    RAISE EXCEPTION 'You are not authorized to reject this sourcing quotation';
  END IF;

  IF v_quote.status <> 'sent' THEN
    RAISE EXCEPTION 'Quotation cannot be rejected from status %', v_quote.status;
  END IF;

  IF v_quote.valid_until <= now() THEN
    RAISE EXCEPTION 'Quotation has expired';
  END IF;

  UPDATE public.quotations
  SET status = 'rejected',
      rejected_at = now(),
      rejection_reason = v_reason
  WHERE id = p_quotation_id
  RETURNING * INTO v_quote;

  UPDATE public.sourcing_requests
  SET status = 'rejected'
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
    'rejected',
    'Customer declined quotation ' || v_quote.quotation_number
      || CASE WHEN v_reason IS NOT NULL THEN ': ' || v_reason ELSE '' END,
    true,
    v_uid
  );

  RETURN v_quote;
END;
$$;

-- 3. Atomic checkout: creates order + items + inventory reservations + event +
-- pending payment + customer notification and clears the active cart.
-- Callable by trusted server code (service_role) only.
CREATE OR REPLACE FUNCTION public.create_checkout_order(
  p_customer_id uuid,
  p_market_id uuid,
  p_currency_code text,
  p_order_type public.product_type,
  p_customer_email text,
  p_customer_phone text,
  p_delivery_address jsonb,
  p_subtotal_kobo bigint,
  p_shipping_kobo bigint,
  p_tax_kobo bigint,
  p_total_kobo bigint,
  p_items jsonb,
  p_payment_provider public.payment_provider,
  p_payment_reference text,
  p_customer_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders;
  v_payment public.payments;
  v_item jsonb;
  v_subtotal_calc bigint := 0;
  v_item_count integer := 0;
  v_qty integer;
  v_unit bigint;
  v_line_total bigint;
  v_product_id uuid;
  v_variant_id uuid;
  v_product_type public.product_type;
BEGIN
  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'Customer is required';
  END IF;
  IF p_currency_code IS NULL OR p_currency_code !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Invalid currency code';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item';
  END IF;
  IF p_subtotal_kobo IS NULL OR p_subtotal_kobo < 0
    OR p_shipping_kobo IS NULL OR p_shipping_kobo < 0
    OR p_tax_kobo IS NULL OR p_tax_kobo < 0
    OR p_total_kobo IS NULL OR p_total_kobo <= 0 THEN
    RAISE EXCEPTION 'Invalid order totals';
  END IF;
  IF p_total_kobo <> p_subtotal_kobo + p_shipping_kobo + p_tax_kobo THEN
    RAISE EXCEPTION 'Order totals do not reconcile';
  END IF;
  IF p_payment_reference IS NULL OR btrim(p_payment_reference) = '' THEN
    RAISE EXCEPTION 'Payment reference is required';
  END IF;
  IF p_delivery_address IS NULL OR jsonb_typeof(p_delivery_address) <> 'object' THEN
    RAISE EXCEPTION 'Delivery address snapshot is required';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.payments WHERE payment_reference = p_payment_reference
  ) THEN
    RAISE EXCEPTION 'Payment reference already exists';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := (v_item->>'quantity')::integer;
    v_unit := (v_item->>'unit_price_kobo')::bigint;
    v_line_total := (v_item->>'line_total_kobo')::bigint;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid item quantity';
    END IF;
    IF v_unit IS NULL OR v_unit < 0 THEN
      RAISE EXCEPTION 'Invalid item price';
    END IF;
    IF v_line_total IS NULL OR v_line_total <> v_unit * v_qty THEN
      RAISE EXCEPTION 'Order item totals do not reconcile';
    END IF;
    v_subtotal_calc := v_subtotal_calc + v_line_total;
    v_item_count := v_item_count + 1;
  END LOOP;

  IF v_item_count = 0 OR v_subtotal_calc <> p_subtotal_kobo THEN
    RAISE EXCEPTION 'Order subtotal does not reconcile';
  END IF;

  INSERT INTO public.orders(
    customer_id,
    order_type,
    status,
    payment_status,
    customer_email,
    customer_phone,
    delivery_address_snapshot,
    currency_code,
    subtotal_kobo,
    discount_kobo,
    shipping_kobo,
    tax_kobo,
    total_kobo,
    deposit_required_kobo,
    amount_paid_kobo,
    terms_accepted_at,
    customer_notes,
    market_id
  )
  VALUES (
    p_customer_id,
    CASE WHEN p_order_type = 'import_on_demand' THEN 'import_on_demand'::public.order_type
         ELSE 'ready_stock'::public.order_type END,
    'pending_payment',
    'unpaid',
    p_customer_email,
    nullif(btrim(coalesce(p_customer_phone, '')), ''),
    p_delivery_address,
    p_currency_code,
    p_subtotal_kobo,
    0,
    p_shipping_kobo,
    p_tax_kobo,
    p_total_kobo,
    0,
    0,
    now(),
    nullif(btrim(coalesce(p_customer_notes, '')), ''),
    p_market_id
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_product_type := coalesce((v_item->>'product_type')::public.product_type, 'ready_stock');
    v_product_id := nullif(v_item->>'product_id', '')::uuid;
    v_variant_id := nullif(v_item->>'variant_id', '')::uuid;
    v_qty := (v_item->>'quantity')::integer;

    INSERT INTO public.order_items(
      order_id,
      fulfilment_type,
      product_id,
      variant_id,
      product_name,
      variant_name,
      sku,
      unit_price_kobo,
      quantity,
      line_total_kobo
    )
    VALUES (
      v_order.id,
      v_product_type,
      v_product_id,
      v_variant_id,
      coalesce(nullif(v_item->>'product_name', ''), 'Item'),
      coalesce(nullif(v_item->>'variant_name', ''), 'Default'),
      nullif(v_item->>'sku', ''),
      (v_item->>'unit_price_kobo')::bigint,
      v_qty,
      (v_item->>'line_total_kobo')::bigint
    );

    IF v_product_type = 'ready_stock' AND v_variant_id IS NOT NULL THEN
      PERFORM public.reserve_inventory_item(v_variant_id, v_qty, 'order', v_order.id, 30);
    END IF;
  END LOOP;

  INSERT INTO public.order_events(
    order_id,
    event_type,
    description,
    is_customer_visible,
    created_by
  )
  VALUES (
    v_order.id,
    'order_created',
    'Order placed and awaiting payment.',
    true,
    p_customer_id
  );

  INSERT INTO public.payments(
    payment_reference,
    provider,
    customer_id,
    order_id,
    payment_type,
    amount_kobo,
    currency_code,
    status,
    market_id,
    settlement_currency_code
  )
  VALUES (
    p_payment_reference,
    p_payment_provider,
    p_customer_id,
    v_order.id,
    'full',
    p_total_kobo,
    p_currency_code,
    'pending',
    p_market_id,
    p_currency_code
  )
  RETURNING * INTO v_payment;

  UPDATE public.carts
  SET status = 'converted', updated_at = now()
  WHERE user_id = p_customer_id AND status = 'active';

  INSERT INTO public.notifications(
    user_id,
    channel,
    type,
    title,
    body,
    metadata,
    idempotency_key
  )
  VALUES (
    p_customer_id,
    'in_app',
    'order_created',
    'Order ' || v_order.order_number || ' received',
    'Your order has been recorded and is awaiting payment confirmation.',
    jsonb_build_object(
      'order_id', v_order.id,
      'order_number', v_order.order_number
    ),
    'order-created:' || v_order.id::text
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'payment_id', v_payment.id,
    'payment_reference', v_payment.payment_reference
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reject_quotation_atomic(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_quotation_atomic(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.reject_quotation_atomic(uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_checkout_order(
  uuid, uuid, text, public.product_type, text, text, jsonb,
  bigint, bigint, bigint, bigint, jsonb, public.payment_provider, text, text
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_checkout_order(
  uuid, uuid, text, public.product_type, text, text, jsonb,
  bigint, bigint, bigint, bigint, jsonb, public.payment_provider, text, text
) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_checkout_order(
  uuid, uuid, text, public.product_type, text, text, jsonb,
  bigint, bigint, bigint, bigint, jsonb, public.payment_provider, text, text
) TO service_role;
