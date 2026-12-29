-- Keep the persisted supplier capability registry aligned with the server
-- connector registry: Pinduoduo keyword search is not approved and merchant
-- store management is restricted to merchant-authorized stores.
INSERT INTO public.supplier_capabilities (provider_key, capability, status, required_permission, notes)
VALUES
  (
    'pinduoduo',
    'search_products',
    'not_supported',
    NULL,
    'No approved public keyword product search; DuoDuo Jinbao affiliate discovery requires separate approval.'
  ),
  (
    'pinduoduo',
    'merchant_store_management',
    'restricted',
    'Merchant-authorized store API',
    'Merchant-authorized stores only; never treated as wholesale sourcing access.'
  )
ON CONFLICT (provider_key, capability) DO NOTHING;
