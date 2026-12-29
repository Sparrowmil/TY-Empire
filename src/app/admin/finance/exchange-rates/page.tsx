import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  createPricingRuleAction,
  deactivatePricingRuleAction,
  recordExchangeRateSnapshotAction,
  setReportingCurrencyAction,
  updateCurrencyMetadataAction,
  updatePricingAlertAction,
} from "./actions";
import {
  AdminCard,
  AdminField,
  AdminModuleHeader,
  AdminNotice,
  AdminTable,
  StatusPill,
  adminButtonClass,
  adminGhostButtonClass,
  adminInputClass,
  formatDateTime,
  statusTone,
} from "@/components/admin/admin-ui";
import { formatMoney, type CurrencyMeta } from "@/lib/currency";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { getReportingCurrency } from "@/lib/server/services/supplier-hub";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return value?.trim() ?? "";
}

function roundLabel(mode: string): string {
  if (mode === "up") return "Round up";
  if (mode === "down") return "Round down";
  return "Half away from zero";
}

function ruleConfigSummary(
  method: string,
  config: Json,
  ruleCurrency: string | null,
  reporting: CurrencyMeta,
): string {
  const obj = config && typeof config === "object" && !Array.isArray(config) ? (config as Record<string, unknown>) : {};
  if (method === "percentage_markup") {
    return `${Number(obj.basis_points ?? 0)} bps markup on landed cost (${(Number(obj.basis_points ?? 0) / 100).toFixed(2)}% added to cost)`;
  }
  if (method === "target_gross_margin") {
    return `${Number(obj.basis_points ?? 0)} bps target gross margin (margin = profit ÷ selling price)`;
  }
  if (method === "fixed_fee" || method === "minimum_profit") {
    const key = method === "fixed_fee" ? "fixed_minor" : "minimum_profit_minor";
    const raw = String(obj[key] ?? "0");
    const formatted = /^\d+$/.test(raw)
      ? formatMoney(BigInt(raw), reporting)
      : raw;
    return method === "fixed_fee" ? `${formatted} fixed fee added to cost` : `${formatted} minimum profit floor`;
  }
  if (method === "manual_override") {
    return `Manual override ${ruleCurrency ?? ""} ${String(obj.price_major ?? "")}`.trim();
  }
  return method;
}

