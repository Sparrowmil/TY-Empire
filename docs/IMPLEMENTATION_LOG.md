# TY Cosmetics & Beauty Empire — Implementation Log

## 2026-12-27 — Phase 1 Inspection & Baseline Verification

- Audited repository structure, Next.js 16.5.3 configuration (`cacheComponents`, `partialPrefetching`, `src/proxy.ts`), Supabase config (`supabase/config.jsonc`), and all 4 existing migration files.
- Verified baseline toolchain passes under Node `v22.23.4`:
  - `npm run lint` — PASS
  - `npx tsc --noEmit` — PASS
  - `npx vitest run` — PASS (5/5 tests in `pricing.test.ts`)
  - `npm run build` — PASS
- Logged findings in `docs/PROJECT_PLAN.md`:
  - Two empty legacy initial migrations (`20261227032725_*`, `20261227032817_*`) preserved untouched.
  - Phone regex bug (`^\\+` literal backslash) identified in `20261227045000_ty_empire_phase1_core.sql`.
  - Brand design tokens in `globals.css` needed alignment to Charcoal `#171717`, Champagne `#D5BFA6`, Ivory `#F5F0E8`, White `#FFFFFF`, and Muted Bronze `#8B6B55`.
- Created architecture documentation suite: `docs/PROJECT_PLAN.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/SECURITY_MODEL.md`, `docs/IMPLEMENTATION_LOG.md`.

## 2026-12-27 — Phase 2, 3 & 4 Foundation Milestone Complete

- **Database & RLS:** Authored `supabase/migrations/20261227100000_ty_empire_phase2_commerce_schema.sql` (28 new tables, enums, sequences, phone regex fix, atomic `reserve_inventory_item`, `release_expired_reservations`, `accept_quotation_atomic`, physically isolated `quotation_internal_costs`, strict least-privilege grants & RLS) and `supabase/seed.sql` (12 categories, attributes, configurable business settings; zero fabricated metrics/ratings).
- **Backend Services & Security:** Created canonical `src/lib/supabase/client.ts` (re-exported by `src/lib/client.ts`), `src/lib/supabase/admin.ts`, full `database.types.ts`, `money.ts`, `constants.ts`, `validation/schemas.ts`, `catalog.ts`, `quotation.ts`, `paystack.ts`, `notifications.ts`, updated `auth.ts`, and added HMAC-SHA512 signed idempotent webhook endpoint `/api/webhooks/paystack`.
- **Design System & App Shell:** Updated `globals.css` and `layout.tsx` to official brand colours (`#171717`, `#D5BFA6`, `#F5F0E8`, `#FFFFFF`, `#8B6B55`) with `Cormorant Garamond` and `Plus Jakarta Sans`, built reusable UI primitives (`Button`, `Badge`, `EmptyState`), `SiteShell`, `MobileNav`, `NewsletterForm`, `ProductCard`, and restyled `AuthForm`.
- **Live-Data Routes:** Implemented `/`, `/shop`, `/shop/[category]`, `/product/[slug]`, `/search`, `/import-for-me`, `/how-it-works`, `/about`, `/contact`, `/cart`, `/checkout`, `/policies/[slug]`, `/register`, `/forgot-password`, `/account/*`, `/admin`, `robots.ts`, and `sitemap.ts`.
- **Verification (Node `v22.23.4`):**
  - `npm run lint` — PASS (0 errors, 0 warnings)
  - `npx tsc --noEmit` — PASS (0 errors)
  - `npx vitest run` — PASS (4/4 test files, 15/15 tests)
  - `npm run build` — PASS (33/33 pages generated)

## 2026-12-27 — Phase 1 Comprehensive Verification & Security Audit

- **Hardening Migration Added (not applied to production):** `supabase/migrations/20261227103000_ty_empire_phase1_security_hardening.sql`
  - Fixed `NULL`-bypass bug in `protect_profile_privileged_columns()` and blocked direct `email`/`id` mutation.
  - Restricted `authenticated` `UPDATE` grant on `notifications` to `(is_read, read_at)` only.
  - Added `protect_order_privileged_columns()` trigger on `orders`.
  - Added `prevent_import_inventory_reservation()` trigger on `inventory_movements`.
  - Added arithmetic `CHECK` constraints on `orders` and `quotations` totals.
  - Added partial unique index `inventory_reservations_active_ref_unique_idx` + idempotent `reserve_inventory_item()`.
  - Fixed `accept_quotation_atomic()` to record true prior `sourcing_requests.status` and double-check `sourcing_requests.customer_id`.
  - Added atomic `record_verified_payment()` RPC (`service_role` only) locking `payments` and `orders` `FOR UPDATE` and preserving advanced order statuses.
  - Added `audit_logs_immutable` trigger enforcing append-only audit logs.
