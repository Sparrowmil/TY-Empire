# TY Cosmetics & Beauty Empire — Database Schema

## Conventions

- **Primary Keys:** UUID (`gen_random_uuid()`), except `inventory.variant_id`, `customer_profiles.id`, `user_roles.user_id`, `quotation_internal_costs.quotation_id`, and `business_settings.key`.
- **Money:** All NGN values stored as integer `bigint` kobo (`*_kobo`). Foreign currency amounts stored as integer minor units (`*_minor`) with `currency_code char(3)` and per-currency exponent (`currencies.minor_unit_exponent`, 0–4). Exchange-rate snapshots are `numeric(18,6)` and never rewrite historical transactions.
- **Timestamps:** `timestamptz` with `now()` defaults and `public.set_updated_at()` triggers.
- **Human-Readable Numbers:** PostgreSQL sequences power `SREQ-YYYYMMDD-NNNN`, `QT-YYYYMMDD-NNNN`, `TYE-YYYYMMDD-NNNN`, and `SHP-YYYYMMDD-NNNN` identifiers.

## Global Multi-Market Foundation (`20261228140000`)

- `currencies` — ISO `code`, `numeric_code`, `name`, `symbol`, `minor_unit_exponent` (0–4), `is_active`. Seeded: NGN, USD, GBP, EUR, CAD, AED, CNY, AUD.
- `countries` — `code`, `name`, default currency/locale, dial code, `requires_postal_code`, `is_active`. Seeded: NG, GB, US, CA, AE, CN, AU.
- `markets` — `code`, name, `country_code`, `base_currency_code`, `locale`, `language_code`, `timezone`, `status` (`draft` | `configuration_required` | `awaiting_provider_approval` | `testing` | `active` | `suspended`), `is_default`. Nigeria seeded as active/default; all others start as drafts.
- `market_currencies` — enabled display/payment currencies per market (`is_default`, `is_active`, `display_order`).
- `market_settings` — per-market JSONB configuration (`compliance.legal_reviewed`, `compliance.support_ready`, etc.).
- `market_product_prices` — explicit customer prices per `(market_id, variant_id, currency_code)` in integer minor units (`selling_price_minor`, `compare_at_price_minor`, `tax_inclusive`, `is_active`), unique on `(market_id, variant_id, currency_code)`.
- `market_product_availability` — per `(market_id, product_id)` availability override + note.
- `localized_products` — localized product copy per market/locale.
- `market_return_policies` — per-market return policy configuration.
- `payment_providers` / `payment_provider_currencies` / `payment_provider_configs` — provider registry (`paystack`, `bank_transfer`, `manual_adjustment`), supported currencies, and per-market/currency/environment config (`test`/`live`, `is_enabled`, `status`, non-secret `public_config`). Unique on `(market_id, provider_code, currency_code, environment)`.
- `shipping_providers` / `shipping_zones` / `shipping_methods` / `shipping_rates` — adapter-backed shipping registry (`ty_empire_manual`), per-market zones (`regions text[]`, empty = catch-all), methods (`origin_type`, optional `incoterm`, estimated days), and rates (`min/max_weight_grams`, `base_price_minor`, `per_kg_minor`).
- `warehouses` — staff-only warehouse reference (no supplier stock treated as TY-held).
- `tax_rules` / `customs_rules` — configurable tax basis points per market/region (`tax_type`, `applies_to` goods/shipping/both, `is_estimated`) and staff-only customs rule summaries. No rates are fabricated; active tax rules are publicly readable for checkout calculation.
- `exchange_rates` — immutable FX snapshots (`base_currency_code`, `quote_currency_code`, `rate numeric(18,6)`, `source`, `effective_at`, `created_by`).
- **Extended existing tables:** `carts.market_id`, `orders.market_id`, `payments.market_id/settlement_currency_code/fx_rate_to_settlement`, `shipments.market_id/destination_country_code/shipping_method_id/warehouse_id`.

## Entity Overview

