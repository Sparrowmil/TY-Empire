# TY Cosmetics & Beauty Empire — Architecture

## Architectural Style

**Modular Monolith** built on Next.js 16 (App Router, Turbopack, Cache Components, Partial Prefetching) + Supabase (PostgreSQL 17, Auth, Storage, RLS).

### Core Principles

1. **Database-First:** Authoritative business constraints, foreign keys, kobo integer storage, atomic inventory reservations, and immutable order/quotation snapshots live in PostgreSQL.
2. **Backend-Driven:** All mutations, pricing calculations, quotation totals, order creation, payment verification, and role checks execute server-side in typed service modules (`src/lib/server/services/`) or security-definer PostgreSQL RPCs.
3. **Frontend-Integrated:** Server Components read authoritative data via cookie-scoped Supabase clients (`src/lib/supabase/server.ts`). Client Components are used strictly for interactive controls (forms, drawers, variant selectors, cart actions, filters).
4. **Zero Floating-Point Money:** All monetary amounts are stored as `bigint`/integer minor units using each currency's configured exponent (`currencies.minor_unit_exponent`, 0–4). Legacy NGN `*_kobo` columns remain NGN minor-unit fallbacks for the NGN base-currency market only. Foreign-currency costs and exchange rate snapshots use `numeric(18, 6)` plus decimal-string parsing (`src/lib/currency.ts`, BigInt half-away-from-zero rounding). Stored transactions preserve their original currency and amount; exchange-rate changes never rewrite history.
5. **Strict Confidentiality Separation:** Supplier records (`suppliers`, `supplier_products`) and internal quotation costs/margins (`quotation_internal_costs`) are physically isolated in separate staff-only tables so customer queries can never leak procurement data.

## Directory Structure

```text
src/
  proxy.ts                           # Next.js 16 auth refresh & /account, /admin redirect guard
  app/
    layout.tsx                       # Root layout, Google Fonts, metadata
    globals.css                      # Official TY Empire Tailwind v4 theme tokens
    page.tsx                         # Storefront homepage (live catalog + brand story + Import-for-Me)
    shop/                            # Catalog browsing, category pages, filters, sorting
    product/[slug]/                  # Product detail page with variant selector & gallery
    search/                          # Full-text product search
    import-for-me/                   # Import-on-demand landing & request submission form
    how-it-works/                    # Retail + sourcing workflow explainer
    about/                           # Brand story
    contact/                         # Contact & business info
    cart/                            # Shopping cart (market-aware pricing & blocking)
    checkout/                        # Checkout flow (delivery options, tax config, payment adapters)
    actions/market.ts                # Customer-confirmed market/currency cookie preference action
    policies/{privacy,terms,returns,shipping}/
    login/ register/ forgot-password/ auth/callback/
    account/                         # Customer dashboard, orders, requests, addresses, profile, notifications
    admin/                           # Role-guarded business operations workspace
    api/
      webhooks/paystack/route.ts     # HMAC-SHA512 signed, idempotent Paystack webhook endpoint
  components/
    ui/                              # Reusable design system primitives
    layout/                          # Storefront header, footer, mobile nav, market switcher, account & admin shells
    storefront/                      # ProductCard, CategoryGrid, PriceDisplay, AddToCart, etc.
    auth/                            # AuthForm (sign-in, register, reset password)
    sourcing/                        # Import request form & status timeline
  lib/
    client.ts                        # Re-exports canonical browser Supabase client
    money.ts                         # Legacy NGN kobo formatting & integer arithmetic helpers
    currency.ts                      # Multi-currency metadata, minor-unit formatting/parsing, BigInt FX conversion
    pricing-engine.ts                # Pure customer price resolver (market price first; no NGN conversion)
    shipping-engine.ts               # Pure shipping zone/rate selection and weight pricing
    tax-engine.ts                    # Pure basis-point tax calculator (no invented rates)
    constants.ts                     # Brand constants, Nigerian states, status metadata
    validation/                      # Shared Zod schemas (auth, profile, address, sourcing, catalog, checkout)
    supabase/
      env.ts                         # Public env var guard
      client.ts                      # Canonical browser client
      server.ts                      # Cookie-scoped SSR server client
      proxy.ts                       # Proxy session refresh helper
      admin.ts                       # Server-only service-role client (webhooks/internal jobs ONLY)
      database.types.ts              # Typed Database schema definitions (markets + global commerce)
    server/
      auth.ts                        # Authenticated user & strict role guards
      services/                      # Reusable domain services (catalog, pricing, quotation, paystack, notifications, sourcing, orders)
        markets.ts                   # Active market/currency context from cookies with default fallback
        market-pricing.ts            # Market price overrides, availability flags, legacy NGN fallback
        payment-adapters.ts          # Modular payment adapter registry (Paystack, manual bank transfer, manual adjustment)
        shipping.ts                  # Shipping adapter registry + configured zone/method/rate lookup
        tax.ts                       # Configurable tax rules + staff-only customs rule summaries
supabase/
  config.jsonc                       # Existing Supabase CLI config (never force-overwritten)
  seed.sql                           # Non-fabricated taxonomy & default business settings
  migrations/
    20261227032725_ty_empire_initial_schema.sql               # Empty (retained)
    20261227032817_ty_empire_initial_schema.sql               # Empty (retained)
    20261227045000_ty_empire_phase1_core.sql                  # Core auth/catalog/inventory tables
    20261227093000_ty_empire_phase1_role_and_kobo_correction.sql # 6 roles + bigint kobo
    20261227100000_ty_empire_phase2_commerce_schema.sql       # Full hybrid commerce, sourcing, payments, shipments, RLS
    20261227103000_ty_empire_phase1_security_hardening.sql    # Hardening triggers, constraints, atomic payment RPC
    20261228120000_ty_empire_phase1_revoke_public_rpc_execute.sql # Revoke public RPC execute grants
    20261228140000_ty_empire_global_markets_foundation.sql    # Multi-market schema, currencies, activation guard, Nigeria seed
    20261228160000_ty_empire_public_tax_rules_read.sql        # Public read of active tax rules
```