- **Webhook & Service Fixes:** Hardened `/api/webhooks/paystack` to use `record_verified_payment()`, allow safe retry on previously `failed` events, reject missing event IDs, verify `verified.reference === reference`, and check all DB errors. Hardened `src/app/cart/actions.ts` (`active` parent product check + error checks + non-negative qty check). Removed internal env var names from `/checkout` UI copy.
- **Tests Added:** `src/app/api/webhooks/paystack/route.test.ts` (7 tests), `src/lib/server/auth.test.ts` (6 tests), `src/lib/server/security-audit.test.ts` (6 tests).
- **Verification (Node `v22.23.4`):** `eslint` PASS (0 errors/warnings), `tsc --noEmit` PASS, `vitest run` PASS (7/7 files, 34/34 tests), `next build` PASS (33/33 pages), `.next/static/` secret scan CLEAN.

## 2026-12-28 — Official Brand Logo Integration

- Extracted the official TY Cosmetics & Beauty Empire logo system from the brand identity guide (`TY_Cosmetics_Brand_Identity_Guide.pdf`) into web-ready assets:
  - `public/brand/mark.png` — crowned TY monogram badge with transparent rounded corners.
  - `public/brand/logo-gold.png`, `logo-ivory.png`, `logo-bronze.png` — full lockups extracted with transparent backgrounds for dark, white, and light surfaces respectively.
  - `src/app/icon.png`, `src/app/apple-icon.png`, `src/app/favicon.ico` — monogram app/favicon icons.
  - `src/app/opengraph-image.png` — 1200x630 charcoal Open Graph card with gold lockup.
- Applied the identity across the UI: monogram in the header (wordmark shown from `sm` up per brand guide), gold lockup in the footer, monogram on the auth card, admin header, and product placeholder states.
- Note: source artwork is the concept board from the brand guide; assets are raster extracts pending professionally redrawn vector masters for print/trademark use.
- **Verification (Node `v22.23.4`):** `eslint` PASS, `tsc --noEmit` PASS, `vitest run` PASS (34/34 tests, 10 integration skipped), `next build` PASS (36 routes incl. `/icon.png`, `/apple-icon.png`, `/opengraph-image.png`); production server smoke-tested and visually confirmed at desktop, tablet, and 390px mobile (no horizontal overflow).

## 2026-12-28 — Customer & Admin Login

- **Local Auth Environment:** Switched `.env.local` (gitignored) to the local Supabase stack (`http://127.0.0.1:54321`, local publishable key + service role key); hosted project values preserved as comments.
- **Demo Accounts:** Added `scripts/seed-local-users.mjs` and `npm run seed:local`. Refuses non-localhost URLs, idempotently creates/updates a customer and a super_admin auth user, assigns `user_roles` and profile names. Credentials are printed by the script.
- **Admin Sign In:** Added `/admin/login` (`src/app/admin/login/page.tsx`) and `AdminLoginForm` (`src/components/auth/admin-login-form.tsx`) with charcoal/champagne staff theme, gold lockup, `signInWithPassword`, role check against `user_roles` (`STAFF_ROLES` only), automatic sign-out with an error for non-staff accounts, and redirect-away for already signed-in staff.
- **Routing Guards:** `src/proxy.ts` leaves `/admin/login` public, sends unauthenticated `/admin*` to `/admin/login?next=...` and `/account*` to `/login?next=...`. `/admin` server page redirects unauthenticated users to `/admin/login` and non-staff to `/admin/login?error=not_authorized`. Footer gains a "Staff Sign In" link.
- **Security Fix (append-only migration):** `supabase/migrations/20261228120000_ty_empire_phase1_revoke_public_rpc_execute.sql` revokes Supabase's default `anon`/`authenticated` EXECUTE grants from `reserve_inventory_item`, `release_expired_reservations`, `record_verified_payment`, `apply_inventory_movement`, `create_inventory_for_variant` (service_role only) and `anon` from `accept_quotation_atomic` (authenticated + service_role). Applied locally only; hosted project still requires migration deployment.
- **Verification (Node `v22.23.4`):**
  - `eslint` PASS, `tsc --noEmit` PASS, `vitest run` PASS (34/34, integration skipped by default), `next build` PASS (37 routes incl. `/admin/login`).
  - Headless-browser E2E (localhost origin): 10/10 checks passed — guards, admin login success/failure, customer rejection at staff page, staff redirect away from login, customer login to `/account`, customer blocked from `/admin`, mobile 390px no overflow. Screenshots reviewed at desktop and mobile.
  - Local-DB integration suite: 9/10 passed (after resetting nothing; earlier stale-state concurrency failure cleared on rerun). Remaining failure: `quotation ownership, expiry...` expects an expired quotation to persist `status='expired'` while the RPC errors; `accept_quotation_atomic` raises after the UPDATE and the transaction rollback reverts it. Pre-existing migration design issue, not addressed here.