### 1. Identity & Access
- `customer_profiles` — extends `auth.users` (`first_name`, `last_name`, `full_name`, `email`, `phone` E.164 validated, `avatar_url`, `account_status`, `preferred_locale`, `marketing_consent`).
- `user_roles` — `super_admin`, `store_manager`, `sourcing_officer`, `finance_officer`, `customer_support`, `customer`.
- `addresses` — customer delivery addresses (Nigeria state, LGA, city, street lines, landmark, default flag).
- `notifications` — in-app/email/WhatsApp queue & history with `idempotency_key` deduplication.

### 2. Catalogue & Inventory
- `categories` — hierarchical categories with cycle-prevention trigger, image URL, SEO metadata.
- `products` — `product_type` (`ready_stock` | `import_on_demand`), `sku`, `brand`, `short_description`, `lead_days_min/max`, `status`, `currency_code` (`NGN`), `is_featured`, SEO fields.
- `product_images` — gallery ordered by `sort_order`, primary flag, optional variant link.
- `product_attributes` — reusable attribute definitions (size, colour, scent, volume, dimensions).
- `product_variants` — `sku`, `unit_price_kobo`, `compare_at_price_kobo`, `attributes jsonb`, `weight_grams`, `barcode`.
- `inventory` — `quantity_on_hand`, `reserved_quantity`, generated `available_quantity`, `reorder_point`, `reorder_quantity`.
- `inventory_movements` — append-only movement ledger with automatic balance update trigger.
- `inventory_reservations` — expiring checkout stock holds preventing concurrent overselling.

### 3. Cart
- `carts` — authenticated user cart (or future guest session key).
- `cart_items` — unique `(cart_id, variant_id)`, positive quantity check.

### 4. Suppliers (Strictly Confidential)
- `suppliers` — name, country, contact, marketplace, currency, lead time, internal notes.
- `supplier_products` — supplier SKU, URL, unit cost in foreign minor units, MOQ, internal notes.

### 5. Sourcing & Quotations
- `sourcing_requests` — customer request details, URL, marketplace, source country, quantity, variant, budget kobo, status, assigned officer.
- `sourcing_request_images` — private storage attachments.
- `sourcing_request_events` — immutable status timeline.
- `quotations` — customer-facing breakdown ONLY (no supplier cost or margin columns). Supports versioning, expiry, deposit policy (`deposit_basis_points`, `deposit_required_kobo`).
- `quotation_internal_costs` — staff-only table isolating supplier reference, foreign cost, FX rate & capture timestamp, NGN landed cost, and internal margin.
- `quotation_items` — customer-facing line items in integer kobo.

### 6. Orders & Fulfilments
- `orders` — unified hybrid order record with delivery snapshot, kobo totals, `amount_paid_kobo`, generated `outstanding_balance_kobo`, `terms_accepted_at`.
- `order_items` — immutable line-item snapshots tagged with `fulfilment_type` (`ready_stock` | `import_on_demand`).
- `fulfilments` — independent fulfilment records per workflow type under a single order.
- `order_events` — immutable order timeline.

### 7. Payments, Webhooks & Refunds
- `payments` — unique `payment_reference`, provider (`paystack`, `bank_transfer`, `manual_adjustment`), `payment_type` (`full`, `deposit`, `balance`), `amount_kobo`, verification metadata.
- `payment_allocations` — maps verified payments to orders.
- `webhook_events` — unique `(provider, event_id)` idempotency ledger.
- `refunds` — requested, approved, processed refund workflow.

### 8. Shipments
- `shipments` — supplier dispatch through Nigeria arrival & local delivery.
- `shipment_events` — chronological tracking milestones with `is_customer_visible` flag.

### 9. Operations & Governance
- `business_settings` — configurable contact details, deposit rules, delivery fees, quotation validity, service charges, order numbering.
- `newsletter_subscribers` — double-checkable email opt-ins.
- `audit_logs` — append-only sensitive-action audit trail.

## Atomic Database Functions

