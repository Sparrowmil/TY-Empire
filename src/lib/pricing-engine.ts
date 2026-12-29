/**
 * Customer-facing market price resolution. Supplier and internal landed cost
 * inputs are deliberately excluded from this module's input types so they can
 * never be exposed to customers through pricing paths.
 */

export const LEGACY_CATALOGUE_CURRENCY = "NGN";

export type MarketPriceRecord = {
  variantId: string;
  currencyCode: string;
  sellingPriceMinor: number;
  compareAtPriceMinor: number | null;
  taxInclusive: boolean;
};

export type LegacyVariantPrice = {
  unitPriceKobo: number | null;
  compareAtPriceKobo: number | null;
};

export type ResolvedCustomerPrice = {
  amountMinor: bigint;
  compareAtMinor: bigint | null;
  currencyCode: string;
  taxInclusive: boolean;
  source: "market_price" | "legacy_catalogue";
};

export function resolveCustomerPrice(input: {
  marketPrice?: MarketPriceRecord | null;
  legacyVariantPrice?: LegacyVariantPrice | null;
  baseCurrencyCode: string;
  selectedCurrencyCode: string;
}): ResolvedCustomerPrice | null {
  const { marketPrice, legacyVariantPrice, baseCurrencyCode, selectedCurrencyCode } =
    input;

  if (marketPrice && marketPrice.currencyCode === selectedCurrencyCode) {
    if (marketPrice.sellingPriceMinor < 0) {
      return null;
    }
    const amountMinor = BigInt(Math.trunc(marketPrice.sellingPriceMinor));
    const compareAtRaw =
      marketPrice.compareAtPriceMinor === null
        ? null
        : BigInt(Math.trunc(marketPrice.compareAtPriceMinor));
    return {
      amountMinor,
      compareAtMinor:
        compareAtRaw !== null && compareAtRaw > amountMinor ? compareAtRaw : null,
      currencyCode: marketPrice.currencyCode,
      taxInclusive: marketPrice.taxInclusive,
      source: "market_price",
    };
  }

  // Existing Nigerian catalogue prices are NGN minor units. They remain the
  // fallback only for the NGN base-currency market until explicit market
  // prices are configured; other currencies never inherit an NGN price.
  if (
    selectedCurrencyCode === baseCurrencyCode &&
    baseCurrencyCode === LEGACY_CATALOGUE_CURRENCY &&
    legacyVariantPrice &&
    legacyVariantPrice.unitPriceKobo !== null &&
    legacyVariantPrice.unitPriceKobo >= 0
  ) {
    const amountMinor = BigInt(Math.trunc(legacyVariantPrice.unitPriceKobo));
    const compareAtRaw =
      legacyVariantPrice.compareAtPriceKobo === null
        ? null
        : BigInt(Math.trunc(legacyVariantPrice.compareAtPriceKobo));
    return {
      amountMinor,
      compareAtMinor:
        compareAtRaw !== null && compareAtRaw > amountMinor ? compareAtRaw : null,
      currencyCode: LEGACY_CATALOGUE_CURRENCY,
      taxInclusive: false,
      source: "legacy_catalogue",
    };
  }

  return null;
}