## 2026-12-28 — Global Commerce Architecture Foundation (Incremental, Nigeria Live)

- **Database (applied to local Supabase only; hosted deployment requires migration approval):**
  - `supabase/migrations/20261228140000_ty_empire_global_markets_foundation.sql` — 20 new tables (`currencies`, `countries`, `markets`, `market_currencies`, `market_settings`, `localized_products`, `market_product_prices`, `market_product_availability`, `payment_providers`, `payment_provider_currencies`, `payment_provider_configs`, `shipping_providers`, `shipping_zones`, `shipping_methods`, `shipping_rates`, `warehouses`, `tax_rules`, `customs_rules`, `market_return_policies`, `exchange_rates`), new enums, market/FX columns on `carts`, `orders`, `payments`, `shipments`, role-scoped RLS, `market_configuration_complete()` guard and `markets_enforce_activation` trigger. Seeded 8 currencies, 7 countries, payment/shipping providers, and Nigeria as the sole active/default market (NGN) with verified compliance settings, Paystack test config, Lagos/Nigeria-wide zones, and delivery rates.
  - `supabase/migrations/20261228160000_ty_empire_public_tax_rules_read.sql` — public read policy/grant for active `tax_rules`.
- **Decimal-safe engines (`src/lib/`):** `currency.ts` (per-currency minor-unit exponent 0–4, formatting, decimal parsing, BigInt FX conversion with half-away-from-zero rounding), `pricing-engine.ts` (explicit market price first; NGN-only legacy fallback; no silent conversion; drops invalid compare-at), `shipping-engine.ts` (zone/method/rate selection, base + per-kg), `tax-engine.ts` (basis-point rules only, flagged estimated/configured). Unit tests added for all four.
- **Server services (`src/lib/server/services/`):** `markets.ts` (cookie-resolved market/currency context with default/static fallback), `market-pricing.ts` (market price/availability resolution), `payment-adapters.ts` (adapter interface + Paystack, manual bank transfer, manual adjustment registry; market payment options with non-secret configs), `shipping.ts` (adapter registry + configured shipping options), `tax.ts` (configured tax + staff-only customs summaries). `paystack.ts` generalized to initialize arbitrary supported currencies instead of hardcoded NGN.
- **Storefront:** `MarketSwitcher` server wrapper + `MarketSwitcherClient` selects in desktop header and mobile drawer; `setMarketPreference` action validates against active markets/currencies; `SiteShell` announcement/footer copy localized to active markets; catalog/product cards/product detail/cart/checkout are market-aware with unpriced/unavailable blocking (`Price on quotation`, checkout attention screen), configured delivery options, configured tax or "No tax rules configured", and enabled payment provider options for the active market/currency.
- **Admin Market Management:** `/admin/markets` (`src/app/admin/markets/page.tsx` + `actions.ts`) with staff role guards: create draft markets, lifecycle status updates (DB guard errors surfaced), default market switching, compliance readiness checkboxes, market currency add/remove, payment provider configs (super_admin only; secret-like keys rejected), shipping zones/methods/rates, market prices with currency-exponent decimal parsing, product availability, and exchange-rate snapshots (super_admin/finance_officer). `/admin` dashboard links to the live Markets module.
- **Build fix:** Split `forgot-password` into a server page + client `ForgotPasswordForm` so `SiteShell`'s server-only market switcher never enters a client module graph.
- **Verification (Node `v22.23.4`, local Supabase 3.8.0):**
  - `eslint src tests` — PASS (0 errors)
  - `tsc --noEmit` — PASS
  - `vitest run` — PASS (12 files passed, 1 skipped integration file; 62 unit tests passed)
  - Local-DB integration (`RUN_LOCAL_DB_TESTS=1` with local keys) — 9/10 passed; only failure is the pre-existing quotation expiry rollback issue noted above.
  - `next build` — PASS (compiled, TypeScript checked, 38/38 static pages generated)
  - Headless-browser verification (localhost): **37/37 checks passed** — `/admin/markets` renders Nigeria active/default with "CONFIGURATION COMPLETE"; creating a draft market blocks activation via DB guard and leaves it draft; exchange-rate snapshot recorded and listed; adding USD display currency makes unpriced items show "Price on quotation" with no NGN conversion; explicit USD market price renders `$12.34` in admin, shop, and after currency switch; tampered market/currency cookies fall back to Nigeria/NGN; product detail, cart, and checkout render NGN totals, Paystack, Lagos delivery rate, and "No tax rules configured"; mobile 390px drawer exposes selectors with no horizontal overflow. Screenshots reviewed at desktop and mobile. Temporary local product/address/currency/FX/market fixtures were removed after verification, restoring the local database to Nigeria-only state.
  - Note: Next dev logs `Date.now()` prerender warnings from Supabase auth/session reads on partially prerendered routes; production build is clean and runtime behavior is unaffected.