export default async function ExchangeRatesAdminPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await io();
  const user = await getAuthenticatedUser();
  if (!user) redirect("/admin/login?next=/admin/finance/exchange-rates");

  const params = await searchParams;
  const notice = first(params.notice);
  const error = first(params.error);

  const supabase = await createClient();
  const [
    reporting,
    currenciesRes,
    metadataRes,
    ratesRes,
    rulesRes,
    alertsRes,
    marketsRes,
    categoriesRes,
    productsRes,
    variantsRes,
    fxSettingsRes,
    auditRes,
  ] = await Promise.all([
    getReportingCurrency(supabase),
    supabase
      .from("currencies")
      .select("code, numeric_code, name, symbol, minor_unit_exponent, is_active")
      .order("code"),
    supabase.from("currency_metadata").select("*"),
    supabase
      .from("exchange_rates")
      .select("id, base_currency_code, quote_currency_code, rate, source, effective_at, created_at")
      .order("effective_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("pricing_rule_versions")
      .select("*")
      .order("version", { ascending: false })
      .limit(50),
    supabase
      .from("pricing_alerts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30),
    supabase.from("markets").select("id, code, name, base_currency_code, status").order("name"),
    supabase.from("categories").select("id, name").order("name"),
    supabase.from("products").select("id, name").order("name").limit(200),
    supabase
      .from("product_variants")
      .select("id, sku, name, product_id")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("business_settings").select("key, value").eq("key", "fx.providers").maybeSingle(),
    supabase
      .from("audit_logs")
      .select("id, action, entity_type, entity_id, created_at")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const currencies = currenciesRes.data ?? [];
  const metadataByCode = new Map(
    (metadataRes.data ?? []).map((row) => [row.currency_code, row]),
  );
  const currencyMetaByCode = new Map<string, CurrencyMeta>(
    currencies.map((row) => [
      row.code,
      {
        code: row.code,
        name: row.name,
        symbol: row.symbol,
        minorUnitExponent: row.minor_unit_exponent,
      },
    ]),
  );
  const markets = marketsRes.data ?? [];
  const marketById = new Map(markets.map((row) => [row.id, row]));
  const categories = categoriesRes.data ?? [];
  const categoryById = new Map(categories.map((row) => [row.id, row]));
  const products = productsRes.data ?? [];
  const productById = new Map(products.map((row) => [row.id, row]));
  const variants = variantsRes.data ?? [];
  const variantById = new Map(variants.map((row) => [row.id, row]));
  const rates = ratesRes.data ?? [];
  const rules = rulesRes.data ?? [];
  const alerts = alertsRes.data ?? [];
  const auditLogs = (auditRes.data ?? []).filter(
    (row) => row.action.startsWith("fx.") || row.action.startsWith("pricing.") || row.action.startsWith("global_hub."),
  );

  let fxProviders: Array<{ key: string; status: string; notes: string }> = [
    { key: "manual", status: "available", notes: "Manual exchange-rate entry with audit log and timestamps." },
    {
      key: "approved_fx_provider",
      status: "not_configured",
      notes: "No approved automated FX data provider is configured or credited yet.",
    },
  ];
  const fxValue = fxSettingsRes.data?.value;
  if (fxValue && typeof fxValue === "object" && !Array.isArray(fxValue)) {
    const entries = Object.entries(fxValue as Record<string, unknown>).map(([key, value]) => {
      const obj = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
      return {
        key,
        status: String(obj.status ?? "unknown"),
        notes: String(obj.notes ?? ""),
      };
    });
    if (entries.length > 0) fxProviders = entries;
  }

  const ratePairOptions = currencies.filter((c) => c.is_active);

  return (
    <div className="space-y-6">
      <AdminModuleHeader
        eyebrow="Finance · Global Pricing Administration"
        title="Exchange Rates & Global Pricing"
        description="Configure reporting currency, per-currency precision/buffers/rounding, audited exchange-rate snapshots, versioned pricing rules and margin alerts. No conversion rates are hardcoded and approved retail prices are never silently changed."
        actions={
          <>
            <Link href="/admin/supplier-hub/discovery" className={adminGhostButtonClass}>
              Supplier Hub
            </Link>
            <Link href="/admin/markets" className={adminGhostButtonClass}>
              Markets
            </Link>
          </>
        }
      />
      <AdminNotice notice={notice} error={error} />

      <div className="grid gap-6 xl:grid-cols-3">
        <AdminCard
          title="Reporting currency"
          description="All landed-cost calculations report in this currency. Changing it does not rewrite historical cost or price snapshots."
        >
          <p className="text-xs text-pure/60">
            Current reporting currency:{" "}
            <span className="font-semibold text-pure">
              {reporting.code} — {reporting.name} ({reporting.symbol})
            </span>
          </p>
          <form action={setReportingCurrencyAction} className="mt-3 space-y-3">
            <AdminField label="Set reporting currency">
              <select
                name="reportingCurrencyCode"
                defaultValue={reporting.code}
                className={adminInputClass}
              >
                {currencies.map((currency) => (
                  <option key={currency.code} value={currency.code}>
                    {currency.code} — {currency.name}
                  </option>
                ))}
              </select>
            </AdminField>
            <button type="submit" className={adminButtonClass}>
              Save reporting currency
            </button>
          </form>
        </AdminCard>

        <AdminCard
          title="FX data provider policy"
          description="Only manual rates and approved, configured providers are permitted. No provider is connected until approved."
        >
          <ul className="space-y-3">
            {fxProviders.map((provider) => (
              <li key={provider.key} className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-pure/80">{provider.key}</span>
                  <StatusPill
                    status={provider.status}
                    tone={provider.status === "available" ? "green" : provider.status === "not_configured" ? "amber" : "neutral"}
                  />
                </div>
                <p className="mt-1 text-[11px] leading-5 text-pure/50">{provider.notes}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] leading-5 text-pure/40">
            No automated FX provider credentials are stored in this interface. Never hardcode
            exchange rates in application code.
          </p>
        </AdminCard>

        <AdminCard
          title="Currency precision rules"
          description="Currencies do not all use two decimals. Minor-unit exponent comes from ISO currency metadata; display precision, buffers and rounding are configured per currency."
        >
          <ul className="space-y-2 text-[11px] text-pure/60">
            <li>
              <span className="text-pure/80">Supplier → reporting:</span> uses reporting
              currency&apos;s buffer and rounding.
            </li>
            <li>
              <span className="text-pure/80">Reporting → market:</span> uses market currency&apos;s
              buffer, rounding mode and increment.
            </li>
            <li>
              <span className="text-pure/80">Arithmetic:</span> exact integer/decimal math, never
              JS floating point for money.
            </li>
          </ul>
        </AdminCard>
      </div>

      <AdminCard
        title="Currency metadata"
        description="Configure which currencies are accepted as supplier or market currencies, their display precision, rate buffers and rounding. Changes are audited and trigger a margin check without repricing."
      >
        <div className="grid gap-3 lg:grid-cols-2">
          {currencies.map((currency) => {
            const meta = metadataByCode.get(currency.code);
            const isReporting = meta?.is_reporting_currency ?? false;
            return (
              <details
                key={currency.code}
                className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 open:bg-white/[0.035]"
              >
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-pure">
                    {currency.code} — {currency.name}{" "}
                    <span className="font-normal text-pure/45">
                      ({currency.symbol}, {currency.minor_unit_exponent} dp)
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {isReporting ? <StatusPill status="reporting" tone="green" /> : null}
                    {meta?.is_supplier_currency ? <StatusPill status="supplier" tone="purple" /> : null}
                    {meta?.is_market_currency ? <StatusPill status="market" tone="blue" /> : null}
                    <StatusPill
                      status={`buffer ${meta?.buffer_basis_points ?? 0} bps`}
                      tone="neutral"
                    />
                  </span>
                </summary>
                <form action={updateCurrencyMetadataAction} className="mt-4 space-y-3">
                  <input type="hidden" name="currencyCode" value={currency.code} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <AdminField label="Display precision (0–4)">
                      <input
                        name="displayPrecision"
                        inputMode="numeric"
                        defaultValue={meta?.display_precision ?? currency.minor_unit_exponent}
                        className={adminInputClass}
                      />
                    </AdminField>
                    <AdminField label="Rate buffer (basis points, 0–5000)">
                      <input
                        name="bufferBasisPoints"
                        inputMode="numeric"
                        defaultValue={meta?.buffer_basis_points ?? 0}
                        className={adminInputClass}
                      />
                    </AdminField>
                    <AdminField label="Rounding mode">
                      <select
                        name="roundingMode"
                        defaultValue={meta?.rounding_mode ?? "half_up"}
                        className={adminInputClass}
                      >
                        <option value="half_up">{roundLabel("half_up")}</option>
                        <option value="up">{roundLabel("up")}</option>
                        <option value="down">{roundLabel("down")}</option>
                      </select>
                    </AdminField>
                    <AdminField label="Rounding increment (minor units)">
                      <input
                        name="roundingIncrementMinor"
                        inputMode="numeric"
                        defaultValue={meta?.rounding_increment_minor ?? 1}
                        className={adminInputClass}
                      />
                    </AdminField>
                  </div>
                  <div className="flex flex-wrap gap-4 text-[11px] text-pure/70">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        name="isSupplierCurrency"
                        defaultChecked={meta?.is_supplier_currency ?? false}
                      />
                      Supplier currency
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        name="isMarketCurrency"
                        defaultChecked={meta?.is_market_currency ?? false}
                      />
                      Market currency
                    </label>
                  </div>
                  <button type="submit" className={adminButtonClass}>
                    Save {currency.code} settings
                  </button>
                </form>
              </details>
            );
          })}
        </div>
      </AdminCard>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <AdminCard
          title="Record exchange-rate snapshot"
          description="Append-only historical snapshots with source, timestamp and audit trail. A new rate triggers margin protection checks but never changes approved retail prices or historical orders."
        >
          <form action={recordExchangeRateSnapshotAction} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <AdminField label="Base currency (from)">
                <select name="baseCurrencyCode" defaultValue="CNY" className={adminInputClass}>
                  {ratePairOptions.map((currency) => (
                    <option key={currency.code} value={currency.code}>
                      {currency.code} — {currency.name}
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label="Quote currency (to)">
                <select name="quoteCurrencyCode" defaultValue="NGN" className={adminInputClass}>
                  {ratePairOptions.map((currency) => (
                    <option key={currency.code} value={currency.code}>
                      {currency.code} — {currency.name}
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label="Rate (1 base = ? quote)" hint="Decimal string, up to 10 decimal places.">
                <input
                  name="rate"
                  required
                  inputMode="decimal"
                  placeholder="e.g. 225.50"
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Source" hint="Approved provider name or manual reference. Never fabricate a provider.">
                <input
                  name="source"
                  required
                  maxLength={120}
                  placeholder="e.g. Manual treasury entry"
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Effective at (optional)">
                <input name="effectiveAt" type="datetime-local" className={adminInputClass} />
              </AdminField>
              <AdminField label="Notes (optional)">
                <input name="notes" maxLength={500} className={adminInputClass} />
              </AdminField>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-pure/70">
              <input type="checkbox" name="isManualOverride" />
              Mark as manual override
            </label>
            <button type="submit" className={adminButtonClass}>
              Record exchange rate
            </button>
          </form>

          <div className="mt-5">
            <h3 className="mb-2 text-xs font-semibold text-pure/80">Rate history</h3>
            <AdminTable
              headers={["Pair", "Rate", "Source", "Effective", "Recorded"]}
              empty="No exchange rates recorded yet. Pricing requires real recorded rates."
              minWidthClass="min-w-[560px]"
            >
              {rates.map((rate) => (
                <tr key={rate.id}>
                  <td className="px-3 py-2 font-mono text-[11px] text-pure/80">
                    {rate.base_currency_code}/{rate.quote_currency_code}
                  </td>
                  <td className="px-3 py-2 text-pure/85">{String(rate.rate)}</td>
                  <td className="max-w-[200px] px-3 py-2 text-pure/60">
                    <span className="line-clamp-2">{rate.source}</span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-pure/50">
                    {formatDateTime(rate.effective_at)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-pure/45">
                    {formatDateTime(rate.created_at)}
                  </td>
                </tr>
              ))}
            </AdminTable>
          </div>
        </AdminCard>

        <AdminCard
          title="Create pricing rule version"
          description="Rules apply by specificity: variant > product > category > market > global. Markup vs margin: 50% markup on cost = 33.33% gross margin. Creating a rule deactivates the previous active rule for the same exact target and never changes approved prices."
        >
          <form action={createPricingRuleAction} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <AdminField label="Rule name">
                <input name="name" required maxLength={120} className={adminInputClass} />
              </AdminField>
              <AdminField label="Scope">
                <select name="scope" defaultValue="global" className={adminInputClass}>
                  <option value="global">Global (fallback)</option>
                  <option value="market">Market</option>
                  <option value="category">Category</option>
                  <option value="product">Product</option>
                  <option value="variant">Variant</option>
                </select>
              </AdminField>
            </div>
            <AdminField
              label="Scope record (required unless global)"
              hint="For market/category/product/variant scopes, select the target. Platform IDs are shown where names are unavailable."
            >
              <select name="scopeRef" defaultValue="" className={adminInputClass}>
                <option value="">— Global / choose target —</option>
                <optgroup label="Markets">
                  {markets.map((market) => (
                    <option key={`market-${market.id}`} value={market.id}>
                      Market: {market.name} ({market.code}, {market.status})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Categories">
                  {categories.map((category) => (
                    <option key={`category-${category.id}`} value={category.id}>
                      Category: {category.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Products">
                  {products.map((product) => (
                    <option key={`product-${product.id}`} value={product.id}>
                      Product: {product.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Variants">
                  {variants.map((variant) => (
                    <option key={`variant-${variant.id}`} value={variant.id}>
                      Variant: {variant.sku} — {variant.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </AdminField>
            <div className="grid gap-3 sm:grid-cols-2">
              <AdminField label="Method">
                <select name="method" defaultValue="percentage_markup" className={adminInputClass}>
                  <option value="percentage_markup">Percentage markup on cost</option>
                  <option value="target_gross_margin">Target gross margin</option>
                  <option value="fixed_fee">Fixed fee added to cost</option>
                  <option value="minimum_profit">Minimum profit floor</option>
                  <option value="manual_override">Manual price override</option>
                </select>
              </AdminField>
              <AdminField label="Basis points (markup / target margin)" hint="100 bps = 1%. Markup 5000 = +50% on cost. Target margin 4000 = 40% gross margin.">
                <input
                  name="basisPoints"
                  inputMode="numeric"
                  placeholder="e.g. 4000"
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField
                label={`Money value (${reporting.code} major units)`}
                hint="Used for fixed fee, minimum profit, or manual override price."
              >
                <input
                  name="moneyValue"
                  inputMode="decimal"
                  placeholder="e.g. 2500.00"
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Manual override currency" hint="Required only for manual override; must match the market price currency.">
                <select name="ruleCurrencyCode" defaultValue="" className={adminInputClass}>
                  <option value="">—</option>
                  {ratePairOptions.map((currency) => (
                    <option key={currency.code} value={currency.code}>
                      {currency.code} — {currency.name}
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label="Promotional discount bps (0–9000)" hint="Applied to selling price with compare-at snapshot retained.">
                <input
                  name="promotionalDiscountBasisPoints"
                  inputMode="numeric"
                  defaultValue={0}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Margin alert threshold bps" hint="Flag prices whose gross margin falls below this.">
                <input
                  name="marginAlertThresholdBasisPoints"
                  inputMode="numeric"
                  defaultValue={1500}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Minimum margin bps (optional)">
                <input name="minimumMarginBasisPoints" inputMode="numeric" className={adminInputClass} />
              </AdminField>
              <AdminField label="Notes (optional)">
                <input name="notes" maxLength={500} className={adminInputClass} />
              </AdminField>
            </div>
            <button type="submit" className={adminButtonClass}>
              Create rule version
            </button>
          </form>

          <div className="mt-5">
            <h3 className="mb-2 text-xs font-semibold text-pure/80">Rule versions</h3>
            <AdminTable
              headers={["Version", "Rule", "Scope", "Method", "Config", "Thresholds", "Status", ""]}
              empty="No pricing rules yet. Create a global fallback rule before pricing imports."
              minWidthClass="min-w-[900px]"
            >
              {rules.map((rule) => {
                const scopeTarget =
                  rule.scope === "market"
                    ? marketById.get(rule.scope_ref ?? "")?.name
                    : rule.scope === "category"
                      ? categoryById.get(rule.scope_ref ?? "")?.name
                      : rule.scope === "product"
                        ? productById.get(rule.scope_ref ?? "")?.name
                        : rule.scope === "variant"
                          ? variantById.get(rule.scope_ref ?? "")?.sku
                          : null;
                return (
                  <tr key={rule.id}>
                    <td className="px-3 py-2 text-pure/75">#{rule.version}</td>
                    <td className="px-3 py-2 text-pure/85">{rule.name}</td>
                    <td className="px-3 py-2 text-pure/70">
                      {rule.scope}
                      {scopeTarget ? <span className="block text-[10px] text-pure/45">{scopeTarget}</span> : null}
                    </td>
                    <td className="px-3 py-2 text-pure/75">{rule.method.replaceAll("_", " ")}</td>
                    <td className="max-w-[260px] px-3 py-2 text-[11px] text-pure/60">
                      {ruleConfigSummary(rule.method, rule.config, rule.currency_code, reporting)}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-pure/60">
                      Alert {rule.margin_alert_threshold_basis_points} bps
                      <span className="block">
                        Min {rule.minimum_margin_basis_points === null ? "—" : `${rule.minimum_margin_basis_points} bps`} · Promo{" "}
                        {rule.promotional_discount_basis_points} bps
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <StatusPill status={rule.is_active ? "active" : "inactive"} tone={rule.is_active ? "green" : "neutral"} />
                    </td>
                    <td className="px-3 py-2">
                      {rule.is_active ? (
                        <form action={deactivatePricingRuleAction}>
                          <input type="hidden" name="ruleId" value={rule.id} />
                          <button type="submit" className={adminGhostButtonClass}>
                            Deactivate
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </AdminTable>
          </div>
        </AdminCard>
      </div>

      <AdminCard
        title="Pricing alerts & margin protection"
        description="Triggered automatically when FX snapshots, supplier price observations or currency buffers reduce an approved product's estimated margin below configured thresholds. Staff are notified; no approved retail price is changed automatically."
      >
        <AdminTable
          headers={["Raised", "Product / variant", "Market & currency", "Current / estimate", "Margin vs threshold", "Reason", "Status", "Action"]}
          empty="No pricing alerts. Alerts appear when FX or supplier cost changes threaten margins on priced products."
          minWidthClass="min-w-[1180px]"
        >
          {alerts.map((alert) => {
            const meta = currencyMetaByCode.get(alert.currency_code);
            const market = alert.market_id ? marketById.get(alert.market_id) : undefined;
            const variant = alert.variant_id ? variantById.get(alert.variant_id) : undefined;
            const product = variant ? productById.get(variant.product_id) : null;
            return (
              <tr key={alert.id}>
                <td className="px-3 py-2 align-top whitespace-nowrap text-pure/50">
                  {formatDateTime(alert.created_at)}
                </td>
                <td className="px-3 py-2 align-top text-pure/80">
                  {product?.name ?? "—"}
                  <span className="block text-[10px] text-pure/45">{variant?.sku ?? alert.variant_id}</span>
                </td>
                <td className="px-3 py-2 align-top text-pure/70">
                  {market?.name ?? alert.market_id}
                  <span className="block text-[10px] text-pure/45">{alert.currency_code}</span>
                </td>
                <td className="px-3 py-2 align-top text-pure/80">
                  {meta && alert.current_price_minor !== null
                    ? formatMoney(BigInt(alert.current_price_minor), meta)
                    : (alert.current_price_minor ?? "—")}
                  <span className="block text-[10px] text-pure/45">
                    est.{" "}
                    {meta && alert.estimated_price_minor !== null
                      ? formatMoney(BigInt(alert.estimated_price_minor), meta)
                      : (alert.estimated_price_minor ?? "—")}
                  </span>
                </td>
                <td className="px-3 py-2 align-top text-pure/80">
                  {(alert.margin_basis_points / 100).toFixed(2)}%
                  <span className="block text-[10px] text-pure/45">
                    threshold {(alert.threshold_basis_points / 100).toFixed(2)}%
                  </span>
                </td>
                <td className="max-w-[260px] px-3 py-2 align-top text-[11px] leading-4 text-pure/55">
                  {alert.reason}
                </td>
                <td className="px-3 py-2 align-top">
                  <StatusPill status={alert.status} tone={statusTone(alert.status)} />
                </td>
                <td className="px-3 py-2 align-top">
                  {alert.status === "open" || alert.status === "acknowledged" ? (
                    <form action={updatePricingAlertAction} className="min-w-[190px] space-y-2">
                      <input type="hidden" name="alertId" value={alert.id} />
                      <select name="alertAction" defaultValue="acknowledged" className={adminInputClass}>
                        <option value="acknowledged">Acknowledge</option>
                        <option value="resolved">Resolve</option>
                        <option value="dismissed">Dismiss</option>
                      </select>
                      <input
                        name="resolutionNote"
                        placeholder="Resolution note"
                        maxLength={500}
                        className={adminInputClass}
                      />
                      <button type="submit" className={adminGhostButtonClass}>
                        Update alert
                      </button>
                    </form>
                  ) : (
                    <span className="text-[10px] text-pure/45">{alert.resolution_note || "—"}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </AdminTable>
      </AdminCard>

      <AdminCard
        title="Audit trail (FX & pricing)"
        description="Manual FX, currency metadata, rule versions and alert changes are audit-logged. Full audit logs remain restricted to super admins."
      >
        <AdminTable
          headers={["When", "Action", "Entity", "Record"]}
          empty="No FX or pricing audit entries visible."
          minWidthClass="min-w-[520px]"
        >
          {auditLogs.map((row) => (
            <tr key={row.id}>
              <td className="px-3 py-2 whitespace-nowrap text-pure/50">
                {formatDateTime(row.created_at)}
              </td>
              <td className="px-3 py-2 font-mono text-[11px] text-pure/75">{row.action}</td>
              <td className="px-3 py-2 text-pure/65">{row.entity_type}</td>
              <td className="px-3 py-2 font-mono text-[10px] text-pure/45">{row.entity_id ?? "—"}</td>
            </tr>
          ))}
        </AdminTable>
      </AdminCard>
    </div>
  );
}
