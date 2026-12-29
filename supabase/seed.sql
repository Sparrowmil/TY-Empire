-- TY Cosmetics & Beauty Empire — Initial Seed Data
-- Contains authentic taxonomy and default configurable business settings only.
-- Zero fabricated testimonials, ratings, sales statistics, or fake stock counts.

INSERT INTO public.categories (name, slug, description, sort_order, is_active)
VALUES
  ('Cosmetics', 'cosmetics', 'Curated foundations, lip products, palettes, and beauty essentials.', 1, true),
  ('Skincare', 'skincare', 'Cleansers, serums, moisturizers, and sun protection for radiant skin.', 2, true),
  ('Haircare', 'haircare', 'Nourishing shampoos, conditioners, oils, and styling care.', 3, true),
  ('Fragrances', 'fragrances', 'Designer and niche perfumes, body mists, and home scents.', 4, true),
  ('Fashion', 'fashion', 'Refined seasonal edits and statement pieces.', 5, true),
  ('Clothing', 'clothing', 'Ready-to-wear silhouettes sourced for everyday elegance.', 6, true),
  ('Footwear', 'footwear', 'Modern heels, flats, sneakers, and luxury sandals.', 7, true),
  ('Bags', 'bags', 'Structured totes, crossbody bags, and evening clutches.', 8, true),
  ('Accessories', 'accessories', 'Jewelry, eyewear, scarves, and finishing touches.', 9, true),
  ('Lifestyle', 'lifestyle', 'Curated wellness, beauty tools, and daily essentials.', 10, true),
  ('Home & Living', 'home-and-living', 'Refined candles, diffusers, and tasteful living accents.', 11, true),
  ('General Merchandise', 'general-merchandise', 'Selected international items available ready-stock or on demand.', 12, true)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.product_attributes (name, slug, display_type, sort_order)
VALUES
  ('Size', 'size', 'select', 1),
  ('Colour', 'colour', 'swatch', 2),
  ('Volume', 'volume', 'text', 3),
  ('Shade', 'shade', 'swatch', 4),
  ('Dimensions', 'dimensions', 'text', 5)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.business_settings (key, value, description, is_public)
VALUES
  (
    'business.identity',
    '{"name":"TY Cosmetics & Beauty Empire Ltd.","tagline":"Your World of Beauty, Fashion & Lifestyle.","country":"Nigeria","currency":"NGN"}'::jsonb,
    'Public legal identity and brand tagline.',
    true
  ),
  (
    'business.contact',
    '{"email":"concierge@tybeautyempire.com","phone":"+234 816 161 7386","whatsapp":"+234 816 161 7386","address":"Lagos, Nigeria","hours":"Mon–Sat, 9:00am–6:00pm WAT"}'::jsonb,
    'Customer service contact details (update with live official lines in Admin Settings).',
    true
  ),
  (
    'commerce.deposit_policy',
    '{"default_import_deposit_bps":5000,"ready_stock_deposit_bps":10000,"min_deposit_threshold_kobo":0}'::jsonb,
    'Configurable deposit rules in basis points (5000 = 50%, 10000 = 100%).',
    false
  ),
  (
    'commerce.quotation_defaults',
    '{"validity_hours":72,"service_charge_bps":1000,"default_insurance_bps":200,"default_handling_kobo":250000}'::jsonb,
    'Default quotation validity and fee parameters for import-on-demand calculations.',
    false
  ),
  (
    'commerce.delivery_fees',
    '{"lagos_kobo":350000,"interstate_kobo":550000,"pickup_kobo":0}'::jsonb,
    'Default local Nigerian delivery fee baselines in kobo.',
    true
  ),
  (
    'commerce.reservation_ttl_minutes',
    '{"minutes":30}'::jsonb,
    'Duration before unpaid checkout inventory reservations expire automatically.',
    false
  )
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 1688 import pricing configuration (local-only; admin updates via /admin/settings)
-- Seeded at zero/neutral until an admin explicitly enters verified FX and freight.
-- ----------------------------------------------------------------------------
INSERT INTO public.pricing_settings (id, fx_rate_cny_to_ngn, freight_per_kg_ngn, default_margin_multiplier)
VALUES (1, 0, 0, 1.00)
ON CONFLICT (id) DO NOTHING;

-- Local-only helper: promote the seeded local test admin to the 'admin'
-- app_metadata JWT claim required by pricing_settings, sourcing_1688_map and
-- the private product-media bucket RLS policies. Safe if the local user has not
-- been created yet (run `npm run seed:local` afterwards).
DO $$
DECLARE
  v_admin_id uuid;
BEGIN
  SELECT id INTO v_admin_id
  FROM auth.users
  WHERE lower(email) = 'admin@tyempire.test'
  LIMIT 1;

  IF v_admin_id IS NOT NULL THEN
    UPDATE auth.users
    SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
    WHERE id = v_admin_id;
  END IF;
END;
$$;