## 2026-12-29 — Storefront, Admin & Account Template Redesign

- **Storefront (`SiteShell`, homepage, product card):**
  - Dark charcoal header with gold lockup, wide centered search, market/currency pill, Account/Orders/Cart links with live cart count badge, and a secondary nav row with a live-data `All Categories` dropdown and primary links.
  - Full-screen mobile drawer with search, category links, account links, and market controls.
  - Homepage hero uses a generated unbranded bitmap asset (`public/images/hero-beauty.jpg`) with serif headline, gold Shop Now and outlined Import for Me CTAs, trust strip, and an overlapping live-category strip. Featured section uses live catalogue data with an honest empty state.
  - Product cards restyled with rounded cards, brand/category eyebrow, serif names, and integer-kobo pricing.
- **Admin (`AdminShell`, sidebar/mobile nav, dashboard, modules, search):**
  - Staff-guarded dark operations shell with grouped sidebar badges from live counts, mobile drawer, global admin search, market pill, profile and sign-out.
  - Dashboard rebuilt from live Supabase queries: six stat cards, 14-day revenue/orders trend, orders-by-status donut, market performance from configured markets, Global Supplier Hub and Campaign banners, and Recent Orders / Latest Import Requests / Shipments In Transit lists with empty states.
  - Added `/admin/search` (admin-scoped live search across orders, products, import requests, customers, suppliers) and `/admin/modules/[module]` honest module pages with live counts where defined; unimplemented workflows explicitly say no table views/editing exist yet.
  - `/admin/markets` preserved unchanged inside an ivory panel within `AdminShell`.
- **Customer Account (`AccountShell`, `/account` and subpages):**
  - Two-column account layout with dark gradient profile card, verified badge derived from `email_confirmed_at` + active status, navigation with unread notification badge, help card, and sign-out.
  - Dashboard rebuilt from the signed-in customer's live orders, sourcing requests, shipments, shipment events, notifications, and featured/newest products: welcome banner, five live stats, recent orders, import requests, active shipment tracker (Picked Up → In Transit → Arrived Nigeria → Out for Delivery → Delivered), import CTA, recommended products, and empty states.
- **Honest adaptations from the mockups:** Wishlist, Deals & Offers, Payment Methods, Security, chat, fake growth percentages, and marketplace integrations were not added because no backing tables/services exist. 1688 and Alibaba.com appear only as sourcing-workflow examples, never as live integrations. No orders, revenue, inventory, ratings, or visits are fabricated.
- **Fixes:**
  - `getAuthenticatedUser()` now awaits `io()` from `next/cache` before creating the Supabase client, preventing Supabase auth's session clock read from triggering `Date.now()` prerender errors (supersedes the earlier note above).
  - Added `export const instant = false` to `/policies/[slug]` to keep URL param reads out of instant prefetch shells.
  - Renamed the client-side suppliers badge key to `suppliersCount` so client components do not contain confidential table identifiers (security-audit test).
- **Verification (Node `v22.23.4`, local Supabase 3.8.0):**
  - `npx tsc --noEmit` — PASS
  - `npx eslint src tests` — PASS (0 errors/warnings)
  - `npx vitest run` — PASS (12 files, 62 tests; 10 local-DB integration tests skipped by default)
  - `npm run build` — PASS (all routes compiled)
  - Headless Chrome empty-state checks (localhost): **36/36 passed** — hero/trust/category strip render, images load, All Categories dropdown and mobile drawer work, market switcher values Nigeria/NGN, account and admin dashboards render live empty states, admin search/modules/markets render, account subpages and public pages (shop, cart, how-it-works, contact, policies/terms, forgot-password, logins) render, no horizontal overflow at 1440px or 390px, no browser console errors.
  - Temporary local-only fixtures (2 orders, 1 sourcing request, 1 shipment, 2 shipment events) verified populated states: **21/21 passed** — account totals spent ₦45,500, recent orders, request list, active shipment tracker; admin totals/revenue/status breakdown, SVG trend chart, donut, market performance, recent lists, search results, module counts. Fixtures deleted afterward; database restored to 0 orders/requests/shipments/events.
  - Screenshots reviewed visually at desktop and mobile; admin dashboard bottom tables were converted to compact rows and the donut resized after populated-state review to eliminate clipped columns/labels.
  - Local only: no migrations, data, or code were pushed to the hosted Supabase project or deployed.

