import { redirect } from "next/navigation";
import { AdminShell } from "@/components/layout/admin-shell";
import {
  addMarketCurrencyAction,
  createMarketAction,
  createShippingMethodAction,
  createShippingRateAction,
  createShippingZoneAction,
  recordExchangeRateAction,
  removeMarketCurrencyAction,
  setDefaultMarketAction,
  setProductAvailabilityAction,
  updateComplianceAction,
  updateMarketStatusAction,
  upsertMarketPriceAction,
  upsertPaymentProviderConfigAction,
} from "@/app/admin/markets/actions";
import { STAFF_ROLES } from "@/lib/constants";
import { formatMoney, type CurrencyMeta } from "@/lib/currency";
import {
  AuthorizationError,
  getAuthenticatedUser,
  requireUserRole,
} from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";
import type {
  Json,
  MarketStatus,
  ProviderConfigStatus,
  UserRole,
} from "@/lib/supabase/database.types";

export const instant = false;

const MARKET_STATUS_OPTIONS: readonly MarketStatus[] = [
  "draft",
  "configuration_required",
  "awaiting_provider_approval",
  "testing",
  "active",
  "suspended",
];

const PROVIDER_STATUS_OPTIONS: readonly ProviderConfigStatus[] = [
  "not_configured",
  "awaiting_approval",
  "testing",
  "configured",
  "verified",
  "disabled",
];

const ORIGIN_TYPE_OPTIONS = [
  "warehouse",
  "supplier_direct",
  "third_party",
  "unassigned",
] as const;

const INCOTERM_OPTIONS = ["DDP", "DAP", "DDU", "EXW", "FOB", "CIF"] as const;

const inputClass =
  "w-full border border-line bg-pure px-2.5 py-2 text-xs text-charcoal focus:border-bronze focus:outline-none";
const labelClass =
  "block text-[10px] font-semibold tracking-[0.12em] text-stone uppercase";
const smallButtonClass =
  "inline-flex items-center border border-charcoal bg-charcoal px-3 py-2 text-[10px] font-semibold tracking-[0.14em] text-pure uppercase hover:bg-bronze disabled:opacity-50";

function statusBadgeClass(status: MarketStatus): string {
  switch (status) {
    case "active":
      return "border-emerald-300 bg-emerald-50 text-emerald-800";
    case "suspended":
      return "border-red-300 bg-red-50 text-red-800";
    case "testing":
    case "awaiting_provider_approval":
      return "border-amber-300 bg-amber-50 text-amber-900";
    default:
      return "border-line bg-ivory text-stone";
  }
}

function formatStatusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function isVerifiedSetting(value: Json | undefined): boolean {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (value as Record<string, Json>).verified === true
  );
}

function settingNote(value: Json | undefined): string {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const note = (value as Record<string, Json>).note;
    if (typeof note === "string") return note;
  }
  return "";
}

type MarketRow = {
  id: string;
  code: string;
  name: string;
  country_code: string;
  base_currency_code: string;
  locale: string;
  language_code: string;
  timezone: string;
  status: MarketStatus;
  is_default: boolean;
};

type CurrencyRow = {
  code: string;
  name: string;
  symbol: string;
  minor_unit_exponent: number;
  is_active: boolean;
};

type CountryRow = {
  code: string;
  name: string;
  default_currency_code: string;
  default_locale: string;
  requires_postal_code: boolean;
  is_active: boolean;
};

type MarketCurrencyRow = {
  market_id: string;
  currency_code: string;
  is_default: boolean;
  is_active: boolean;
  display_order: number;
};

type SettingRow = { market_id: string; key: string; value: Json };

type PaymentConfigRow = {
  id: string;
  market_id: string;
  provider_code: string;
  currency_code: string;
  environment: "test" | "live";
  is_enabled: boolean;
  status: ProviderConfigStatus;
  public_config: Json;
};

type PaymentProviderRow = {
  code: string;
  name: string;
  adapter_key: string;
  is_active: boolean;
};

type ProviderCurrencyRow = { provider_code: string; currency_code: string };

type ShippingProviderRow = {
  code: string;
  name: string;
  provider_type: "manual" | "api";
  adapter_key: string | null;
  is_active: boolean;
};

type ZoneRow = {
  id: string;
  market_id: string;
  code: string;
  name: string;
  regions: string[];
  is_active: boolean;
};

type MethodRow = {
  id: string;
  market_id: string;
  provider_code: string;
  code: string;
  name: string;
  service_level: string;
  origin_type: string;
  incoterm: string | null;
  estimated_days_min: number | null;
  estimated_days_max: number | null;
  is_active: boolean;
};

type RateRow = {
  id: string;
  method_id: string;
  zone_id: string;
  currency_code: string;
  min_weight_grams: number;
  max_weight_grams: number | null;
  base_price_minor: number | string;
  per_kg_minor: number | string;
  is_active: boolean;
};

type PriceRow = {
  id: string;
  market_id: string;
  variant_id: string;
  currency_code: string;
  selling_price_minor: number | string;
  compare_at_price_minor: number | string | null;
  tax_inclusive: boolean;
  is_active: boolean;
  product_variants: { name: string; sku: string } | null;
};

type VariantRow = {
  id: string;
  sku: string;
  name: string;
  products: { name: string } | null;
};

