# TY Cosmetics & Beauty Empire — Currency and FX

> **Status:** Local implementation only. No live FX provider is configured; only manual rates with explicit source/timestamps are available. No conversion rates are hardcoded in application code.

## Currency Metadata (`currency_metadata`, `currencies`)

- ISO 4217 currency rows include symbol, name, `minor_unit_exponent` (0–4) and active status. `currency_metadata` adds reporting-currency controls and is the single source for reporting currency selection; a partial unique index enforces a single reporting currency.
- Supported/configured currencies include NGN, GHS, USD, GBP, EUR, CAD, AED, CNY and others from the seeded `currencies` table (including JPY etc. in tests); other ISO 4217 currencies can be added by authorized staff.
- Currencies are **not** assumed to have two decimal places. All parsing/formatting/conversion uses the configured exponent (`assertMinorUnitExponent`, `decimalStringToMinor`, `minorUnitsToDecimalString`, `formatMoney`).
- Reporting currency and currency metadata changes are restricted to `super_admin` / `finance_officer` writes; staff roles read; customers/anon have no access.

## Exchange-Rate Data

Two related, append-focused concepts exist:

1. **Legacy/reference `exchange_rates`** (created in the global markets foundation) — immutable reference snapshots (`base_currency_code`, `quote_currency_code`, `rate numeric(18,6)`, `source`, `effective_at`) used by market admin and pricing previews. Changing a rate never rewrites historical transactions or market prices.
2. **`market_exchange_rates`** (global pricing hub) — per-market rates with:
   - `base_currency_code`, `quote_currency_code` (must differ), `market_id`
   - `raw_rate numeric(20,10)`, `buffer_basis_points` (0–5000), `effective_rate numeric(20,10)` (positive)
   - `source` (required, non-blank), `source_effective_at`
   - `is_manual_override`, `notes`, `created_by`, `created_at`
   - finance/super_admin write, staff read (`super_admin`, `store_manager`, `sourcing_officer`, `finance_officer`); customer_support/customers/anon cannot read.

Rates are stored as decimal strings/numeric and parsed exactly; no JS floating point is used for financial calculations.

## FX Provider Policy

- `business_settings` key `fx.providers` records the approved provider registry:
  - `manual`: `available` — staff enter rate, source and timestamp manually.
  - `approved_fx_provider`: `not_configured` — no external FX provider credentials are configured on this deployment.
- The admin UI displays this honestly; no external provider is simulated or called. Adding a future approved provider requires server-side credentials and a documented integration; display of "pending approval"/"not configured" is not a connected state.
- Exchange rate entries must include a source describing provenance (e.g., manual entry note or provider name) and an effective timestamp; manual overrides are flagged.

## FX Buffers and Rounding

- A rate buffer in basis points can be applied during conversion (`convertMinorUnitsWithRate`) to protect against FX movement; the buffered effective rate is stored alongside the raw rate in `market_exchange_rates`.
- Conversion inputs: amount minor units, source exponent, target exponent, decimal string rate, optional buffer basis points, rounding mode (`half_up`, `down`, `up`, etc.) and optional rounding increment. Output is a BigInt minor-unit amount in target currency.
- Basis-point helpers (`applyBasisPoints`, `ratioBasisPoints`) use exact integer division with half-away-from-zero rounding by default.
- Example: ¥100.00 × 215.50 with 200 bps buffer = ₦21,981.00 exactly (2,198,100 kobo), with no floating-point drift.

## Snapshots and Historical Preservation

- Pricing previews and cost calculations store the FX rate value, source, effective timestamp, buffer, reporting currency and input snapshot (`product_cost_calculations`). Supplier price history is append-only (`supplier_price_history`).
- Market prices store `source_cost_calculation_id`, `pricing_rule_version_id`, `reporting_currency_code`, `exchange_rate`, `exchange_rate_source`, `exchange_rate_effective_at`, `price_calculated_at`, `margin_basis_points_at_approval` and `priced_by`.
- Changing an exchange rate never overwrites historical transactions or silently changes approved retail prices. `runMarginProtectionCheck` flags margin erosion for staff review instead.
- At checkout, `order_pricing_snapshots` captures order currency, payment currency, payment provider, item amounts in original currency minor units, tax configuration/lines, base/display currency, destination country and any FX rate references used. Settlement currency/exchange rate remain null unless explicitly asserted by the provider. The DB trigger `order_pricing_snapshots_immutable` rejects updates.
- Orders and payments retain their original currency and amount; historical records are never converted retroactively.

## Admin Experience (`/admin/finance/exchange-rates`)

- Configure reporting currency and currency metadata (exponent, symbol, active).
- Record FX rates between currency pairs with source, timestamp and manual override flag.
- Apply configured rate buffers and see effective rate previews.
- Create/deactivate global/market/category/product/variant pricing rules with markup/margin methods and thresholds.
- Review `pricing_alerts` and acknowledge/resolve; run margin protection when rates change.
- History tables show rate, source, timestamp and whether an approval threshold was triggered; notices explicitly state that existing prices were not overwritten.

## Tests

- `src/lib/currency.test.ts` — exponent validation, minor-unit formatting/parsing, conversion rounding.
- `src/lib/global-pricing.test.ts` — exact decimal-string FX conversions, buffers, exponents (including JPY 0-decimals), rounding increments, margin ratio.
- `tests/integration/local-db-global-hub.test.ts` — exchange-rate constraints (positive rates, buffer range, distinct pair), role access, margin alert permissions, snapshot privacy/immutability.
- `tests/integration/local-db-security-and-transactions.test.ts` — payment/order currency preservation and RLS.
- Browser E2E — recorded manual CNY/NGN and USD/NGN fixture rates, stress rate triggered margin alert without changing approved retail price.