## 2026-12-29 — Official Contact Line & Database-Backed Commerce Features

- **Official contact & WhatsApp (`business.contact`):** update migration `20261229120000_ty_empire_business_features.sql` sets email `concierge@tybeautyempire.com`, phone/WhatsApp `+234 816 161 7386`, Lagos address and `Mon–Sat, 9:00am–6:00pm WAT`; `/contact` and footer render `tel:+2348161617386` and `https://wa.me/2348161617386` from `getPublicContactSettings()` (request-time via `io()`).
- **New additive migrations (applied to local Supabase only; hosted deployment requires approval):**
  - `20261229120000_ty_empire_business_features.sql` — contact settings, `reject_quotation_atomic(p_quotation_id, p_reason)` (ownership + `sent` status + expiry check, marks quotation/request rejected, appends customer-visible rejection event; `authenticated` + `service_role`), `create_checkout_order(...)` service-role-only hybrid checkout reservation/order/payment creation.
  - `20261229121000_ty_empire_checkout_hybrid_orders.sql` — replaces checkout RPC signature with `p_order_type public.order_type` so unified order rows accept both `ready_stock` and `import_on_demand`/hybrid orders; converts active cart by status update (no destructive delete).
- **Admin modules connected to live tables & server actions (`src/app/admin/modules/actions.ts`, role-guarded + service client):**
  - Catalogue: category create/update, product create (with variant + opening stock movement and atomic cleanup on failure), product update, variant add/update, product image add/delete.
  - Inventory: receipt/adjustment/return/damage movements with `reference_type`/`reference_id` pair (`admin_adjustment` → variant), live balances and recent movement history.
  - Orders: workflow status updates with timeline event + optional customer notification (payment status never editable here).
  - Sourcing: request status/assignment/notes with customer-visible events and notifications, quotation creation (customer totals = component sum; internal supplier cost sheet stored separately), send quotation, quotation status transitions.
  - Operations: supplier directory, warehouses, shipment creation (linked to order or sourcing request) and tracking updates that sync order/sourcing status, timeline and customer notifications.
  - Settings: business contact details editor persisted to `business_settings`.
  - Shared UI fix: `AdminCard` now carries `min-w-0` so wide tables inside responsive grids scroll within their card instead of widening the page on mobile.
- **Customer account & storefront flows connected to the same tables:**
  - Address book add/edit/delete/set-default, profile update, notification mark-read/mark-all-read, import-for-me brief submission, account requests timeline/quotations with accept and decline-reason RPCs, server-calculated cart/checkout order placement with honest pending-payment behavior when Paystack is not configured, order detail timeline and customer-visible shipment tracking.
- **Verification (Node `v22.23.4`, local Supabase 3.8.0, headless Chrome):**
  - Phase A browser suite: **24/24 passed** — contact links, product/variant creation and edit, category/supplier/warehouse creation, contact settings round-trip and restore, all 16 admin module pages live, mobile overflow checks, zero console errors.
  - Phase B browser suite: **70/70 passed** — inventory receipt (+5 stock: 12 → 17 available), address add/edit/default/delete, profile update, two sourcing requests with admin update/quotation send, customer accept and decline-with-reason, internal quotation costs hidden from customer, add-to-cart → checkout → pending-payment order (₦33,500; cart converted), admin order status update, shipment creation + customer-visible and internal-only tracking events, customer timeline/shipment visibility filtering, notification single/all read, desktop/mobile overflow checks on customer and admin detail pages, zero console errors.
  - Temp verification fixtures (product "Verify Glow Serum", variants, category/supplier/warehouse, addresses, requests, quotations, order, cart, shipment, notifications) removed after verification; `audit_logs` rows remain by append-only design.
  - Local only: no hosted Supabase migrations, data pushes, or deployments.

## 2026-12-29 — Global Marketplace Import & Multi-Currency Pricing Hub

