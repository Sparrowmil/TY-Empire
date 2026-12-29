import { describe, expect, it } from "vitest";

import {
  applyBasisPoints,
  calculateLandedCost,
  calculateSellingPrice,
  convertMinorUnitsWithRate,
  divideRounded,
  PriceEngineError,
  ratioBasisPoints,
  resolvePricingRule,
  serializeLandedCost,
  type PricingRuleInput,
} from "./global-pricing";

function baseLandedCost(overrides: Partial<Parameters<typeof calculateLandedCost>[0]> = {}) {
  return calculateLandedCost({
    supplierCurrencyCode: "CNY",
    reportingCurrencyCode: "NGN",
    supplierCurrencyExponent: 2,
    reportingCurrencyExponent: 2,
    supplierUnitPriceMinor: BigInt(10_000), // ¥100.00
    quantity: 1,
    moq: 1,
    supplierFxRate: "215.50",
    ...overrides,
  });
}

const NGN_MARKET = {
  marketCurrencyCode: "NGN",
  marketCurrencyExponent: 2,
  reportingToMarketRate: "1",
};

describe("global pricing engine — exact arithmetic", () => {
  it("converts minor units with a rate buffer using exact BigInt math", () => {
    const goods = convertMinorUnitsWithRate({
      amountMinor: BigInt(10_000),
      fromExponent: 2,
      toExponent: 2,
      rate: "215.50",
      bufferBasisPoints: 200,
    });
    // ¥100 × 215.50 × 1.02 = ₦21,981.00 = 2,198,100 kobo
    expect(goods).toBe(BigInt(2_198_100));
  });

  it("does not suffer floating-point drift on fractional rates", () => {
    expect(
      convertMinorUnitsWithRate({
        amountMinor: BigInt(100),
        fromExponent: 2,
        toExponent: 2,
        rate: "1.005",
      }),
    ).toBe(BigInt(101)); // 100.5 rounds half away from zero
    expect(
      convertMinorUnitsWithRate({
        amountMinor: BigInt(1),
        fromExponent: 2,
        toExponent: 2,
        rate: "0.1",
      }),
    ).toBe(BigInt(0));
    expect(applyBasisPoints(BigInt(100), 333)).toBe(BigInt(3));
  });

  it("respects currency exponents other than 2 and custom rounding increments", () => {
    // ₦10.00 -> JPY (0 decimals) at 0.25 JPY per NGN = 2.5 -> rounds to 3
    expect(
      convertMinorUnitsWithRate({
        amountMinor: BigInt(1_000),
        fromExponent: 2,
        toExponent: 0,
        rate: "0.25",
      }),
    ).toBe(BigInt(3));
    expect(
      convertMinorUnitsWithRate({
        amountMinor: BigInt(1_000),
        fromExponent: 2,
        toExponent: 0,
        rate: "0.25",
        roundingMode: "down",
      }),
    ).toBe(BigInt(2));
    expect(divideRounded(BigInt(999), BigInt(1), "half_up", 5)).toBe(BigInt(1_000));
    expect(divideRounded(BigInt(999), BigInt(1), "down", 5)).toBe(BigInt(995));
  });

  it("enforces MOQ and selects the applicable supplier price tier", () => {
    expect(() => baseLandedCost({ quantity: 5, moq: 10 })).toThrow(PriceEngineError);

    const tiered = baseLandedCost({
      supplierPriceTiers: [
        { minQuantity: 10, unitPriceMinor: BigInt(9_500) },
        { minQuantity: 50, unitPriceMinor: BigInt(9_000) },
      ],
      quantity: 60,
      moq: 10,
    });
    expect(tiered.appliedUnitPriceMinor).toBe(BigInt(9_000));
    expect(tiered.appliedTierMinQuantity).toBe(50);
  });

  it("builds a complete private landed-cost breakdown with exact totals", () => {
    const cost = baseLandedCost({
      chinaDomesticShippingMinor: BigInt(100_000), // ₦1,000
      internationalFreightMinor: BigInt(300_000), // ₦3,000
      volumetricShippingMinor: BigInt(50_000), // ₦500
      insuranceBasisPoints: 200,
      dutiesTaxesMinor: BigInt(50_000),
      dutiesTaxesBasisPoints: 500,
      clearingCostsMinor: BigInt(20_000),
      localLastMileMinor: BigInt(40_000),
      paymentProcessingFeeBasisPoints: 150,
      paymentProcessingFixedMinor: BigInt(10_000),
      serviceFeeBasisPoints: 250,
      serviceFeeFixedMinor: BigInt(5_000),
    });

    const byKey = Object.fromEntries(cost.lines.map((line) => [line.key, line.amountMinor]));
    expect(byKey.supplier_goods).toBe(BigInt(2_155_000)); // ¥100 × 215.50
    expect(byKey.china_domestic_shipping).toBe(BigInt(100_000));
    expect(byKey.international_freight).toBe(BigInt(300_000));
    expect(byKey.volumetric_shipping).toBe(BigInt(50_000));
    // Insurance = 2% of (goods 2,155,000 + shipping 450,000) = 52,100
    expect(byKey.insurance).toBe(BigInt(52_100));
    // Duties = 50,000 + 5% of (2,155,000 + 450,000 + 52,100) = 50,000 + 132,855
    expect(byKey.duties_taxes).toBe(BigInt(182_855));
    expect(byKey.local_last_mile).toBe(BigInt(40_000));
    const feeBase = BigInt(2_155_000 + 450_000 + 52_100 + 182_855 + 20_000 + 40_000);
    // 1.5% of 2,899,955 = 43,499.325 -> 43,499 + 10,000 fixed
    expect(byKey.payment_processing).toBe(BigInt(53_499));
    // 2.5% of 2,899,955 = 72,498.875 -> 72,499 + 5,000 fixed
    expect(byKey.service_fee).toBe(BigInt(77_499));
    const expectedTotal = cost.lines.reduce((sum, line) => sum + line.amountMinor, BigInt(0));
    expect(cost.totalLandedCostMinor).toBe(expectedTotal);
    expect(feeBase).toBe(BigInt(2_899_955));
  });
});