- `public.generate_business_number(prefix text, seq_name text)` — safe sequential business reference generator.
- `public.reserve_inventory_item(...)` — locks inventory row `FOR UPDATE`, rejects `import_on_demand` variants, verifies `available_quantity`, inserts movement + reservation.
- `public.release_expired_reservations()` — atomically releases expired active holds and records `release` movements.
- `public.accept_quotation_atomic(p_quotation_id uuid)` — verifies ownership, `sent` status, non-expiry, locks quotation row, marks accepted, advances sourcing request atomically (prevents duplicate acceptance).
- `public.market_configuration_complete(p_market_id uuid)` — returns true only when the market has an active country and base currency, an enabled `configured`/`verified` payment provider config for an active market currency with an active provider, an active shipping method with an active provider, and verified `compliance.legal_reviewed` + `compliance.support_ready` settings. Used by the `markets_enforce_activation` trigger to block premature activation (SECURITY DEFINER; EXECUTE granted only to `service_role`).


## Business Features & Hybrid Checkout (`20261229120000`, `20261229121000`)

- `business_settings` key `business.contact` seeded with official email `concierge@tybeautyempire.com`, phone/WhatsApp `+234 816 161 7386`, `Lagos, Nigeria`, and `Mon–Sat, 9:00am–6:00pm WAT`; editable from `/admin/modules/settings`.
- `public.reject_quotation_atomic(p_quotation_id uuid, p_reason text DEFAULT NULL)` — verifies authenticated ownership, `sent` status and non-expiry, marks the quotation rejected with reason/timestamp, advances the linked sourcing request to `rejected` and appends a customer-visible event. EXECUTE granted to `authenticated` and `service_role` only.
- `public.create_checkout_order(p_cart_id, p_address_id, p_customer_email, p_order_type, p_customer_phone, p_currency_code, p_address_snapshot, p_subtotal_kobo, p_shipping_kobo, p_tax_kobo, p_total_kobo, p_extra, p_payment_provider, p_payment_type, p_customer_notes)` — service-role-only atomic checkout: validates cart/address, reserves ready-stock inventory, creates unified order + items + pending payment, converts the cart. Final signature uses `p_order_type public.order_type` (`20261229121000`) to support hybrid orders.

## Global Product & Pricing Hub (`20261229140000`, `20261229150000`, `20261229151000`, `20261229152000`)

- `currency_metadata` — reporting/display currency policy and default FX buffer/rounding settings; unique partial index `currency_metadata_single_reporting_idx` guarantees a single reporting currency.
- `market_exchange_rates` — per-market rate snapshots (`base_currency_code != quote_currency_code`, positive `raw_rate`/`effective_rate`, `buffer_basis_points` 0–5000, required non-blank `source`, `source_effective_at`, `is_manual_override`).
- `supplier_integrations` / `supplier_capabilities` — provider registry (`1688`, `pinduoduo`, `alibaba`, seeded `pending_approval`) and capability status matrix; kept in sync with the server connector registry (`20261229151000` adds missing Pinduoduo `search_products` and `merchant_store_management` capability rows).
- `supplier_import_jobs` / `supplier_sync_runs` — discovery/import operation log and sync/publication attempt history (`skipped_pending_approval` recorded honestly until provider approval).
- `pricing_rule_versions` — versioned selling-price rules (`percentage_markup`, `target_gross_margin`, `fixed_fee`, `minimum_profit`, `manual_override`), scoped to variant/product/category/market/global with partial unique index per active `(scope, scope_ref)`.
- `supplier_product_sources` / `supplier_variant_sources` — staged import records with duplicate prevention: unique `(provider_key, supplier_store_identifier, supplier_product_id)` and unique `(product_source_id, supplier_sku)`.
- `supplier_price_history` — append-only supplier price observations; updates blocked by grants/policies.
- `product_cost_calculations` — private landed-cost breakdown and input/FX snapshots (append-only, staff-only).
- `pricing_alerts` — margin erosion alerts with current price, estimated cost, margin, threshold, status and resolution notes.
- `order_pricing_snapshots` — immutable per-order pricing snapshot (order/payment/provider/settlement currencies, item minor-unit amounts, tax/FX context); unique on `order_id`; trigger `order_pricing_snapshots_immutable` (`20261229150000`) rejects all `UPDATE`s.
- **Extended existing tables:** `market_product_prices` (`source_cost_calculation_id`, `pricing_rule_version_id`), `customer_profiles.preferred_market_id`; `business_settings` key `fx.providers` records manual FX `available` and external provider `not_configured`.
- **Quotation expiry persistence fix (`20261229152000`):** `public.accept_quotation_atomic` now updates and returns the expired quotation instead of raising and rolling back the status change.