- **Scope:** integrated Global Product & Pricing Hub under the existing Next.js/Supabase app without replacing the working Nigerian commerce flow. Local-only development; no hosted Supabase migration or deployment performed.
- **Database (applied to local Supabase only):**
  - `20261229140000_ty_empire_global_pricing_hub.sql` — adds `currency_metadata`, `market_exchange_rates`, `supplier_integrations`, `supplier_capabilities`, `supplier_import_jobs`, `supplier_sync_runs`, `pricing_rule_versions`, `supplier_product_sources`, `supplier_variant_sources`, `supplier_price_history`, `product_cost_calculations`, `pricing_alerts`, `order_pricing_snapshots`; extends `market_product_prices` and `customer_profiles.preferred_market_id`; seeds GHS currency meta, pending-approval provider registrations, Pinduoduo/Alibaba capability honesty, and `fx.providers` policy; role-scoped RLS and least-privilege grants.
  - `20261229150000_ty_empire_order_snapshot_immutability.sql` — `prevent_order_pricing_snapshot_update` trigger blocks UPDATE on `order_pricing_snapshots`; checkout writes snapshot with insert (not upsert).
  - `20261229151000_ty_empire_capability_registry_sync.sql` — aligns Pinduoduo `search_products` (`not_supported`) and `merchant_store_management` (`restricted`) capability rows.
  - `20261229152000_ty_empire_quotation_expiry_persist.sql` — fixes pre-existing rollback bug where expired `accept_quotation_atomic` raised after update; now persists/returns `expired` status and the UI reports expiry.
- **Connectors & services:** provider registry/connectors (`src/lib/server/suppliers/connectors.ts`, `src/lib/suppliers/types.ts`, `url-import.ts`) with 1688 prioritized for official cross-border API approval, Pinduoduo affiliate discovery kept separate from merchant-authorized and wholesale sourcing capabilities, Alibaba future/not_supported, secure manual URL import fallback; `supplier-hub.ts` orchestrates staging, dedupe, review, preview, stale-preview block, explicit approve/publish, sync checks and margin protection; `globe-pricing.ts` (`src/lib/global-pricing.ts`) decimal-safe BigInt landed cost and selling rules; `currency.ts` exponent handling and BigInt conversion.
- **Admin UI:** `/admin/supplier-hub` (redirects to discovery), `/admin/supplier-hub/discovery`, `/admin/supplier-hub/imports`, `/admin/supplier-hub/imports/[id]`, `/admin/finance/exchange-rates`; sidebar/dashboard links point to Global Supplier Hub.
- **Storefront & checkout:** no duplicate currency products; market-aware prices from explicit `market_product_prices`; checkout recalculates server-side and inserts immutable `order_pricing_snapshots` preserving order/payment currency, provider, amounts and FX references; account profile exposes saved market preference via `customer_profiles.preferred_market_id`.
- **Tests:**
  - Unit: `global-pricing.test.ts` (added `ratioBasisPoints` negative/zero cases), `currency.test.ts`, supplier connector/url tests.
  - Local-DB integration: new `tests/integration/local-db-global-hub.test.ts` (capability honesty/RLS, duplicate source/SKU constraints, pricing rule uniqueness/scoping, append-only costs, exchange-rate constraints, margin alert roles, order snapshot privacy/immutability) plus updated `local-db-security-and-transactions.test.ts` (expired quotation persists).
  - `npx vitest run` with local DB env: 16 files, 99 tests passed.
  - `npx tsc --noEmit`, `npx eslint src tests`, `npm run build` — PASS after final changes.
  - Headless-browser E2E: `/tmp/verify-global-hub.mjs` (exchange-rate/rule setup, discovery/sync honesty, URL staging, duplicate routing, review, pricing preview, stale-price approval block, repricing, approve, publish, storefront visibility/no cost leakage, FX stress margin alert without price change, alert ack, profile market preference persistence, mobile/desktop overflow) and `/tmp/verify-checkout-snapshot.mjs` (customer address, add-to-cart, checkout, place order, order detail, NGN snapshot) both finished with 0 failures and 0 console errors.
  - Verified snapshot DB row: NGN order/payment, NGN payment provider `paystack`, `subtotal_kobo 999285`, `shipping_kobo 350000`, `total_kobo 1349285`, `order_pricing_snapshots` immutable and invisible to customers/anon.
- **Docs:** added `docs/SUPPLIER_INTEGRATIONS.md`, `docs/GLOBAL_PRICING_ENGINE.md`, `docs/MARKET_MANAGEMENT.md`, `docs/CURRENCY_AND_FX.md`; updated database/security docs.
- **Fixtures:** local verification fixtures (product/staging/FX/rules/alerts/order/payment/cart/address/snapshot) cleaned after checks; append-only `audit_logs` retained. No Push/PR/deploy; hosted Supabase remains disabled per instruction.

## 2026-12-29 — Local Bulk CSV Product Importer, Starter Catalogue & Import-for-Me Photo Uploads

