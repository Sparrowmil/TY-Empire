-- Persist an expired quotation instead of rolling back via RAISE EXCEPTION.
-- Callers must check the returned status before treating acceptance as complete.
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
    -- Persist the expiry state and return it. Raising an exception here would
    -- roll back the status update and leave the quotation looking 'sent'.
    UPDATE public.quotations
    SET status = 'expired'
    WHERE id = p_quotation_id
    RETURNING * INTO v_quote;
    RETURN v_quote;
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
