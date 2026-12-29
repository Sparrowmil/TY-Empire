# TY Cosmetics & Beauty Empire — Global Pricing Engine

> **Status:** Local implementation, verified with unit tests and local browser fixtures. No live supplier costs, exchange rates or market prices are fabricated in production data.

## Money Safety Rules

- Money is never represented with JavaScript floating point. All amounts are integer minor units (`bigint` in engines, `bigint`/`numeric` in PostgreSQL) with a configured per-currency exponent from 0 to 4 (`currencies.minor_unit_exponent`, `currency_metadata`).
- Exchange rates and ratios are parsed from decimal strings (`parseDecimalRate`) and multiplied/divided with BigInt scaling and explicit rounding (`divideRounded` in `src/lib/global-pricing.ts`).
- Supported rounding modes include half-away-from-zero (`half_up`), down/up, and optional rounding increments; defaults are deterministic and documented by the engine.
- Formatting/parsing helpers live in `src/lib/currency.ts` and render each currency using its exponent and symbol (for example NGN 2 decimals, JPY 0, KWD 3). Trailing insignificant zeros may be trimmed in display only; stored minor-unit values are never changed by formatting.

## Landed-Cost Calculation (`calculateLandedCost`)

The engine builds a complete private cost breakdown from supplier data and configured inputs (`src/lib/global-pricing.ts`), storing every step in `product_cost_calculations.breakdown` and `input_snapshot` via `serializeLandedCost`:

1. **Supplier goods:** supplier unit price (selected from MOQ-valid tiers or base price) converted from supplier currency to the reporting currency using the approved FX rate and FX buffer. MOQ is enforced; quantities below MOQ are rejected (`PriceEngineError`).
2. **Supplier pricing tiers:** choose the highest `min_quantity` tier that applies; tier snapshot is stored.
3. **China domestic shipping** (explicit minor-unit input, must come from approved data, never invented).
4. **International freight** (explicit input).
5. **Volumetric shipping** (explicit input).
6. **Insurance** (basis points applied to configured goods + shipping base).
7. **Duties/taxes** (fixed minor amount plus optional basis points on configured base; only user/admin-provided approved inputs — no invented customs rules or tax rates).
8. **Clearing costs** (explicit input).
9. **Local last-mile delivery** (explicit input).
10. **Payment processing fee:** basis points + fixed minor amount on the configured fee base.
11. **Service fee:** basis points + fixed minor amount on the configured fee base.
12. **Total landed cost:** exact sum of all lines.

All cost calculations are immutable snapshots (`cost_version` identity, insert/select grants only for staff; no update/delete access for application roles). `market_product_prices` links to the cost calculation used and the pricing rule version.

**Confidentiality:** the cost breakdown, supplier price, FX inputs and margin outputs are stored in staff-only tables (`product_cost_calculations`, `supplier_product_sources`, `supplier_price_history`, `pricing_alerts`) and are never exposed to storefront/customer queries or client components. Storefront pricing reads only `market_product_prices` / `product_variants`.

## Selling-Price Rules (`resolvePricingRule`, `calculateSellingPrice`)

Rules are versioned in `pricing_rule_versions`, each with a scope, optional scope reference, method, config, optional minimum margin, margin alert threshold and promotional discount. Only one active rule may exist per `(scope, scope_ref)`; deactivating and creating a new version preserves history. The active rule snapshot is copied onto market prices/pricing previews.

### Scope priority

`variant > product > category > market > global` — the most specific active rule wins.

### Methods (markup vs gross margin are distinct)

