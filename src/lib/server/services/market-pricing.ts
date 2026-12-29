import "server-only";

import {
  resolveCustomerPrice,
  type LegacyVariantPrice,
  type MarketPriceRecord,
  type ResolvedCustomerPrice,
} from "@/lib/pricing-engine";
import { createClient } from "@/lib/supabase/server";
import type { MarketContext } from "@/lib/server/services/markets";

type MarketPriceQueryRow = {
  variant_id: string;
  currency_code: string;
  selling_price_minor: number | string;
  compare_at_price_minor: number | string | null;
  tax_inclusive: boolean;
};

function toNumber(value: number | string | null): number | null {
  if (value === null) return null;
  const parsed = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(parsed) ? parsed : null;
}

export async function getMarketPricesForVariants(input: {
  marketId: string;
  currencyCode: string;
  variantIds: string[];
}): Promise<Map<string, MarketPriceRecord>> {
  const result = new Map<string, MarketPriceRecord>();
  if (!input.marketId || input.variantIds.length === 0) {
    return result;
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("market_product_prices")
      .select(
        "variant_id, currency_code, selling_price_minor, compare_at_price_minor, tax_inclusive",
      )
      .eq("market_id", input.marketId)
      .eq("currency_code", input.currencyCode)
      .eq("is_active", true)
      .in("variant_id", input.variantIds);

    if (error || !data) {
      return result;
    }

    for (const row of data as unknown as MarketPriceQueryRow[]) {
      const selling = toNumber(row.selling_price_minor);
      if (selling === null) continue;
      const compareAt = toNumber(row.compare_at_price_minor);
      result.set(row.variant_id, {
        variantId: row.variant_id,
        currencyCode: row.currency_code,
        sellingPriceMinor: selling,
        compareAtPriceMinor: compareAt,
        taxInclusive: row.tax_inclusive,
      });
    }
  } catch {
    return result;
  }

  return result;
}

export function resolveVariantPrice(input: {
  marketPrice?: MarketPriceRecord | null;
  legacyVariantPrice?: LegacyVariantPrice | null;
  baseCurrencyCode: string;
  selectedCurrencyCode: string;
}): ResolvedCustomerPrice | null {
  return resolveCustomerPrice(input);
}

export async function getUnavailableProductIdsInMarket(
  marketId: string,
  productIds: string[],
): Promise<Set<string>> {
  const unavailable = new Set<string>();
  if (!marketId || productIds.length === 0) {
    return unavailable;
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("market_product_availability")
      .select("product_id")
      .eq("market_id", marketId)
      .eq("is_available", false)
      .in("product_id", productIds);

    if (error || !data) {
      return unavailable;
    }

    for (const row of data) {
      unavailable.add(row.product_id);
    }
  } catch {
    return unavailable;
  }

  return unavailable;
}

export type ResolvedVariantPrice = {
  amountMinor: bigint;
  compareAtMinor: bigint | null;
};

/**
 * Resolves customer-facing prices for a set of variants in the selected
 * market/currency. Variants without a price or in unavailable products are
 * omitted from the returned map.
 */
export async function resolveVariantPricesForMarket(input: {
  market: MarketContext;
  variants: {
    id: string;
    productId: string;
    unitPriceKobo: number | null;
    compareAtPriceKobo: number | null;
  }[];
}): Promise<{
  prices: Map<string, ResolvedVariantPrice>;
  unavailableProductIds: Set<string>;
}> {
  const variantIds = input.variants.map((v) => v.id);
  const productIds = Array.from(new Set(input.variants.map((v) => v.productId)));
  const [marketPrices, unavailableProductIds] = await Promise.all([
    getMarketPricesForVariants({
      marketId: input.market.market.id,
      currencyCode: input.market.currency.code,
      variantIds,
    }),
    getUnavailableProductIdsInMarket(input.market.market.id, productIds),
  ]);

  const prices = new Map<string, ResolvedVariantPrice>();
  for (const variant of input.variants) {
    const resolved = resolveVariantPrice({
      marketPrice: marketPrices.get(variant.id),
      legacyVariantPrice: {
        unitPriceKobo: variant.unitPriceKobo,
        compareAtPriceKobo: variant.compareAtPriceKobo,
      },
      baseCurrencyCode: input.market.market.baseCurrencyCode,
      selectedCurrencyCode: input.market.currency.code,
    });
    if (resolved && !unavailableProductIds.has(variant.productId)) {
      prices.set(variant.id, {
        amountMinor: resolved.amountMinor,
        compareAtMinor: resolved.compareAtMinor,
      });
    }
  }

  return { prices, unavailableProductIds };
}
