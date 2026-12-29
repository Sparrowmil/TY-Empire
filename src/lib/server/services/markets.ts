import "server-only";

import { cookies } from "next/headers";
import type { CurrencyMeta } from "@/lib/currency";
import type { MarketStatus } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

export const MARKET_COOKIE_NAME = "ty_market";
export const CURRENCY_COOKIE_NAME = "ty_currency";
export const DEFAULT_MARKET_CODE = "nigeria";

export const FALLBACK_CURRENCY: CurrencyMeta = {
  code: "NGN",
  name: "Nigerian Naira",
  symbol: "₦",
  minorUnitExponent: 2,
};

export type MarketCurrencyOption = CurrencyMeta & { isDefault: boolean };

export type ActiveMarket = {
  id: string;
  code: string;
  name: string;
  countryCode: string;
  countryName: string;
  baseCurrencyCode: string;
  locale: string;
  languageCode: string;
  timezone: string;
  status: MarketStatus;
  isDefault: boolean;
  requiresPostalCode: boolean;
  currencies: MarketCurrencyOption[];
};

export type MarketContext = {
  market: ActiveMarket;
  currency: CurrencyMeta;
  baseCurrency: CurrencyMeta;
  currencies: MarketCurrencyOption[];
  isFallback: boolean;
};

type CurrencyRow = {
  code: string;
  name: string;
  symbol: string;
  minor_unit_exponent: number;
};

type MarketQueryRow = {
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
  countries:
    | { name: string; requires_postal_code: boolean; is_active: boolean }
    | null;
  currencies: CurrencyRow | null;
  market_currencies:
    | {
        currency_code: string;
        is_default: boolean;
        is_active: boolean;
        display_order: number;
        currencies: CurrencyRow | null;
      }[]
    | null;
};

const MARKET_SELECT = `
  id, code, name, country_code, base_currency_code, locale, language_code,
  timezone, status, is_default,
  countries!markets_country_code_fkey(name, requires_postal_code, is_active),
  currencies!markets_base_currency_code_fkey(code, name, symbol, minor_unit_exponent),
  market_currencies(currency_code, is_default, is_active, display_order,
    currencies!market_currencies_currency_code_fkey(code, name, symbol, minor_unit_exponent))
`;

function toCurrencyMeta(row: CurrencyRow): CurrencyMeta {
  return {
    code: row.code,
    name: row.name,
    symbol: row.symbol,
    minorUnitExponent: row.minor_unit_exponent,
  };
}

function normalizeMarketRow(row: MarketQueryRow): ActiveMarket | null {
  const country = row.countries;
  const base = row.currencies;
  if (!country || !base) {
    return null;
  }

  const currencyOptions: MarketCurrencyOption[] = [];
  const seen = new Set<string>();

  for (const entry of [...(row.market_currencies ?? [])]
    .filter((item) => item.is_active)
    .sort((a, b) => a.display_order - b.display_order)) {
    if (!entry.currencies || seen.has(entry.currency_code)) continue;
    seen.add(entry.currency_code);
    currencyOptions.push({
      ...toCurrencyMeta(entry.currencies),
      isDefault: entry.is_default,
    });
  }

  if (!seen.has(base.code)) {
    currencyOptions.unshift({ ...toCurrencyMeta(base), isDefault: true });
  }

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    countryCode: row.country_code,
    countryName: country.name,
    baseCurrencyCode: row.base_currency_code,
    locale: row.locale,
    languageCode: row.language_code,
    timezone: row.timezone,
    status: row.status,
    isDefault: row.is_default,
    requiresPostalCode: country.requires_postal_code,
    currencies: currencyOptions,
  };
}

export const FALLBACK_MARKET: ActiveMarket = {
  id: "",
  code: DEFAULT_MARKET_CODE,
  name: "Nigeria",
  countryCode: "NG",
  countryName: "Nigeria",
  baseCurrencyCode: "NGN",
  locale: "en-NG",
  languageCode: "en",
  timezone: "Africa/Lagos",
  status: "active",
  isDefault: true,
  requiresPostalCode: false,
  currencies: [{ ...FALLBACK_CURRENCY, isDefault: true }],
};

export async function getActiveMarkets(): Promise<ActiveMarket[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("markets")
      .select(MARKET_SELECT)
      .eq("status", "active")
      .order("is_default", { ascending: false })
      .order("name", { ascending: true });

    if (error || !data) {
      return [];
    }

    return (data as unknown as MarketQueryRow[])
      .map(normalizeMarketRow)
      .filter((market): market is ActiveMarket => market !== null);
  } catch {
    return [];
  }
}

export async function getActiveMarketByCode(
  code: string,
): Promise<ActiveMarket | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("markets")
      .select(MARKET_SELECT)
      .eq("code", code)
      .eq("status", "active")
      .maybeSingle();

    if (error || !data) {
      return null;
    }
    return normalizeMarketRow(data as unknown as MarketQueryRow);
  } catch {
    return null;
  }
}

export function buildMarketContext(
  market: ActiveMarket,
  preferredCurrencyCode?: string | null,
): MarketContext {
  const selected =
    market.currencies.find((c) => c.code === preferredCurrencyCode) ??
    market.currencies.find((c) => c.code === market.baseCurrencyCode) ??
    market.currencies[0] ??
    { ...FALLBACK_CURRENCY, isDefault: true };
  const base =
    market.currencies.find((c) => c.code === market.baseCurrencyCode) ?? selected;

  return {
    market,
    currency: {
      code: selected.code,
      name: selected.name,
      symbol: selected.symbol,
      minorUnitExponent: selected.minorUnitExponent,
    },
    baseCurrency: {
      code: base.code,
      name: base.name,
      symbol: base.symbol,
      minorUnitExponent: base.minorUnitExponent,
    },
    currencies: market.currencies,
    isFallback: market.id === "",
  };
}

export function getFallbackMarketContext(preferredCurrencyCode?: string): MarketContext {
  return buildMarketContext(FALLBACK_MARKET, preferredCurrencyCode);
}

/**
 * Resolves the shopping market from customer-confirmed cookies, falling back
 * to the default active market (or a static Nigeria fallback if the database
 * is unreachable). Browser geolocation is never used.
 */
export async function getMarketContext(): Promise<MarketContext> {
  let marketCode: string | undefined;
  let currencyCode: string | undefined;

  try {
    const cookieStore = await cookies();
    marketCode = cookieStore.get(MARKET_COOKIE_NAME)?.value;
    currencyCode = cookieStore.get(CURRENCY_COOKIE_NAME)?.value;
  } catch {
    marketCode = undefined;
  }

  try {
    const markets = await getActiveMarkets();
    if (markets.length > 0) {
      const market =
        markets.find((m) => m.code === marketCode) ??
        markets.find((m) => m.isDefault) ??
        markets[0];
      return buildMarketContext(market, currencyCode);
    }
  } catch {
    // fall through to static fallback
  }

  return getFallbackMarketContext(currencyCode);
}