describe("global pricing engine — selling prices and rule resolution", () => {
  const cost = baseLandedCost({ supplierFxRate: "1", supplierUnitPriceMinor: BigInt(1_000_000) });

  it("clearly distinguishes markup from gross margin", () => {
    const markup = calculateSellingPrice({
      landedCost: cost,
      ...NGN_MARKET,
      rule: { name: "Global markup", scope: "global", method: "percentage_markup", config: { basis_points: 5000 } },
    });
    expect(markup.sellingPriceMinor).toBe(BigInt(1_500_000));
    expect(markup.markupBasisPoints).toBe(5000); // 50% markup on cost
    expect(markup.marginBasisPoints).toBe(3333); // 33.33% gross margin

    const margin = calculateSellingPrice({
      landedCost: cost,
      ...NGN_MARKET,
      rule: { name: "Target margin", scope: "global", method: "target_gross_margin", config: { basis_points: 4000 } },
    });
    expect(margin.sellingPriceMinor).toBe(BigInt(1_666_667));
    expect(margin.marginBasisPoints).toBe(4000);
    expect(margin.markupBasisPoints).toBe(6667);
  });

  it("supports fixed fee, minimum profit and manual override with margin alerts", () => {
    const fixed = calculateSellingPrice({
      landedCost: cost,
      ...NGN_MARKET,
      rule: { name: "Fixed fee", scope: "global", method: "fixed_fee", config: { fixed_minor: "250000" } },
    });
    expect(fixed.sellingPriceMinor).toBe(BigInt(1_250_000));

    const minProfit = calculateSellingPrice({
      landedCost: cost,
      ...NGN_MARKET,
      rule: {
        name: "Minimum profit",
        scope: "global",
        method: "minimum_profit",
        config: { minimum_profit_minor: "100000" },
        minimumMarginBasisPoints: 4000,
      },
    });
    expect(minProfit.sellingPriceMinor).toBe(BigInt(1_666_667));

    const override = calculateSellingPrice({
      landedCost: cost,
      ...NGN_MARKET,
      rule: {
        name: "Perfume launch override",
        scope: "variant",
        scopeRef: "variant-1",
        method: "manual_override",
        currencyCode: "NGN",
        config: { price_major: "11500" },
        marginAlertThresholdBasisPoints: 2000,
        minimumMarginBasisPoints: 2000,
      },
    });
    expect(override.sellingPriceMinor).toBe(BigInt(1_150_000));
    expect(override.marginBasisPoints).toBe(1304);
    expect(override.belowAlertThreshold).toBe(true);
    expect(override.belowMinimumMargin).toBe(true);
    expect(override.warnings.length).toBeGreaterThan(0);
  });

  it("applies promotional discounts with a compare-at snapshot", () => {
    const promo = calculateSellingPrice({
      landedCost: cost,
      ...NGN_MARKET,
      rule: {
        name: "Markup with promo",
        scope: "global",
        method: "percentage_markup",
        config: { basis_points: 5000 },
        promotionalDiscountBasisPoints: 1000,
      },
    });
    expect(promo.sellingPriceMinor).toBe(BigInt(1_350_000));
    expect(promo.compareAtPriceMinor).toBe(BigInt(1_500_000));
    expect(promo.applyPromotionalDiscount).toBe(true);
  });

  it("converts the selling price into a different market currency with market precision", () => {
    const costUsd = calculateLandedCost({
      supplierCurrencyCode: "CNY",
      reportingCurrencyCode: "NGN",
      supplierCurrencyExponent: 2,
      reportingCurrencyExponent: 2,
      supplierUnitPriceMinor: BigInt(10_000),
      quantity: 1,
      moq: 1,
      supplierFxRate: "215.50",
      bufferBasisPoints: 200,
      internationalFreightMinor: BigInt(500_000),
    });
    const priceJpy = calculateSellingPrice({
      landedCost: costUsd,
      marketCurrencyCode: "JPY",
      marketCurrencyExponent: 0,
      reportingToMarketRate: "0.0025",
      rule: { name: "Japan margin", scope: "global", method: "percentage_markup", config: { basis_points: 4000 } },
    });
    expect(priceJpy.currencyCode).toBe("JPY");
    expect(typeof priceJpy.sellingPriceMinor).toBe("bigint");
    // Landed cost = 2,198,100 + 500,000 = 2,698,100 kobo (₦26,981)
    // 40% markup = 3,777,340 kobo (₦37,773.40) -> JPY at 0.0025 = ¥94.4335 -> ¥94
    expect(priceJpy.sellingPriceMinor).toBe(BigInt(94));
    expect(priceJpy.costInMarketCurrencyMinor).toBe(BigInt(67)); // ¥67.4525 -> ¥67
    expect(priceJpy.marginBasisPoints).toBeGreaterThan(0);
  });

  it("resolves rules by specificity: variant > product > category > market > global", () => {
    const rules: PricingRuleInput[] = [
      { name: "global", scope: "global", method: "percentage_markup", config: { basis_points: 3000 } },
      { name: "market", scope: "market", scopeRef: "market-ng", method: "percentage_markup", config: { basis_points: 3500 } },
      { name: "category", scope: "category", scopeRef: "cat-skincare", method: "percentage_markup", config: { basis_points: 4000 } },
      { name: "product", scope: "product", scopeRef: "prod-1", method: "percentage_markup", config: { basis_points: 4500 } },
      { name: "variant", scope: "variant", scopeRef: "var-1", method: "percentage_markup", config: { basis_points: 5000 } },
      { name: "inactive", scope: "variant", scopeRef: "var-1", method: "percentage_markup", isActive: false },
    ];
    const target = {
      variantId: "var-1",
      productId: "prod-1",
      categoryId: "cat-skincare",
      marketId: "market-ng",
    };
    expect(resolvePricingRule(rules, target)?.name).toBe("variant");
    expect(resolvePricingRule(rules, { ...target, variantId: "other" })?.name).toBe("product");
    expect(resolvePricingRule(rules, { ...target, variantId: "other", productId: "other" })?.name).toBe("category");
    expect(resolvePricingRule(rules, { marketId: "market-ng" })?.name).toBe("market");
    expect(resolvePricingRule(rules, { marketId: "other" })?.name).toBe("global");
  });

  it("computes approved-price margin ratios exactly for margin protection", () => {
    // Approved ₦9,992.85 against ₦12,000.00 landed cost => -20.09% gross margin
    expect(ratioBasisPoints(BigInt(999285 - 1200000), BigInt(999285))).toBe(-2009);
    expect(ratioBasisPoints(BigInt(0), BigInt(0))).toBe(0);
    expect(ratioBasisPoints(BigInt(1), BigInt(3))).toBe(3333);
  });

  it("serializes landed cost for storage without BigInt JSON failures", () => {
    const snapshot = serializeLandedCost(cost);
    expect(snapshot.totalLandedCostMinor).toBe(String(cost.totalLandedCostMinor));
    expect(() => JSON.stringify(snapshot)).not.toThrow();
  });
});