type ProductRow = { id: string; name: string; slug: string };

type AvailabilityRow = {
  market_id: string;
  product_id: string;
  is_available: boolean;
  availability_note: string | null;
};

type ExchangeRateRow = {
  id: string;
  base_currency_code: string;
  quote_currency_code: string;
  rate: number | string;
  source: string;
  effective_at: string;
  created_at: string;
};

export default async function AdminMarketsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/admin/login?next=/admin/markets");
  }

  let role: UserRole;
  try {
    const auth = await requireUserRole(STAFF_ROLES);
    role = auth.role;
  } catch (error) {
    if (error instanceof AuthorizationError) {
      redirect("/admin/login?error=not_authorized");
    }
    throw error;
  }

  const canManageMarkets = role === "super_admin" || role === "store_manager";
  const canManagePayments = role === "super_admin";
  const canManageFinance = role === "super_admin" || role === "finance_officer";
  const canReadFinance =
    canManageFinance || role === "store_manager" || role === "sourcing_officer";

  const supabase = await createClient();

  const [
    marketsRes,
    countriesRes,
    currenciesRes,
    marketCurrenciesRes,
    settingsRes,
    paymentProvidersRes,
    providerCurrenciesRes,
    paymentConfigsRes,
    shippingProvidersRes,
    zonesRes,
    methodsRes,
    ratesRes,
    pricesRes,
    variantsRes,
    productsRes,
    availabilityRes,
    fxRes,
  ] = await Promise.all([
    supabase
      .from("markets")
      .select("id, code, name, country_code, base_currency_code, locale, language_code, timezone, status, is_default")
      .order("is_default", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("countries")
      .select("code, name, default_currency_code, default_locale, requires_postal_code, is_active")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("currencies")
      .select("code, name, symbol, minor_unit_exponent, is_active")
      .eq("is_active", true)
      .order("code", { ascending: true }),
    supabase
      .from("market_currencies")
      .select("market_id, currency_code, is_default, is_active, display_order")
      .order("display_order", { ascending: true }),
    supabase
      .from("market_settings")
      .select("market_id, key, value")
      .in("key", ["compliance.legal_reviewed", "compliance.support_ready"]),
    supabase
      .from("payment_providers")
      .select("code, name, adapter_key, is_active")
      .order("name", { ascending: true }),
    supabase.from("payment_provider_currencies").select("provider_code, currency_code"),
    supabase
      .from("payment_provider_configs")
      .select("id, market_id, provider_code, currency_code, environment, is_enabled, status, public_config")
      .order("created_at", { ascending: true }),
    supabase
      .from("shipping_providers")
      .select("code, name, provider_type, adapter_key, is_active")
      .order("name", { ascending: true }),
    supabase
      .from("shipping_zones")
      .select("id, market_id, code, name, regions, is_active")
      .order("created_at", { ascending: true }),
    supabase
      .from("shipping_methods")
      .select("id, market_id, provider_code, code, name, service_level, origin_type, incoterm, estimated_days_min, estimated_days_max, is_active")
      .order("created_at", { ascending: true }),
    supabase
      .from("shipping_rates")
      .select("id, method_id, zone_id, currency_code, min_weight_grams, max_weight_grams, base_price_minor, per_kg_minor, is_active")
      .order("created_at", { ascending: true }),
    supabase
      .from("market_product_prices")
      .select("id, market_id, variant_id, currency_code, selling_price_minor, compare_at_price_minor, tax_inclusive, is_active, product_variants(name, sku)")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("product_variants")
      .select("id, sku, name, products(name)")
      .eq("is_active", true)
      .order("sku", { ascending: true })
      .limit(500),
    supabase
      .from("products")
      .select("id, name, slug")
      .order("name", { ascending: true })
      .limit(500),
    supabase
      .from("market_product_availability")
      .select("market_id, product_id, is_available, availability_note")
      .limit(2000),
    canReadFinance
      ? supabase
          .from("exchange_rates")
          .select("id, base_currency_code, quote_currency_code, rate, source, effective_at, created_at")
          .order("effective_at", { ascending: false })
          .limit(25)
      : Promise.resolve({ data: [] as ExchangeRateRow[] }),
  ]);

  const params = await searchParams;
  const markets = (marketsRes.data ?? []) as unknown as MarketRow[];
  const countries = (countriesRes.data ?? []) as unknown as CountryRow[];
  const currencies = (currenciesRes.data ?? []) as unknown as CurrencyRow[];
  const marketCurrencies = (marketCurrenciesRes.data ?? []) as unknown as MarketCurrencyRow[];
  const settings = (settingsRes.data ?? []) as unknown as SettingRow[];
  const paymentProviders = (paymentProvidersRes.data ?? []) as unknown as PaymentProviderRow[];
  const providerCurrencies = (providerCurrenciesRes.data ?? []) as unknown as ProviderCurrencyRow[];
  const paymentConfigs = (paymentConfigsRes.data ?? []) as unknown as PaymentConfigRow[];
  const shippingProviders = (shippingProvidersRes.data ?? []) as unknown as ShippingProviderRow[];
  const zones = (zonesRes.data ?? []) as unknown as ZoneRow[];
  const methods = (methodsRes.data ?? []) as unknown as MethodRow[];
  const rates = (ratesRes.data ?? []) as unknown as RateRow[];
  const prices = (pricesRes.data ?? []) as unknown as PriceRow[];
  const variants = (variantsRes.data ?? []) as unknown as VariantRow[];
  const products = (productsRes.data ?? []) as unknown as ProductRow[];
  const availability = (availabilityRes.data ?? []) as unknown as AvailabilityRow[];
  const exchangeRates = (fxRes.data ?? []) as unknown as ExchangeRateRow[];

  const countriesByCode = new Map(countries.map((c) => [c.code, c]));
  const currenciesByCode = new Map(currencies.map((c) => [c.code, c]));
  const paymentProvidersByCode = new Map(paymentProviders.map((p) => [p.code, p]));
  const shippingProvidersByCode = new Map(shippingProviders.map((p) => [p.code, p]));
  const variantsById = new Map(variants.map((v) => [v.id, v]));
  const methodsById = new Map(methods.map((m) => [m.id, m]));
  const zonesById = new Map(zones.map((z) => [z.id, z]));
  const productsById = new Map(products.map((p) => [p.id, p]));

  const currencyMeta = (code: string): CurrencyMeta => {
    const row = currenciesByCode.get(code);
    return {
      code,
      name: row?.name ?? code,
      symbol: row?.symbol ?? code,
      minorUnitExponent: row?.minor_unit_exponent ?? 2,
    };
  };

  const activeProviderCurrencies = new Set(
    providerCurrencies.map((pc) => `${pc.provider_code}:${pc.currency_code}`),
  );

  const legalPlaceholderCountry = countries[0]?.code ?? "NG";
  const defaultCurrencyCode = countries[0]?.default_currency_code ?? "NGN";

  return (
    <AdminShell>
      <div className="mx-auto max-w-7xl rounded-2xl bg-ivory p-5 text-charcoal sm:p-8">
        <div className="mb-8">
          <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
            Global Commerce
          </p>
          <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal">
            Market Management
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-stone">
            Markets become commercially active only when payment, shipping,
            legal review, and customer support readiness are all verified. The
            database enforces this activation guard; secrets are never stored in
            this interface.
          </p>
        </div>

        {params.notice ? (
          <p
            role="status"
            className="mb-6 border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
          >
            {params.notice}
          </p>
        ) : null}
        {params.error ? (
          <p
            role="alert"
            className="mb-6 border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900"
          >
            {params.error}
          </p>
        ) : null}

        {canManageMarkets ? (
          <section className="mb-10 border border-line bg-pure p-6">
            <h2 className="font-serif text-2xl text-charcoal">Create Market</h2>
            <p className="mt-1 text-xs text-stone">
              New markets always start as drafts. Nigeria is the initial live
              market; activate additional markets only after approvals and
              testing.
            </p>
            <form action={createMarketAction} className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className={labelClass}>
                Market code
                <input
                  name="code"
                  required
                  placeholder="united-kingdom"
                  pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <label className={labelClass}>
                Market name
                <input name="name" required placeholder="United Kingdom" className={`mt-1 ${inputClass}`} />
              </label>
              <label className={labelClass}>
                Country
                <select name="countryCode" required defaultValue={legalPlaceholderCountry} className={`mt-1 ${inputClass}`}>
                  {countries.map((country) => (
                    <option key={country.code} value={country.code}>
                      {country.name} ({country.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Base currency
                <select name="baseCurrencyCode" required defaultValue={defaultCurrencyCode} className={`mt-1 ${inputClass}`}>
                  {currencies.map((currency) => (
                    <option key={currency.code} value={currency.code}>
                      {currency.code} — {currency.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Locale (optional)
                <input name="locale" placeholder="Derived from country if blank" className={`mt-1 ${inputClass}`} />
              </label>
              <label className={labelClass}>
                Language
                <input name="languageCode" defaultValue="en" className={`mt-1 ${inputClass}`} />
              </label>
              <label className={labelClass}>
                Timezone
                <input name="timezone" defaultValue="UTC" className={`mt-1 ${inputClass}`} />
              </label>
              <div className="flex items-end">
                <button type="submit" className={smallButtonClass}>
                  Create Draft Market
                </button>
              </div>
            </form>
          </section>
        ) : (
          <p className="mb-8 border border-line bg-pure px-4 py-3 text-xs text-stone">
            Your role can view market configuration but cannot modify it.
          </p>
        )}

        <div className="space-y-8">
          {markets.map((market) => {
            const marketCurrencyRows = marketCurrencies.filter((mc) => mc.market_id === market.id);
            const activeCurrencies = marketCurrencyRows.filter((mc) => mc.is_active);
            const availableCurrencies = currencies.filter(
              (c) => !activeCurrencies.some((mc) => mc.currency_code === c.code),
            );
            const marketSettings = new Map(
              settings.filter((s) => s.market_id === market.id).map((s) => [s.key, s.value]),
            );
            const legalSetting = marketSettings.get("compliance.legal_reviewed");
            const supportSetting = marketSettings.get("compliance.support_ready");
            const marketPaymentConfigs = paymentConfigs.filter((ppc) => ppc.market_id === market.id);
            const marketZones = zones.filter((z) => z.market_id === market.id);
            const marketMethods = methods.filter((m) => m.market_id === market.id);
            const marketMethodIds = new Set(marketMethods.map((m) => m.id));
            const marketRates = rates.filter((r) => marketMethodIds.has(r.method_id));
            const marketPrices = prices.filter((p) => p.market_id === market.id);
            const marketAvailability = availability.filter((a) => a.market_id === market.id);
            const unavailableProducts = marketAvailability.filter((a) => !a.is_available);

            const countryActive = countriesByCode.get(market.country_code)?.is_active === true;
            const baseCurrencyActive = currenciesByCode.get(market.base_currency_code)?.is_active === true;
            const currencyReady =
              baseCurrencyActive &&
              activeCurrencies.some((mc) => mc.currency_code === market.base_currency_code);
            const paymentReady = marketPaymentConfigs.some(
              (ppc) =>
                ppc.is_enabled &&
                (ppc.status === "configured" || ppc.status === "verified") &&
                paymentProvidersByCode.get(ppc.provider_code)?.is_active === true &&
                activeCurrencies.some((mc) => mc.currency_code === ppc.currency_code),
            );
            const shippingReady = marketMethods.some(
              (method) =>
                method.is_active &&
                shippingProvidersByCode.get(method.provider_code)?.is_active === true,
            );
            const legalReady = isVerifiedSetting(legalSetting);
            const supportReady = isVerifiedSetting(supportSetting);
            const canActivate =
              countryActive && currencyReady && paymentReady && shippingReady && legalReady && supportReady;

            const readiness: [string, boolean][] = [
              ["Country active", countryActive],
              ["Base currency active", baseCurrencyActive],
              ["Market currency", currencyReady],
              ["Payment provider ready", paymentReady],
              ["Shipping ready", shippingReady],
              ["Legal review verified", legalReady],
              ["Support readiness verified", supportReady],
            ];

            return (
              <section key={market.id} className="border border-line bg-pure p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-serif text-3xl text-charcoal">{market.name}</h2>
                      <span
                        className={`border px-2 py-0.5 text-[10px] font-semibold tracking-[0.12em] uppercase ${statusBadgeClass(market.status)}`}
                      >
                        {formatStatusLabel(market.status)}
                      </span>
                      {market.is_default ? (
                        <span className="border border-champagne bg-ivory px-2 py-0.5 text-[10px] font-semibold tracking-[0.12em] text-bronze uppercase">
                          Default
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-stone">
                      {market.code} · {countriesByCode.get(market.country_code)?.name ?? market.country_code} ·
                      Base {market.base_currency_code} · {market.locale} · {market.language_code} · {market.timezone}
                    </p>
                  </div>
                  <div className="text-right text-[10px] font-semibold tracking-[0.12em] uppercase">
                    <span
                      className={`border px-2 py-1 ${canActivate ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-line bg-ivory text-stone"}`}
                    >
                      {canActivate ? "Configuration complete" : "Activation blocked"}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {readiness.map(([label, ok]) => (
                    <span
                      key={label}
                      className={`border px-2 py-1 text-[10px] font-semibold tracking-[0.08em] uppercase ${
                        ok
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-red-200 bg-red-50 text-red-800"
                      }`}
                    >
                      {ok ? "OK" : "Needs"} · {label}
                    </span>
                  ))}
                </div>

                {canManageMarkets ? (
                  <div className="mt-6 grid gap-4 border-t border-line pt-5 lg:grid-cols-2">
                    <form action={updateMarketStatusAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="marketId" value={market.id} />
                      <label className={`${labelClass} min-w-[200px] flex-1`}>
                        Lifecycle status
                        <select name="status" defaultValue={market.status} className={`mt-1 ${inputClass}`}>
                          {MARKET_STATUS_OPTIONS.map((status) => (
                            <option key={status} value={status}>
                              {formatStatusLabel(status)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button type="submit" className={smallButtonClass}>
                        Update Status
                      </button>
                    </form>
                    <div className="flex items-end">
                      {market.status === "active" && !market.is_default ? (
                        <form action={setDefaultMarketAction}>
                          <input type="hidden" name="marketId" value={market.id} />
                          <button type="submit" className={smallButtonClass}>
                            Make Default Market
                          </button>
                        </form>
                      ) : (
                        <p className="text-[11px] text-stone">
                          {market.is_default
                            ? "Default market is used when no market cookie is set."
                            : "Only active markets can be set as the default."}
                        </p>
                      )}
                    </div>
                    <form action={updateComplianceAction} className="lg:col-span-2">
                      <input type="hidden" name="marketId" value={market.id} />
                      <p className="text-[11px] font-semibold tracking-[0.12em] text-charcoal uppercase">
                        Compliance readiness (required before activation)
                      </p>
                      <div className="mt-2 flex flex-wrap gap-5">
                        <label className="inline-flex items-center gap-2 text-xs text-charcoal">
                          <input type="checkbox" name="legalReviewed" defaultChecked={legalReady} />
                          Legal / regulatory review verified
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-charcoal">
                          <input type="checkbox" name="supportReady" defaultChecked={supportReady} />
                          Customer support readiness verified
                        </label>
                      </div>
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <label className={`${labelClass} flex-1`}>
                          Review note
                          <input
                            name="note"
                            defaultValue={settingNote(legalSetting) || settingNote(supportSetting)}
                            placeholder="Reference for the review or approval"
                            className={`mt-1 ${inputClass}`}
                          />
                        </label>
                        <button type="submit" className={smallButtonClass}>
                          Save Compliance
                        </button>
                      </div>
                    </form>
                  </div>
                ) : null}

                <div className="mt-6 space-y-3">
                  {/* Currencies */}
                  <details className="border border-line bg-ivory/40 p-4">
                    <summary className="cursor-pointer text-xs font-semibold tracking-[0.12em] text-charcoal uppercase">
                      Currencies ({activeCurrencies.length})
                    </summary>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {activeCurrencies.map((mc) => (
                        <span
                          key={mc.currency_code}
                          className="inline-flex items-center gap-2 border border-line bg-pure px-2.5 py-1.5 text-xs text-charcoal"
                        >
                          {mc.currency_code} {currenciesByCode.get(mc.currency_code)?.symbol ?? ""}
                          {mc.currency_code === market.base_currency_code ? " · base" : ""}
                          {canManageMarkets && mc.currency_code !== market.base_currency_code ? (
                            <form action={removeMarketCurrencyAction}>
                              <input type="hidden" name="marketId" value={market.id} />
                              <input type="hidden" name="currencyCode" value={mc.currency_code} />
                              <button
                                type="submit"
                                aria-label={`Remove ${mc.currency_code}`}
                                className="text-stone hover:text-red-700"
                              >
                                ×
                              </button>
                            </form>
                          ) : null}
                        </span>
                      ))}
                    </div>
                    {canManageMarkets && availableCurrencies.length > 0 ? (
                      <form action={addMarketCurrencyAction} className="mt-3 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="marketId" value={market.id} />
                        <label className={`${labelClass} min-w-[220px]`}>
                          Add display/payment currency
                          <select name="currencyCode" className={`mt-1 ${inputClass}`}>
                            {availableCurrencies.map((currency) => (
                              <option key={currency.code} value={currency.code}>
                                {currency.code} — {currency.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button type="submit" className={smallButtonClass}>
                          Add Currency
                        </button>
                      </form>
                    ) : null}
                  </details>

                  {/* Payment providers */}
                  <details className="border border-line bg-ivory/40 p-4">
                    <summary className="cursor-pointer text-xs font-semibold tracking-[0.12em] text-charcoal uppercase">
                      Payment Providers ({marketPaymentConfigs.length})
                    </summary>
                    {marketPaymentConfigs.length === 0 ? (
                      <p className="mt-3 text-xs text-stone">
                        No payment provider configuration exists for this market yet.
                      </p>
                    ) : (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="text-[10px] tracking-[0.1em] text-stone uppercase">
                            <tr>
                              <th className="py-1.5 pr-3">Provider</th>
                              <th className="py-1.5 pr-3">Currency</th>
                              <th className="py-1.5 pr-3">Env</th>
                              <th className="py-1.5 pr-3">Status</th>
                              <th className="py-1.5 pr-3">Enabled</th>
                              <th className="py-1.5">Public config</th>
                            </tr>
                          </thead>
                          <tbody>
                            {marketPaymentConfigs.map((ppc) => (
                              <tr key={ppc.id} className="border-t border-line/60">
                                <td className="py-1.5 pr-3">
                                  {paymentProvidersByCode.get(ppc.provider_code)?.name ?? ppc.provider_code}
                                </td>
                                <td className="py-1.5 pr-3">{ppc.currency_code}</td>
                                <td className="py-1.5 pr-3">{ppc.environment}</td>
                                <td className="py-1.5 pr-3">{formatStatusLabel(ppc.status)}</td>
                                <td className="py-1.5 pr-3">{ppc.is_enabled ? "Yes" : "No"}</td>
                                <td className="py-1.5 font-mono text-[10px] text-stone">
                                  {JSON.stringify(ppc.public_config)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {canManagePayments ? (
                      <form action={upsertPaymentProviderConfigAction} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <input type="hidden" name="marketId" value={market.id} />
                        <label className={labelClass}>
                          Provider
                          <select name="providerCode" className={`mt-1 ${inputClass}`}>
                            {paymentProviders
                              .filter((p) => p.is_active)
                              .map((provider) => (
                                <option key={provider.code} value={provider.code}>
                                  {provider.name} ({provider.adapter_key})
                                </option>
                              ))}
                          </select>
                        </label>
                        <label className={labelClass}>
                          Currency
                          <select name="currencyCode" className={`mt-1 ${inputClass}`}>
                            {activeCurrencies.map((mc) => (
                              <option key={mc.currency_code} value={mc.currency_code}>
                                {mc.currency_code}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className={labelClass}>
                          Environment
                          <select name="environment" className={`mt-1 ${inputClass}`}>
                            <option value="test">test</option>
                            <option value="live">live</option>
                          </select>
                        </label>
                        <label className={labelClass}>
                          Status
                          <select name="status" className={`mt-1 ${inputClass}`}>
                            {PROVIDER_STATUS_OPTIONS.map((status) => (
                              <option key={status} value={status}>
                                {formatStatusLabel(status)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex items-end gap-2 pb-2 text-xs text-charcoal">
                          <input type="checkbox" name="isEnabled" />
                          Enabled for checkout
                        </label>
                        <label className={`${labelClass} sm:col-span-2 lg:col-span-1`}>
                          Public config (JSON, non-secret)
                          <input
                            name="publicConfig"
                            placeholder='{"public_key":"pk_test_..."}'
                            className={`mt-1 ${inputClass}`}
                          />
                        </label>
                        <div className="sm:col-span-2 lg:col-span-3">
                          <button type="submit" className={smallButtonClass}>
                            Save Payment Config
                          </button>
                          <span className="ml-3 text-[11px] text-stone">
                            Super admin only. Secret keys stay in server environment variables and are rejected here.
                          </span>
                        </div>
                      </form>
                    ) : (
                      <p className="mt-3 text-[11px] text-stone">
                        Payment provider configuration can be changed by super admins only.
                      </p>
                    )}
                    <p className="mt-3 text-[11px] text-stone">
                      Supported provider currencies:{" "}
                      {Array.from(activeProviderCurrencies).join(", ") || "none"}.
                    </p>
                  </details>

                  {/* Shipping */}
                  <details className="border border-line bg-ivory/40 p-4">
                    <summary className="cursor-pointer text-xs font-semibold tracking-[0.12em] text-charcoal uppercase">
                      Shipping ({marketZones.length} zones · {marketMethods.length} methods · {marketRates.length} rates)
                    </summary>
                    <div className="mt-3 grid gap-3 text-xs md:grid-cols-3">
                      <div>
                        <p className="text-[10px] font-semibold tracking-[0.12em] text-stone uppercase">Zones</p>
                        {marketZones.length === 0 ? (
                          <p className="mt-1 text-stone">None configured.</p>
                        ) : (
                          <ul className="mt-1 space-y-1">
                            {marketZones.map((zone) => (
                              <li key={zone.id} className="text-charcoal">
                                {zone.name} ({zone.code}) —{" "}
                                {zone.regions.length > 0 ? zone.regions.join(", ") : "catch-all"}
                                {!zone.is_active ? " · inactive" : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold tracking-[0.12em] text-stone uppercase">Methods</p>
                        {marketMethods.length === 0 ? (
                          <p className="mt-1 text-stone">None configured.</p>
                        ) : (
                          <ul className="mt-1 space-y-1">
                            {marketMethods.map((method) => (
                              <li key={method.id} className="text-charcoal">
                                {method.name} ({method.code}) · {shippingProvidersByCode.get(method.provider_code)?.name ?? method.provider_code}
                                {method.incoterm ? ` · ${method.incoterm}` : ""}
                                {method.estimated_days_min !== null || method.estimated_days_max !== null
                                  ? ` · ${method.estimated_days_min ?? "?"}–${method.estimated_days_max ?? "?"} days`
                                  : ""}
                                {!method.is_active ? " · inactive" : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold tracking-[0.12em] text-stone uppercase">Rates</p>
                        {marketRates.length === 0 ? (
                          <p className="mt-1 text-stone">None configured.</p>
                        ) : (
                          <ul className="mt-1 space-y-1">
                            {marketRates.map((rate) => {
                              const meta = currencyMeta(rate.currency_code);
                              const weightRange =
                                rate.max_weight_grams === null
                                  ? `≥ ${rate.min_weight_grams}g`
                                  : `${rate.min_weight_grams}–${rate.max_weight_grams}g`;
                              return (
                                <li key={rate.id} className="text-charcoal">
                                  {methodsById.get(rate.method_id)?.name ?? "Method"} →{" "}
                                  {zonesById.get(rate.zone_id)?.name ?? "Zone"} · {weightRange} ·{" "}
                                  {formatMoney(BigInt(Math.trunc(Number(rate.base_price_minor))), meta)} +{" "}
                                  {formatMoney(BigInt(Math.trunc(Number(rate.per_kg_minor))), meta)}/kg
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>
                    {canManageMarkets ? (
                      <div className="mt-4 grid gap-4 lg:grid-cols-3">
                        <form action={createShippingZoneAction} className="space-y-2 border border-line bg-pure p-3">
                          <input type="hidden" name="marketId" value={market.id} />
                          <p className="text-[11px] font-semibold text-charcoal">Add zone</p>
                          <input name="code" required placeholder="code (e.g. lagos" className={inputClass} />
                          <input name="name" required placeholder="Zone name" className={inputClass} />
                          <input name="regions" placeholder="Regions, comma separated (blank = catch-all)" className={inputClass} />
                          <button type="submit" className={smallButtonClass}>
                            Create Zone
                          </button>
                        </form>
                        <form action={createShippingMethodAction} className="space-y-2 border border-line bg-pure p-3">
                          <input type="hidden" name="marketId" value={market.id} />
                          <p className="text-[11px] font-semibold text-charcoal">Add method</p>
                          <select name="providerCode" className={inputClass}>
                            {shippingProviders
                              .filter((p) => p.is_active)
                              .map((provider) => (
                                <option key={provider.code} value={provider.code}>
                                  {provider.name}
                                </option>
                              ))}
                          </select>
                          <input name="code" required placeholder="method code" className={inputClass} />
                          <input name="name" required placeholder="Method name" className={inputClass} />
                          <div className="grid grid-cols-2 gap-2">
                            <input name="serviceLevel" defaultValue="standard" placeholder="service level" className={inputClass} />
                            <select name="originType" className={inputClass} defaultValue="unassigned">
                              {ORIGIN_TYPE_OPTIONS.map((origin) => (
                                <option key={origin} value={origin}>
                                  {origin}
                                </option>
                              ))}
                            </select>
                            <select name="incoterm" className={inputClass} defaultValue="">
                              <option value="">No Incoterm claim</option>
                              {INCOTERM_OPTIONS.map((incoterm) => (
                                <option key={incoterm} value={incoterm}>
                                  {incoterm}
                                </option>
                              ))}
                            </select>
                            <div className="grid grid-cols-2 gap-1">
                              <input name="estimatedDaysMin" placeholder="min days" inputMode="numeric" className={inputClass} />
                              <input name="estimatedDaysMax" placeholder="max days" inputMode="numeric" className={inputClass} />
                            </div>
                          </div>
                          <button type="submit" className={smallButtonClass}>
                            Create Method
                          </button>
                        </form>
                        <form action={createShippingRateAction} className="space-y-2 border border-line bg-pure p-3">
                          <input type="hidden" name="marketId" value={market.id} />
                          <p className="text-[11px] font-semibold text-charcoal">Add rate</p>
                          {marketMethods.length === 0 || marketZones.length === 0 || activeCurrencies.length === 0 ? (
                            <p className="text-[11px] text-stone">
                              Create a zone and method (and ensure a market currency) before adding rates.
                            </p>
                          ) : (
                            <>
                              <select name="methodId" className={inputClass}>
                                {marketMethods.map((method) => (
                                  <option key={method.id} value={method.id}>
                                    {method.name}
                                  </option>
                                ))}
                              </select>
                              <select name="zoneId" className={inputClass}>
                                {marketZones.map((zone) => (
                                  <option key={zone.id} value={zone.id}>
                                    {zone.name}
                                  </option>
                                ))}
                              </select>
                              <select name="currencyCode" className={inputClass}>
                                {activeCurrencies.map((mc) => (
                                  <option key={mc.currency_code} value={mc.currency_code}>
                                    {mc.currency_code}
                                  </option>
                                ))}
                              </select>
                              <div className="grid grid-cols-2 gap-2">
                                <input name="minWeightGrams" placeholder="min grams (0)" inputMode="numeric" className={inputClass} />
                                <input name="maxWeightGrams" placeholder="max grams (blank = ∞)" inputMode="numeric" className={inputClass} />
                                <input name="basePrice" required placeholder="base price (e.g. 3500)" inputMode="decimal" className={inputClass} />
                                <input name="perKg" placeholder="per kg (0)" inputMode="decimal" className={inputClass} />
                              </div>
                              <button type="submit" className={smallButtonClass}>
                                Create Rate
                              </button>
                            </>
                          )}
                        </form>
                      </div>
                    ) : null}
                  </details>

                  {/* Pricing & availability */}
                  <details className="border border-line bg-ivory/40 p-4">
                    <summary className="cursor-pointer text-xs font-semibold tracking-[0.12em] text-charcoal uppercase">
                      Pricing &amp; Availability ({marketPrices.length} prices · {unavailableProducts.length} unavailable)
                    </summary>
                    {marketPrices.length === 0 ? (
                      <p className="mt-3 text-xs text-stone">
                        No market-specific prices yet. The default NGN catalogue
                        price is the fallback only for the NGN base-currency
                        market; other currencies require explicit prices.
                      </p>
                    ) : (
                      <div className="mt-3 max-h-64 overflow-y-auto overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="text-[10px] tracking-[0.1em] text-stone uppercase">
                            <tr>
                              <th className="py-1.5 pr-3">Variant</th>
                              <th className="py-1.5 pr-3">Currency</th>
                              <th className="py-1.5 pr-3">Selling</th>
                              <th className="py-1.5 pr-3">Compare at</th>
                              <th className="py-1.5 pr-3">Tax incl.</th>
                              <th className="py-1.5">Active</th>
                            </tr>
                          </thead>
                          <tbody>
                            {marketPrices.slice(0, 50).map((price) => {
                              const meta = currencyMeta(price.currency_code);
                              return (
                                <tr key={price.id} className="border-t border-line/60">
                                  <td className="py-1.5 pr-3">
                                    {price.product_variants?.name ?? variantsById.get(price.variant_id)?.name ?? price.variant_id}
                                    <span className="text-stone"> · {price.product_variants?.sku ?? ""}</span>
                                  </td>
                                  <td className="py-1.5 pr-3">{price.currency_code}</td>
                                  <td className="py-1.5 pr-3">
                                    {formatMoney(BigInt(Math.trunc(Number(price.selling_price_minor))), meta)}
                                  </td>
                                  <td className="py-1.5 pr-3">
                                    {price.compare_at_price_minor !== null
                                      ? formatMoney(BigInt(Math.trunc(Number(price.compare_at_price_minor))), meta)
                                      : "—"}
                                  </td>
                                  <td className="py-1.5 pr-3">{price.tax_inclusive ? "Yes" : "No"}</td>
                                  <td className="py-1.5">{price.is_active ? "Yes" : "No"}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {canManageMarkets ? (
                      <div className="mt-4 grid gap-4 lg:grid-cols-2">
                        <form action={upsertMarketPriceAction} className="space-y-2 border border-line bg-pure p-3">
                          <input type="hidden" name="marketId" value={market.id} />
                          <p className="text-[11px] font-semibold text-charcoal">Set / update market price</p>
                          <select name="variantId" required className={inputClass}>
                            {variants.map((variant) => (
                              <option key={variant.id} value={variant.id}>
                                {variant.sku} — {variant.products?.name ?? ""} {variant.name}
                              </option>
                            ))}
                          </select>
                          <div className="grid grid-cols-2 gap-2">
                            <select name="currencyCode" className={inputClass}>
                              {activeCurrencies.map((mc) => (
                                <option key={mc.currency_code} value={mc.currency_code}>
                                  {mc.currency_code}
                                </option>
                              ))}
                            </select>
                            <input name="sellingPrice" required placeholder="selling price" inputMode="decimal" className={inputClass} />
                            <input name="compareAtPrice" placeholder="compare-at (optional)" inputMode="decimal" className={inputClass} />
                            <div className="flex items-center gap-3 text-xs">
                              <label className="inline-flex items-center gap-1.5">
                                <input type="checkbox" name="taxInclusive" />
                                Tax incl.
                              </label>
                              <label className="inline-flex items-center gap-1.5">
                                <input type="checkbox" name="isActive" defaultChecked />
                                Active
                              </label>
                            </div>
                          </div>
                          <button type="submit" className={smallButtonClass}>
                            Save Price
                          </button>
                        </form>
                        <form action={setProductAvailabilityAction} className="space-y-2 border border-line bg-pure p-3">
                          <input type="hidden" name="marketId" value={market.id} />
                          <p className="text-[11px] font-semibold text-charcoal">Product availability</p>
                          <select name="productId" required className={inputClass}>
                            {products.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name}
                              </option>
                            ))}
                          </select>
                          <input name="availabilityNote" placeholder="Availability note (optional)" className={inputClass} />
                          <label className="inline-flex items-center gap-1.5 text-xs text-charcoal">
                            <input type="checkbox" name="isAvailable" defaultChecked />
                            Available in this market
                          </label>
                          <div>
                            <button type="submit" className={smallButtonClass}>
                              Save Availability
                            </button>
                          </div>
                          {unavailableProducts.length > 0 ? (
                            <p className="text-[11px] text-stone">
                              Currently unavailable:{" "}
                              {unavailableProducts
                                .map((a) => productsById.get(a.product_id)?.name ?? a.product_id)
                                .join(", ")}
                            </p>
                          ) : null}
                        </form>
                      </div>
                    ) : null}
                  </details>
                </div>
              </section>
            );
          })}
        </div>

        {canReadFinance ? (
          <section className="mt-10 border border-line bg-pure p-6">
            <h2 className="font-serif text-2xl text-charcoal">Exchange Rate Snapshots</h2>
            <p className="mt-1 text-xs text-stone">
              Historical snapshots are preserved. Changing rates never alters
              stored transactions, which retain their original currency and
              amount.
            </p>
            {exchangeRates.length === 0 ? (
              <p className="mt-3 text-xs text-stone">No exchange rate snapshots recorded yet.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] tracking-[0.1em] text-stone uppercase">
                    <tr>
                      <th className="py-1.5 pr-3">Pair</th>
                      <th className="py-1.5 pr-3">Rate</th>
                      <th className="py-1.5 pr-3">Source</th>
                      <th className="py-1.5">Effective</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exchangeRates.map((rate) => (
                      <tr key={rate.id} className="border-t border-line/60">
                        <td className="py-1.5 pr-3">
                          {rate.base_currency_code} → {rate.quote_currency_code}
                        </td>
                        <td className="py-1.5 pr-3 font-mono">{String(rate.rate)}</td>
                        <td className="py-1.5 pr-3">{rate.source}</td>
                        <td className="py-1.5">{new Date(rate.effective_at).toISOString().slice(0, 10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canManageFinance ? (
              <form action={recordExchangeRateAction} className="mt-4 flex flex-wrap items-end gap-3">
                <label className={labelClass}>
                  Base
                  <select name="baseCurrencyCode" className={`mt-1 ${inputClass}`}>
                    {currencies.map((currency) => (
                      <option key={currency.code} value={currency.code}>
                        {currency.code}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass}>
                  Quote
                  <select name="quoteCurrencyCode" defaultValue="NGN" className={`mt-1 ${inputClass}`}>
                    {currencies.map((currency) => (
                      <option key={currency.code} value={currency.code}>
                        {currency.code}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass}>
                  Rate
                  <input name="rate" required placeholder="e.g. 1600.50" inputMode="decimal" className={`mt-1 ${inputClass}`} />
                </label>
                <label className={labelClass}>
                  Source
                  <input name="source" placeholder="e.g. CBN (manual entry)" className={`mt-1 ${inputClass}`} />
                </label>
                <button type="submit" className={smallButtonClass}>
                  Record Snapshot
                </button>
              </form>
            ) : (
              <p className="mt-3 text-[11px] text-stone">
                Exchange rate entries are managed by finance officers and super admins.
              </p>
            )}
          </section>
        ) : null}
      </div>
    </AdminShell>
  );
}