## Global Multi-Market Architecture

- **Market model:** `markets` (country, base currency, locale, language, timezone, lifecycle status, default flag) reference `countries` and `currencies`. Lifecycle statuses: `draft`, `configuration_required`, `awaiting_provider_approval`, `testing`, `active`, `suspended`. Nigeria is the sole seeded active/default market (NGN); all other markets start as drafts until configured and verified.
- **Activation guard:** PostgreSQL trigger `markets_enforce_activation` blocks any transition to `active` unless `public.market_configuration_complete(id)` confirms an active country and base currency, an enabled `configured`/`verified` payment provider config for an active market currency with an active provider, an active shipping method with an active provider, and verified `compliance.legal_reviewed` + `compliance.support_ready` settings.
- **Customer market context:** `getMarketContext()` resolves the shopping market from customer-confirmed cookies (`ty_market`, `ty_currency`), validated against active markets/currencies with fallback to the default active market (or static Nigeria/NGN fallback). Browser geolocation is never used as authority.
- **Three-layer pricing:** supplier costs (`suppliers`, `supplier_products`) and internal costs (`quotation_internal_costs`) remain staff-only. Customer prices resolve in `src/lib/pricing-engine.ts`: explicit `market_product_prices` row for the selected market/currency first; legacy `product_variants.unit_price_kobo` fallback only when selected currency equals the market base currency and that currency is NGN. NGN is never silently converted for display; unpriced variants show "Price on quotation" and block cart/checkout.
- **Payment adapters:** `src/lib/server/services/payment-adapters.ts` defines a provider-agnostic `PaymentAdapter` interface (`initializePayment`, `verifyPayment`, `verifyWebhookSignature`) with registered adapters for Paystack (verified currencies currently NGN), manual bank transfer, and finance-only manual adjustment. Checkout lists only enabled configured/verified provider configs for the active market/currency; secret keys remain server environment variables and are rejected from `public_config`.
- **Shipping & tax:** `src/lib/server/services/shipping.ts` resolves configured zones, methods, and rates per market/currency (no fabricated quotations). `src/lib/server/services/tax.ts` evaluates only configured `tax_rules` (no invented rates or customs rules); no rules configured renders "No tax rules configured". Incoterms (DDP/DAP/etc.) are shown only when explicitly configured.
- **Admin controls:** `/admin/markets` (staff-guarded; market management for `super_admin`/`store_manager`, payment configuration for `super_admin`, exchange rates for `super_admin`/`finance_officer`) manages markets, compliance readiness, currencies, payment/shipping/pricing configuration, availability, and exchange-rate snapshots.

## Authentication & Authorization Flow

1. `src/proxy.ts` refreshes the Supabase session cookie on `/account/*` and `/admin/*` and redirects unauthenticated requests to `/login?next=<pathname>`.
2. Server Components and Server Actions never rely solely on `proxy.ts`: they explicitly call `requireAuthenticatedUser()` or `requireUserRole([...])`.
3. PostgreSQL Row Level Security enforces final authorization at the database layer using `public.has_user_role(public.user_role[])`.

## Payment & Webhook Architecture (Adapter-Based, Paystack First)

- Client initiates checkout → server resolves market/currency, recalculates totals from DB → creates order & pending payment record with unique reference → selects the registered `PaymentAdapter` for the enabled provider config → initializes payment with the transaction's currency (Paystack `/transaction/initialize` currently verifies NGN only; `PAYSTACK_SECRET_KEY` stays server-only).
- Client redirect never marks an order paid.
- Paystack sends signed webhook to `/api/webhooks/paystack` → server verifies `x-paystack-signature` via the adapter with HMAC-SHA512 using `crypto.timingSafeEqual` → records event in `webhook_events` (unique `(provider, event_id)` for idempotency) → verifies transaction amount & currency match → updates `payments`, `payment_allocations`, `orders.amount_paid_kobo`, `orders.payment_status`, and `order_events`.
- `orders.market_id`, `payments.market_id`, `payments.settlement_currency_code`, and `payments.fx_rate_to_settlement` preserve the original transaction currency context across future markets.

## Next.js 16 Notes

- `middleware.ts` is replaced by `src/proxy.ts`.
- `params` and `searchParams` are asynchronous Promises in App Router pages.
- `cacheComponents: true` and `partialPrefetching: true` are enabled in `next.config.ts`. Dynamic authenticated routes export `export const instant = false;` or wrap dynamic reads in `<Suspense>` boundaries.
- `SiteShell` now renders the async server `MarketSwitcher` inside `<Suspense>`. Pages that need client interactivity must keep `"use client"` components below `SiteShell` (e.g. `forgot-password/forgot-password-form.tsx`) instead of marking the whole page client, or the `server-only` market service enters the browser module graph.
