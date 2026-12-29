import { describe, expect, it } from "vitest";
import { resolveCustomerPrice } from "./pricing-engine";

describe("resolveCustomerPrice", () => {
  it("uses an explicit market price in the selected currency", () => {
    const resolved = resolveCustomerPrice({
      marketPrice: {
        variantId: "v1",
        currencyCode: "GBP",
        sellingPriceMinor: 4500,
        compareAtPriceMinor: 5000,
        taxInclusive: true,
      },
      legacyVariantPrice: { unitPriceKobo: 900000, compareAtPriceKobo: null },
      baseCurrencyCode: "GBP",
      selectedCurrencyCode: "GBP",
    });

    expect(resolved).toEqual({
      amountMinor: BigInt(4500),
      compareAtMinor: BigInt(5000),
      currencyCode: "GBP",
      taxInclusive: true,
      source: "market_price",
    });
  });

  it("falls back to legacy NGN catalogue price only for NGN base markets", () => {
    const ngn = resolveCustomerPrice({
      legacyVariantPrice: { unitPriceKobo: 250000, compareAtPriceKobo: 300000 },
      baseCurrencyCode: "NGN",
      selectedCurrencyCode: "NGN",
    });
    expect(ngn).toEqual({
      amountMinor: BigInt(250000),
      compareAtMinor: BigInt(300000),
      currencyCode: "NGN",
      taxInclusive: false,
      source: "legacy_catalogue",
    });

    const gbp = resolveCustomerPrice({
      legacyVariantPrice: { unitPriceKobo: 250000, compareAtPriceKobo: null },
      baseCurrencyCode: "GBP",
      selectedCurrencyCode: "GBP",
    });
    expect(gbp).toBeNull();
  });

  it("never converts an NGN price into another selected currency", () => {
    const usdForNigeria = resolveCustomerPrice({
      legacyVariantPrice: { unitPriceKobo: 250000, compareAtPriceKobo: null },
      baseCurrencyCode: "NGN",
      selectedCurrencyCode: "USD",
    });
    expect(usdForNigeria).toBeNull();
  });

  it("ignores a market price recorded in a different currency", () => {
    const resolved = resolveCustomerPrice({
      marketPrice: {
        variantId: "v1",
        currencyCode: "USD",
        sellingPriceMinor: 1000,
        compareAtPriceMinor: null,
        taxInclusive: false,
      },
      legacyVariantPrice: { unitPriceKobo: 250000, compareAtPriceKobo: null },
      baseCurrencyCode: "NGN",
      selectedCurrencyCode: "NGN",
    });
    expect(resolved?.source).toBe("legacy_catalogue");
  });

  it("drops a compare-at price that is not above the selling price", () => {
    const resolved = resolveCustomerPrice({
      marketPrice: {
        variantId: "v1",
        currencyCode: "NGN",
        sellingPriceMinor: 5000,
        compareAtPriceMinor: 4000,
        taxInclusive: false,
      },
      baseCurrencyCode: "NGN",
      selectedCurrencyCode: "NGN",
    });
    expect(resolved?.compareAtMinor).toBeNull();
  });

  it("returns null when no price applies", () => {
    expect(
      resolveCustomerPrice({
        baseCurrencyCode: "NGN",
        selectedCurrencyCode: "NGN",
      }),
    ).toBeNull();
  });
});