## Sourcing Photo Storage (`20261229160000`) & Local Starter Catalogue

- **Storage bucket `sourcing-request-images`:** migration `20261229160000_ty_empire_sourcing_photo_uploads.sql` upserts a private bucket (`public = false`) with `file_size_limit = 10485760` and `allowed_mime_types = image/jpeg, image/png, image/webp`. Attachments are stored under `${userId}/${requestId}/<uuid>.<ext>`, with metadata rows in `sourcing_request_images` (`sourcing_request_id`, `storage_path`, `file_name`, etc. — table existed previously). Signed URLs are generated server-side with the service-role client for display; objects are private.
- **Local starter catalogue data:** `scripts/seed-starter-catalog.mjs` (`npm run seed:catalog`) intentionally seeds 8 active demonstration products (with variants, primary images and stock receipts for the 7 ready-stock items) into the **local** database only. This is application-level starter data, not a migration; hosted Supabase remains untouched until explicitly approved. Test/import verification fixtures were removed, leaving only these 8 seeded products.

## 1688 Curated Import System (`20261229170000`, `20261229190000`, `20261229200000`, `20261229210000`)

Applied to the local Supabase database only; hosted Supabase remains untouched until explicitly approved.

- `pricing_settings` — singleton row (`id = 1`) storing `fx_rate_cny_to_ngn`, `freight_per_kg_ngn`, and `default_margin_multiplier`; seeded `(0, 0, 1.00)`; RLS enabled with admin-only policy (`app_metadata.role = 'admin'`), `anon` revoked.
- `sourcing_1688_map` — private per-variant supplier mapping keyed by `variant_id` (`offer_id`, `source_url`, `store_name`, `sku_id_1688`, exact `sku_chinese_label`, `cost_cny`, `domestic_cny`, `moq`, `last_synced_at`); RLS enabled with admin-only policy, `anon` revoked.
- **Extended tables:** `products.image_paths text[]` (downloaded private-media paths), `orders.fulfillment_status text` default `awaiting_payment` with index `orders_fulfillment_status_idx`.
- `public.calculate_ngn_price(p_cost_cny, p_domestic_cny, p_weight_kg, p_fx_rate, p_freight_per_kg_ngn, p_margin_multiplier)` — immutable SQL function: `((cost + domestic) * fx + weight * freight) * margin`, rounded to the nearest 100 NGN; rejects negative inputs and non-positive FX/margin; EXECUTE restricted to `authenticated` and `service_role`.
- `public.import_1688_product(...)` — atomic admin-only import creating the product (draft or published), active/in-stock variants, `sourcing_1688_map` rows, `product_images`, and market pricing in one transaction; auto-generated variant SKUs use the neutral `TY-` prefix (`20261229200000`) so customer-visible SKUs never reveal the supplier platform. EXECUTE restricted to `authenticated` and `service_role`.
- `public.recalculate_all_ngn_prices()` — recomputes mapped variants of active products from current `pricing_settings` and variant cost/weight data; fixed in `20261229190000` to join `market_product_prices.variant_id = product_variants.id`; returns the number of updated published variants.
- `public.record_verified_payment(...)` — extended so fully paid orders containing mapped 1688/import items transition `fulfillment_status` from `awaiting_payment` to `pending_1688_purchase` after existing payment verification logic succeeds.
- **Storage bucket `product-media`:** private bucket (`public = false`, 10 MB limit, JPEG/PNG/WebP only) with admin-only `storage.objects` SELECT/INSERT/UPDATE/DELETE policies. Objects are served to storefront customers only through `/media/[...path]`, which verifies the requested path belongs to an active product's `product_images` row before streaming with the service-role client.
- **Cart history fix (`20261229210000`):** dropped unique constraint `carts_user_id_key` and added partial unique index `carts_active_user_id_idx` on `carts(user_id) WHERE status = 'active'`. Customers keep one active cart while converted carts remain as order history, enabling repeat orders.
- RLS remains enabled on every new table and the security audit test covers all migrations.