- **Scope:** local-only administration and sourcing improvements. Hosted Supabase remains disabled; no hosted migrations, data pushes, or deployments were performed.
- **Bulk CSV product importer:**
  - `src/lib/catalog-csv.ts` — pure RFC 4180 CSV parser/validator with header aliases, BOM/CRLF/escaped/multiline handling, 200-row/512 KB limits, Naira minor-unit parsing via `nairaStringToKobo`, compare-at/slug/SKU validation, duplicate checks and downloadable template shape (`name,category,price_ngn` required; optional slug, brand, product type, status, variant/SKU, compare-at, stock, weight, image, descriptions, featured).
  - `src/app/admin/modules/actions.ts` — role-guarded `importProductsCsvAction` validates the whole file before writing, matches categories by slug/name, skips existing product slugs or SKUs, auto-generates unique `TY-…` SKUs, inserts product/variant/primary image and an `inventory_movements` receipt for positive stock (reference `csv_import`), rolls back failed rows, and reports imported/skipped/failed counts.
  - Admin `/admin/modules/products` now has a collapsible **Bulk Import Products (CSV)** panel with column guidance and template/example downloads (`public/templates/product-import-template.csv`, `public/templates/product-import-example.csv`).
  - Unit tests in `src/lib/catalog-csv.test.ts` cover parsing, aliases, money/slug validation, template files and row limits.
- **Starter catalogue (local DB only):**
  - `scripts/seed-starter-catalog.mjs` (wrapped as `npm run seed:catalog`) is idempotent, refuses non-localhost Supabase URLs, requires the local service-role key and inserts 8 active products across skincare, haircare, cosmetics, fragrances and accessories with variants, images, stock receipts and an import-on-demand fragrance.
  - Added 8 unbranded local catalogue photos under `public/images/catalog/` (`botanical-shampoo`, `hair-growth-oil`, `heatless-curl-set`, `midnight-oud`, `radiance-serum`, `rose-dew-toner`, `shea-body-butter`, `velvet-lip-color`). Current local DB contains these 8 starter products (8 variants/images, 7 stock receipt movements) and no verification fixtures.
- **Optional Import-for-Me reference photos:**
  - `supabase/migrations/20261229160000_ty_empire_sourcing_photo_uploads.sql` registers private storage bucket `sourcing-request-images` (10 MB limit, JPEG/PNG/WebP) in the local database.
  - `src/lib/sourcing-photos.ts` validates magic-byte MIME type and sanitizes filenames; `src/components/sourcing/sourcing-form.tsx` adds optional multi-photo input (up to 4, 10 MB each).
  - `src/app/import-for-me/actions.ts` validates, uploads via the service-role client to per-user/per-request private paths, writes `sourcing_request_images` rows, and rolls back storage objects and the request if any attachment fails.
  - `src/lib/server/sourcing-photos.ts` signs private paths at request time; `/account/requests` and `/admin/modules/import-requests/[id]` render signed thumbnail galleries (`Reference Photos (N)`) with honest fallbacks.
- **Verification (Node `v22.23.4`, local Supabase 3.8.0, headless Chrome):**
  - `npx tsc --noEmit`, `npx eslint src scripts tests`, `npm run build` — PASS.
  - `npx vitest run` with local DB env: **18 test files, 110 tests passed**.
  - Headless storefront suite: **19 checks passed** (homepage/shop seeded products and loaded images, product detail and import-on-demand badge, mobile/desktop overflow, zero console errors).
  - Headless CSV import suite: **14 checks passed** (template/example downloads, valid import, duplicate skipping, draft hidden/active visible, exact Naira prices, invalid CSV rejection, mobile overflow, zero console errors); DB verified kobo values and `csv_import` movements.
  - Headless photo-upload suite: **11 checks passed** (optional input attrs/hint, invalid MIME rejected, valid 2-photo request created, signed photos visible and loaded in customer account and admin detail, mobile overflow, zero console errors); request and storage objects removed after verification.
  - Local-only status reconfirmed: no push, PR, deployment, or hosted Supabase changes.

## 2026-12-29 — 1688 Curated Import-on-Order System (Local-Only)