- **`percentage_markup`** — adds a percentage **on top of landed cost**. Config `basis_points` (e.g. 5000 = 50% markup → selling = cost × 1.50; gross margin = 33.33%).
- **`target_gross_margin`** — sets the **gross margin as a share of selling price**. Config `basis_points` (e.g. 4000 = 40% gross margin → selling = cost / (1 − 0.40) = cost / 0.60).
- **`fixed_fee`** — adds a fixed minor-unit fee to landed cost.
- **`minimum_profit`** — adds a fixed minimum profit and ensures configured minimum margin is met.
- **`manual_override`** — explicit currency/price override entered by authorized staff, still evaluated for alert/minimum margin warnings.
- **Promotional discount:** optional `promotional_discount_basis_points` lowers the customer selling price and records a `compare_at_price_minor` snapshot so the pre-promotion price is preserved.
- **Warnings:** `belowAlertThreshold`, `belowMinimumMargin` and warning messages are returned and shown in admin pricing preview.

### Multi-market selling price

`calculateSellingPrice` converts landed cost to the market currency using the reporting-to-market rate and market currency exponent (exact BigInt math), applies the selected rule in market currency, and returns selling price, compare-at price, cost in market currency, markup basis points and gross margin basis points. A single canonical product can have explicit prices in multiple markets/currencies (`market_product_prices` unique per market/variant/currency) rather than duplicate country-specific products.

## Approval and Market Price Workflow

1. Staging pricing preview requires active market, reporting currency, valid active FX rates, active rule and explicit cost inputs. The preview stores the market, rule version, FX and cost references without touching existing approved market prices.
2. Supplier price observations append to `supplier_price_history` and mark the preview stale if supplier price/currency/MOQ changed; approval blocks stale previews until recalculated.
3. On approval, the engine creates/updates a draft catalogue product and **inactive** market price rows; the approved selling price, currency, exchange rate/source, calculation timestamp, rule version and cost calculation are preserved on `market_product_prices`.
4. Publishing is a separate explicit action that activates the approved prices and product. No automatic publishing occurs.

## Margin Protection and Price Changes

- Approved retail prices are never rewritten by FX changes or supplier price changes.
- When FX rates, market rates, currency metadata or supplier prices change, `runMarginProtectionCheck` recalculates the current estimated landed cost from each cost snapshot using current FX/buffers and converts it to each market currency.
- It compares that cost against the **existing approved selling price** and computes the exact gross margin ratio (`ratioBasisPoints`). If the margin falls below the rule's alert threshold or configured minimum margin, it appends a `pricing_alerts` row (capturing current price, estimated landed cost, margin, threshold, reason) and notifies authorized staff (super_admin, finance_officer, store_manager). Alerts are idempotent per price/cost state and can be acknowledged/resolved/dismissed.
- Repricing requires explicit staff approval; the alert message states that the approved retail price was not changed.
- When an order is placed, `order_pricing_snapshots` preserves the order currency, payment currency, payment provider, item unit/line totals in minor units, tax/FX reference context and timestamp. Snapshot rows are append-only (database trigger rejects updates).

## Admin UI

`/admin/finance/exchange-rates` — Finance → Exchange Rates & Pricing:
- reporting currency and currency metadata controls
- record exchange rates with source, timestamp/manual override and buffer
- create/deactivate pricing rule versions (methods, markup vs margin explanation, thresholds, promo)
- review margin alerts and acknowledge/update status
- links back to supplier hub pricing previews/import detail

## Tests

- `src/lib/global-pricing.test.ts` — exact BigInt FX/buffer arithmetic, fractional rates, non-2 currency exponents (JPY), rounding increments, MOQ/tier selection, full landed-cost breakdown, markup vs margin distinction, fixed/minimum/manual-override/promo rules, multi-market conversion, rule priority, serialization, margin ratio including negative margin.
- `src/lib/currency.test.ts` — currency metadata/exponents, formatting/parsing, conversion.
- `src/lib/server/security-audit.test.ts` — ensures confidential tables stay excluded from client bundles and all tables have RLS.
- `tests/integration/local-db-global-hub.test.ts` — rule-scope uniqueness, append-only cost/history, exchange-rate constraints and RLS, margin alert permissions, order snapshot privacy/immutability.
