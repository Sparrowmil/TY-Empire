# TY Cosmetics & Beauty Empire — Market Management

> **Status:** Local only. Nigeria remains the sole commercially active market until payment, logistics, legal and customer-support readiness for another market are configured and verified.

## Market Model

- `markets` — country, base currency, locale, language, timezone, lifecycle status and default flag.
- `countries` — ISO country code, default currency/locale, dial code and `requires_postal_code`; postal-code fields are only required where applicable.
- `market_currencies` — display currencies enabled for a market (the base currency is always available; extra display currencies require explicit market prices).
- `market_settings` — per-market operational/legal readiness flags such as `compliance.legal_reviewed`, `compliance.support_ready`.
- `market_product_prices` — explicit customer prices per market/variant/currency, with cost/rule/FX snapshot links when priced through the global engine.
- `market_product_availability` — per-market product availability overrides (`is_available=false` blocks purchase in that market).
- `localized_products` / `market_return_policies` — localized copy and return policy content per market.
- `shipping_providers`, `shipping_zones`, `shipping_methods`, `shipping_rates` — configured delivery tables per market (no fabricated shipping quotes).
- `tax_rules`, `customs_rules` — configured tax/customs rules (no invented rates or customs policy).
- `payment_providers`, `payment_provider_currencies`, `payment_provider_configs` — provider capability/currency matrix and per-market/currency/environment configuration with non-secret `public_config`.
- `customer_profiles.preferred_market_id` — optional saved shopping-market preference for signed-in customers.

## Activation Policy and Guard

- A market cannot become `active` merely by changing its status. PostgreSQL trigger `markets_enforce_activation` calls `public.market_configuration_complete(market_id)` and rejects activation unless the market has:
  1. an active country and active base currency,
  2. an enabled `configured`/`verified` payment provider configuration for an active market currency with an active provider,
  3. an active shipping method with an active provider, and
  4. verified `compliance.legal_reviewed` and `compliance.support_ready` settings.
- New markets start as `draft`/`configuration_required`/`awaiting_provider_approval`/`testing`; do not activate every country at once.
- Nigeria (`nigeria`, country `NG`, base currency `NGN`) is the only seeded active default market. Its working Nigerian commerce implementation (catalogue, cart, checkout, Paystack NGN, Lagos/Nigeria-wide shipping zones/rates, manual bank transfer, orders, account flows) is preserved.

## Customer Market Selection

- `getMarketContext()` resolves the visitor's market from customer-confirmed cookies (`ty_market`, `ty_currency`), validated against active markets and enabled currencies with fallback to the active default market (or static Nigeria/NGN fallback). Request-time reads are wrapped in `io()` where needed for Cache Components.
- The storefront header/mobile drawer exposes a market/currency selector. Changing the country/market updates display currency, prices, localized availability, shipping and payment options **without duplicating the underlying product**. Canonical products remain single rows with per-market prices.
- IP/network country detection is advisory only; this codebase does not use IP geolocation as the authority for market, shipping or tax. No IP geolocation data is stored in customer profiles.
- Checkout destination (the selected delivery address) is authoritative for shipping zone/rates, tax and payment options. It may differ from the browsing market; checkout shows explicit configured/disabled states when the destination is not serviceable.
- `setMarketPreference` stores the chosen market on `customer_profiles.preferred_market_id` for authenticated users (guest choices remain cookie-only). Account → Profile exposes a **Shopping Market Preference** selector (`No saved preference` or an active market). If the saved preference/currency is not allowed, cookies fall back safely.

## Admin Market Management (`/admin/markets`)

Role-guarded staff module:
- `super_admin` / `store_manager`: create draft markets, lifecycle status updates (surface DB guard errors), default market switching, market currency enable/disable, shipping zones/methods/rates, market prices with currency-exponent decimal parsing, product availability, localized content/return policies, and compliance readiness checkboxes.
- `super_admin` alone: currency/country metadata, payment providers/currencies/configs (secrets rejected from public config; keys remain server env vars).
- `super_admin` / `finance_officer`: legacy `exchange_rates` snapshots, tax/customs rules.
- All staff roles have read access as configured; customers/anon cannot read management tables.

## Multi-Currency Checkout Integration

- Checkout lists only enabled/verified payment provider configs that support the active market and transaction currency. Disabling unsupported provider/currency combinations is enforced by config and adapter currency capabilities (`PaymentAdapter.supportedCurrencies`; Paystack currently verified for NGN only). Displaying a currency never implies a gateway can settle it.
- Paystack is the first Nigerian provider; future provider adapters register through `payment-adapters.ts`. Manual bank transfer is available as manual instructions with finance confirmation; manual adjustment is finance-only and never offered at checkout.
- Checkout recalculates all totals server-side from database prices/rules using exact minor-unit arithmetic, then creates the order/payment atomically via `create_checkout_order`.
- After order creation, `order_pricing_snapshots` records the immutable order currency, payment currency, provider code, item/unit/line amounts, tax context and FX references. Settlement currency is left null unless known/asserted by the gateway; original currency/amount are always preserved. Snapshots are insert-only for the application and reject updates at DB level.
- Browser redirects are never treated as payment confirmation; Paystack webhooks are HMAC-verified and idempotent.

## Adding a New Market (Checklist)

1. Create/verify currency metadata (`currencies`, `currency_metadata`) and country row (including `requires_postal_code` correctness).
2. Create market as draft with base currency and locale/timezone.
3. Configure market currencies, payment provider config(s) for supported currency, shipping zones/methods/rates and tax/customs rules from approved sources.
4. Provide market-specific customer prices via `/admin/supplier-hub/imports/[id]` pricing preview + approval + publish, or `/admin/markets`; approve them explicitly.
5. Complete legal review and customer-support readiness flags; verify provider credentials server-side.
6. Activate and test in `testing` before `active`; never bypass the DB activation guard.

## Documentation and Verification

- `docs/CURRENCY_AND_FX.md`, `docs/GLOBAL_PRICING_ENGINE.md` describe pricing/FX.
- Browser verification covered status-currency switching, unpriced items showing "Price on quotation" without silent conversion, tampered cookie fallback, checkout totals/payment options, profile preference persistence, and no horizontal overflow at desktop/mobile.
- Local DB integration tests cover market/RLS policies and checkout snapshot privacy/immutability.