- **Scope:** local Next.js 16 App Router + local Supabase implementation of the 1688 import-on-order flow with landed-cost pricing, admin import/settings/procurement UI, private media proxy, and `/checkout/verify`. Hosted Supabase remains disabled; no push, PR, deployment, or live TMAPI/Paystack calls were performed.
- **Migrations (append-only, applied to the local database only):**
  - `20261229170000_ty_empire_1688_import_system.sql` — adds `pricing_settings` (seeded `0, 0, 1.00`), `sourcing_1688_map`, `products.image_paths`, `orders.fulfillment_status`; `calculate_ngn_price`, atomic `import_1688_product`, `recalculate_all_ngn_prices`; extends `record_verified_payment` to set `pending_1688_purchase` for fully paid orders with mapped 1688 items; creates private `product-media` bucket with admin-only storage policies. RLS enabled with admin-only policies for supplier/pricing tables.
  - `20261229190000_fix_recalculate_all_ngn_prices.sql` — fixes recalculation join to `market_product_prices.variant_id = product_variants.id`.
  - `20261229200000_neutral_1688_variant_sku_prefix.sql` — auto-generated imported variant SKUs use a neutral `TY-` prefix so storefront SKUs never expose the supplier platform.
  - `20261229210000_allow_customer_cart_history.sql` — drops `carts_user_id_key` and adds partial unique index `carts_active_user_id_idx` on active carts so converted carts remain historical while customers can place repeat orders.
- **Server/UI implementation:**
  - TMAPI preview service (`src/lib/server/services/tmapi.ts`; server-only `TMAPI_TOKEN`, HTTPS base except localhost), offer/payload parsing and neutral slug fallback (`src/lib/1688.ts`), decimal-safe landed-cost calculation (`src/lib/1688-pricing.ts`), allowlisted image download with magic-byte MIME validation (`src/lib/server/services/1688-media.ts`).
  - `/admin/import` studio: fetch preview, review parsed content/Chinese labels/sold-out variants/NGN estimates, edit English title/slug/description/variant labels, select images, commit published/draft product with variants and pricing; `/admin/settings` edits default FX, freight and margin and recalculates mapped published variants.
  - `/admin/orders/[id]` admin-only 1688 Procurement view with supplier purchase list (store, offer ID, 1688 SKU ID, exact Chinese label + copy control, CNY cost/MOQ, safe external offer link, customer delivery snapshot, item table); legacy `/admin/modules/orders/[id]` links to it; non-admin customers are redirected to `/admin/login?error=not_authorized` and never see supplier details.
  - `/checkout/verify` verifies payment references scoped to the authenticated customer; never confirms from a browser redirect; unconfigured Paystack shows pending state and server-side verification uses `verifyPaystackTransaction` + `record_verified_payment` when configured.
  - `/media/[...path]` private media proxy validates safe segments, active product ownership in `product_images`, and image extensions; returns 404 for traversal/missing/draft images.
  - Hardened `CopyButton` with an `execCommand("copy")` fallback for non-secure/headless contexts; formatted admin procurement CNY costs to two decimals for display.
  - Added `await io()` to `/product/[slug]`, `/shop`, `MarketSwitcher`, and `CategoriesMenu` runtime data reads to prevent Next 16 `Date.now()` prerender errors.
- **Verification (Node `v22.23.4`, local Supabase 3.8.0, local mock TMAPI/image servers; no live token):**
  - `./node_modules/.bin/vitest run` — PASS (19 test files passed, 2 local-DB integration files skipped; 120 tests passed, 15 skipped).
  - `./node_modules/.bin/tsc --noEmit` — PASS.
  - `npm run lint` — PASS.
  - `npm run build` — PASS (all routes compiled, including `/admin/import`, `/admin/settings`, `/admin/orders/[id]`, `/checkout/verify`, `/media/[...path]`).
  - Headless Chrome full flow (mock TMAPI fixture): all checks passed with 0 failures and 0 browser console errors — admin import preview/edits/publish, pricing settings recalculation (2 published variants), storefront NGN price and `/media/` images with no supplier/CNY/Chinese-margin leakage, shop listing, customer address/cart/checkout/order creation, pending/unknown/missing `/checkout/verify` states, desktop/mobile no horizontal overflow.
  - Headless procurement flow after local `record_verified_payment` RPC: **16/16 checks passed**, 0 console errors — order status `confirmed`/`paid`/`pending_1688_purchase`, supplier item/SKU/Chinese label, CNY `¥12.50 + ¥0.00 domestic` and MOQ, safe offer link, clipboard copy, delivery snapshot, non-admin redirect block, verified-payment page with reference and `₦50,400`, desktop/mobile overflow.
  - Local fixture cleanup confirmed: verification product/storage objects/order/payments/events/cart items/address removed; `pricing_settings` reset to `(0, 0, 1.00)`; local DB remains at 8 starter products, 0 orders, 0 sourcing mappings, 0 addresses, 0 product-media objects. Append-only `audit_logs` entries are retained by design.
- **Docs:** updated `docs/DATABASE_SCHEMA.md`, `docs/SECURITY_MODEL.md`, and `docs/SUPPLIER_INTEGRATIONS.md` with the 1688 schema, controls, TMAPI workflow, media proxy, and local-only env slots. No secrets or live credentials are documented.
