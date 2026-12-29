import {
  assertMinorUnitExponent,
  decimalStringToMinor,
  parseDecimalRate,
} from "@/lib/currency";

/**
 * Decimal-safe global landed-cost and selling-price engine.
 * All money values are BigInt minor units; exchange rates and percentages are
 * applied as exact BigInt rationals. No floating-point math is used for money,
 * rates, margins or rounding.
 */

export type RoundingMode = "half_up" | "up" | "down";
export type PricingScope = "global" | "market" | "category" | "product" | "variant";
export type PricingMethod =
  | "percentage_markup"
  | "target_gross_margin"
  | "fixed_fee"
  | "minimum_profit"
  | "manual_override";

export class PriceEngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PriceEngineError";
  }
}

const BASIS_POINT_DENOMINATOR = BigInt(10_000);

function pow10(exponent: number): bigint {
  if (!Number.isInteger(exponent) || exponent < 0) {
    throw new PriceEngineError("Decimal shift must be a non-negative integer.");
  }
  return BigInt(10) ** BigInt(exponent);
}

function assertNonNegativeBigInt(value: bigint, label: string): void {
  if (value < BigInt(0)) {
    throw new PriceEngineError(`${label} cannot be negative.`);
  }
}

function assertBasisPoints(value: number | undefined, label: string, max = 100_000): number {
  const resolved = value ?? 0;
  if (!Number.isInteger(resolved) || resolved < 0 || resolved > max) {
    throw new PriceEngineError(`${label} must be a whole number between 0 and ${max}.`);
  }
  return resolved;
}

function nonNegativeBigInt(value: bigint | undefined, label: string): bigint {
  const resolved = value ?? BigInt(0);
  assertNonNegativeBigInt(resolved, label);
  return resolved;
}

/**
 * Divides an integer numerator by a positive denominator using exact BigInt
 * arithmetic. `increment` rounds to the nearest step (for example 5 minor
 * units). "half_up" means half away from zero.
 */
export function divideRounded(
  numerator: bigint,
  denominator: bigint,
  mode: RoundingMode = "half_up",
  increment = 1,
): bigint {
  if (denominator <= BigInt(0)) {
    throw new PriceEngineError("Denominator must be positive.");
  }
  if (!Number.isInteger(increment) || increment <= 0) {
    throw new PriceEngineError("Rounding increment must be a positive whole number.");
  }
  const step = BigInt(increment);
  const effectiveDenominator = denominator * step;
  const isNegative = numerator < BigInt(0);
  const absolute = isNegative ? -numerator : numerator;
  const quotient = absolute / effectiveDenominator;
  const remainder = absolute % effectiveDenominator;

  let adjusted = quotient;
  if (remainder !== BigInt(0)) {
    if (mode === "up") {
      adjusted = quotient + BigInt(1);
    } else if (mode === "half_up" && remainder * BigInt(2) >= effectiveDenominator) {
      adjusted = quotient + BigInt(1);
    }
  }

  const result = adjusted * step;
  return isNegative ? -result : result;
}

export function applyBasisPoints(
  amountMinor: bigint,
  basisPoints: number,
  mode: RoundingMode = "half_up",
  increment = 1,
): bigint {
  const bps = assertBasisPoints(basisPoints, "Basis points");
  return divideRounded(amountMinor * BigInt(bps), BASIS_POINT_DENOMINATOR, mode, increment);
}

export type RateConversionInput = {
  amountMinor: bigint;
  fromExponent: number;
  toExponent: number;
  rate: string;
  bufferBasisPoints?: number;
  roundingMode?: RoundingMode;
  roundingIncrementMinor?: number;
};

/**
 * Converts minor units using a positive decimal major-unit rate.
 * `bufferBasisPoints` is applied to the rate (rate * (1 + bps/10000)) before
 * conversion, rounded half away from zero at the target minor unit/increment.
 */
export function convertMinorUnitsWithRate(input: RateConversionInput): bigint {
  assertMinorUnitExponent(input.fromExponent);
  assertMinorUnitExponent(input.toExponent);
  const rate = parseDecimalRate(input.rate);
  const buffer = assertBasisPoints(input.bufferBasisPoints, "FX buffer", 5000);

  const numerator =
    input.amountMinor *
    rate.numerator *
    (BASIS_POINT_DENOMINATOR + BigInt(buffer));
  const shift = input.fromExponent + rate.scale - input.toExponent;
  const denominator =
    shift >= 0
      ? pow10(shift) * BASIS_POINT_DENOMINATOR
      : BASIS_POINT_DENOMINATOR;

  const adjustedNumerator = shift >= 0 ? numerator : numerator * pow10(-shift);
  return divideRounded(
    adjustedNumerator,
    denominator,
    input.roundingMode ?? "half_up",
    input.roundingIncrementMinor ?? 1,
  );
}

export type SupplierPriceTier = {
  minQuantity: number;
  unitPriceMinor: bigint;
};

export type LandedCostInputs = {
  supplierCurrencyCode: string;
  reportingCurrencyCode: string;
  supplierCurrencyExponent: number;
  reportingCurrencyExponent: number;
  supplierUnitPriceMinor: bigint;
  supplierPriceTiers?: SupplierPriceTier[];
  quantity: number;
  moq: number;
  /** 1 supplier major unit = X reporting major units (decimal string). */
  supplierFxRate: string;
  bufferBasisPoints?: number;
  /** All monetary cost inputs are reporting-currency minor units per unit. */
  chinaDomesticShippingMinor?: bigint;
  internationalFreightMinor?: bigint;
  volumetricShippingMinor?: bigint;
  insuranceMinor?: bigint;
  insuranceBasisPoints?: number;
  dutiesTaxesMinor?: bigint;
  dutiesTaxesBasisPoints?: number;
  clearingCostsMinor?: bigint;
  localLastMileMinor?: bigint;
  paymentProcessingFeeBasisPoints?: number;
  paymentProcessingFixedMinor?: bigint;
  serviceFeeBasisPoints?: number;
  serviceFeeFixedMinor?: bigint;
};

export type LandedCostLine = {
  key: string;
  label: string;
  amountMinor: bigint;
};

export type LandedCostResult = {
  supplierCurrencyCode: string;
  reportingCurrencyCode: string;
  supplierCurrencyExponent: number;
  reportingCurrencyExponent: number;
  supplierFxRate: string;
  bufferBasisPoints: number;
  quantity: number;
  moq: number;
  supplierUnitPriceMinor: bigint;
  appliedUnitPriceMinor: bigint;
  appliedTierMinQuantity: number | null;
  goodsCostReportingMinor: bigint;
  lines: LandedCostLine[];
  totalLandedCostMinor: bigint;
};

export function selectSupplierTierPrice(input: {
  supplierUnitPriceMinor: bigint;
  supplierPriceTiers?: SupplierPriceTier[];
  quantity: number;
  moq: number;
}): {
  appliedUnitPriceMinor: bigint;
  appliedTierMinQuantity: number | null;
  tierUnitPriceMinor: bigint;
} {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new PriceEngineError("Quantity must be a positive whole number.");
  }
  if (!Number.isInteger(input.moq) || input.moq <= 0) {
    throw new PriceEngineError("MOQ must be a positive whole number.");
  }
  if (input.quantity < input.moq) {
    throw new PriceEngineError(
      `Quantity must meet the supplier MOQ of ${input.moq} units.`,
    );
  }
  assertNonNegativeBigInt(input.supplierUnitPriceMinor, "Supplier unit price");

  let selectedPrice = input.supplierUnitPriceMinor;
  let selectedTier: SupplierPriceTier | null = null;
  for (const tier of input.supplierPriceTiers ?? []) {
    if (!Number.isInteger(tier.minQuantity) || tier.minQuantity <= 0) {
      throw new PriceEngineError("Supplier price tier quantities must be positive whole numbers.");
    }
    assertNonNegativeBigInt(tier.unitPriceMinor, "Supplier tier unit price");
    if (
      tier.minQuantity <= input.quantity &&
      (selectedTier === null || tier.minQuantity > selectedTier.minQuantity)
    ) {
      selectedTier = tier;
      selectedPrice = tier.unitPriceMinor;
    }
  }

  return {
    appliedUnitPriceMinor: selectedPrice,
    appliedTierMinQuantity: selectedTier?.minQuantity ?? null,
    tierUnitPriceMinor: selectedPrice,
  };
}

export function calculateLandedCost(input: LandedCostInputs): LandedCostResult {
  assertMinorUnitExponent(input.supplierCurrencyExponent);
  assertMinorUnitExponent(input.reportingCurrencyExponent);
  assertBasisPoints(input.bufferBasisPoints, "FX buffer", 5000);

  const tier = selectSupplierTierPrice({
    supplierUnitPriceMinor: input.supplierUnitPriceMinor,
    supplierPriceTiers: input.supplierPriceTiers,
    quantity: input.quantity,
    moq: input.moq,
  });

  const goodsCost = convertMinorUnitsWithRate({
    amountMinor: tier.appliedUnitPriceMinor,
    fromExponent: input.supplierCurrencyExponent,
    toExponent: input.reportingCurrencyExponent,
    rate: input.supplierFxRate,
    bufferBasisPoints: input.bufferBasisPoints ?? 0,
  });

  const chinaDomestic = nonNegativeBigInt(input.chinaDomesticShippingMinor, "China domestic shipping");
  const internationalFreight = nonNegativeBigInt(input.internationalFreightMinor, "International freight");
  const volumetric = nonNegativeBigInt(input.volumetricShippingMinor, "Volumetric shipping");
  const shipping = chinaDomestic + internationalFreight + volumetric;

  const insuranceFixed = nonNegativeBigInt(input.insuranceMinor, "Insurance");
  const insuranceRate = applyBasisPoints(
    goodsCost + shipping,
    assertBasisPoints(input.insuranceBasisPoints, "Insurance rate", 10_000),
  );
  const insurance = insuranceFixed + insuranceRate;

  const dutiesFixed = nonNegativeBigInt(input.dutiesTaxesMinor, "Duties and taxes");
  const dutiesRate = applyBasisPoints(
    goodsCost + shipping + insurance,
    assertBasisPoints(input.dutiesTaxesBasisPoints, "Duties and taxes rate", 10_000),
  );
  const duties = dutiesFixed + dutiesRate;

  const clearing = nonNegativeBigInt(input.clearingCostsMinor, "Clearing costs");
  const localLastMile = nonNegativeBigInt(input.localLastMileMinor, "Local last-mile delivery");

  const feeBase = goodsCost + shipping + insurance + duties + clearing + localLastMile;

  const paymentFeeFixed = nonNegativeBigInt(
    input.paymentProcessingFixedMinor,
    "Payment processing fixed fee",
  );
  const paymentFeeRate = applyBasisPoints(
    feeBase,
    assertBasisPoints(input.paymentProcessingFeeBasisPoints, "Payment processing rate", 10_000),
  );
  const paymentFee = paymentFeeFixed + paymentFeeRate;

  const serviceFeeFixed = nonNegativeBigInt(input.serviceFeeFixedMinor, "Service fee");
  const serviceFeeRate = applyBasisPoints(
    feeBase,
    assertBasisPoints(input.serviceFeeBasisPoints, "Service fee rate", 10_000),
  );
  const serviceFee = serviceFeeFixed + serviceFeeRate;

  const lines: LandedCostLine[] = [
    { key: "supplier_goods", label: "Supplier unit price (converted)", amountMinor: goodsCost },
    { key: "china_domestic_shipping", label: "China domestic shipping", amountMinor: chinaDomestic },
    { key: "international_freight", label: "International freight", amountMinor: internationalFreight },
    { key: "volumetric_shipping", label: "Volumetric shipping", amountMinor: volumetric },
    { key: "insurance", label: "Insurance", amountMinor: insurance },
    { key: "duties_taxes", label: "Duties and taxes", amountMinor: duties },
    { key: "clearing", label: "Clearing costs", amountMinor: clearing },
    { key: "local_last_mile", label: "Local last-mile delivery", amountMinor: localLastMile },
    { key: "payment_processing", label: "Payment processing fees", amountMinor: paymentFee },
    { key: "service_fee", label: "Service fees", amountMinor: serviceFee },
  ];

  const totalLandedCostMinor = lines.reduce(
    (total, line) => total + line.amountMinor,
    BigInt(0),
  );

  return {
    supplierCurrencyCode: input.supplierCurrencyCode.toUpperCase(),
    reportingCurrencyCode: input.reportingCurrencyCode.toUpperCase(),
    supplierCurrencyExponent: input.supplierCurrencyExponent,
    reportingCurrencyExponent: input.reportingCurrencyExponent,
    supplierFxRate: input.supplierFxRate,
    bufferBasisPoints: input.bufferBasisPoints ?? 0,
    quantity: input.quantity,
    moq: input.moq,
    supplierUnitPriceMinor: input.supplierUnitPriceMinor,
    appliedUnitPriceMinor: tier.appliedUnitPriceMinor,
    appliedTierMinQuantity: tier.appliedTierMinQuantity,
    goodsCostReportingMinor: goodsCost,
    lines,
    totalLandedCostMinor,
  };
}

export type PricingRuleInput = {
  id?: string;
  version?: number;
  name: string;
  scope: PricingScope;
  scopeRef?: string | null;
  method: PricingMethod;
  config?: Record<string, unknown>;
  currencyCode?: string | null;
  minimumMarginBasisPoints?: number | null;
  marginAlertThresholdBasisPoints?: number;
  promotionalDiscountBasisPoints?: number;
  isActive?: boolean;
};

export type PricingRuleTarget = {
  variantId?: string | null;
  productId?: string | null;
  categoryId?: string | null;
  marketId?: string | null;
  marketCode?: string | null;
};

export const PRICING_SCOPE_PRIORITY: readonly PricingScope[] = [
  "variant",
  "product",
  "category",
  "market",
  "global",
];

function scopeMatches(rule: PricingRuleInput, target: PricingRuleTarget): boolean {
  const ref = rule.scopeRef?.trim() ?? "";
  switch (rule.scope) {
    case "global":
      return ref === "";
    case "variant":
      return Boolean(target.variantId) && ref === target.variantId;
    case "product":
      return Boolean(target.productId) && ref === target.productId;
    case "category":
      return Boolean(target.categoryId) && ref === target.categoryId;
    case "market":
      return (
        (Boolean(target.marketId) && ref === target.marketId) ||
        (Boolean(target.marketCode) && ref === target.marketCode)
      );
    default:
      return false;
  }
}

/**
 * Resolves the most specific active pricing rule:
 * variant -> product -> category -> market -> global.
 */
export function resolvePricingRule(
  rules: PricingRuleInput[],
  target: PricingRuleTarget,
): PricingRuleInput | null {
  for (const scope of PRICING_SCOPE_PRIORITY) {
    const match = rules.find(
      (rule) =>
        rule.isActive !== false &&
        rule.scope === scope &&
        scopeMatches(rule, target),
    );
    if (match) return match;
  }
  return null;
}

function configInteger(
  config: Record<string, unknown>,
  key: string,
  options?: { min?: number; max?: number },
): number | null {
  const raw = config[key];
  if (raw === undefined || raw === null || raw === "") return null;
  const value = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isInteger(value)) {
    throw new PriceEngineError(`Pricing rule "${key}" must be a whole number.`);
  }
  if (options?.min !== undefined && value < options.min) {
    throw new PriceEngineError(`Pricing rule "${key}" is below its minimum.`);
  }
  if (options?.max !== undefined && value > options.max) {
    throw new PriceEngineError(`Pricing rule "${key}" exceeds its maximum.`);
  }
  return value;
}

function configBigInt(config: Record<string, unknown>, key: string): bigint | null {
  const raw = config[key];
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "bigint") {
    assertNonNegativeBigInt(raw, `Pricing rule "${key}"`);
    return raw;
  }
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) {
    throw new PriceEngineError(`Pricing rule "${key}" must be a non-negative whole minor-unit amount.`);
  }
  return BigInt(text);
}

export type SellingPriceInput = {
  landedCost: LandedCostResult;
  marketCurrencyCode: string;
  marketCurrencyExponent: number;
  /** 1 reporting major unit = X market major units (decimal string). */
  reportingToMarketRate: string;
  marketBufferBasisPoints?: number;
  rule: PricingRuleInput;
  rounding?: { mode?: RoundingMode; incrementMinor?: number };
  supplierFxSource?: string;
  supplierFxEffectiveAt?: string | null;
  reportingToMarketFxSource?: string;
  reportingToMarketFxEffectiveAt?: string | null;
  calculatedAt?: string;
};

export type SellingPriceResult = {
  currencyCode: string;
  sellingPriceMinor: bigint;
  compareAtPriceMinor: bigint | null;
  costInMarketCurrencyMinor: bigint;
  marginBasisPoints: number;
  markupBasisPoints: number;
  belowMinimumMargin: boolean;
  belowAlertThreshold: boolean;
  warnings: string[];
  rule: {
    id: string | null;
    version: number | null;
    name: string;
    scope: PricingScope;
    method: PricingMethod;
  };
  fx: {
    supplierToReportingRate: string;
    reportingToMarketRate: string;
    supplierSource: string;
    marketSource: string;
    supplierEffectiveAt: string | null;
    marketEffectiveAt: string | null;
    bufferBasisPoints: number;
    marketBufferBasisPoints: number;
  };
  landedCost: {
    totalLandedCostMinor: bigint;
    reportingCurrencyCode: string;
    costVersion: string | null;
  };
  calculatedAt: string;
  applyPromotionalDiscount: boolean;
};

export function ratioBasisPoints(numerator: bigint, denominator: bigint): number {
  if (denominator === BigInt(0)) return 0;
  return Number(divideRounded(numerator * BASIS_POINT_DENOMINATOR, denominator, "half_up"));
}

function marginFloorPrice(costMinor: bigint, marginBasisPoints: number): bigint {
  if (marginBasisPoints <= 0) return costMinor;
  if (marginBasisPoints >= 10_000) {
    throw new PriceEngineError("Minimum margin must be less than 100%.");
  }
  return divideRounded(
    costMinor * BASIS_POINT_DENOMINATOR,
    BASIS_POINT_DENOMINATOR - BigInt(marginBasisPoints),
    "up",
  );
}

export function calculateSellingPrice(input: SellingPriceInput): SellingPriceResult {
  const { landedCost, rule } = input;
  assertMinorUnitExponent(input.marketCurrencyExponent);
  const roundingMode = input.rounding?.mode ?? "half_up";
  const roundingIncrement = input.rounding?.incrementMinor ?? 1;
  if (!Number.isInteger(roundingIncrement) || roundingIncrement <= 0) {
    throw new PriceEngineError("Rounding increment must be a positive whole number.");
  }

  const config = rule.config ?? {};
  const warnings: string[] = [];
  let prePromoReportingPrice: bigint | null = null;
  let prePromoMarketPrice: bigint;

  if (rule.method === "manual_override") {
    const ruleCurrency = rule.currencyCode?.toUpperCase() ?? null;
    if (!ruleCurrency || ruleCurrency !== input.marketCurrencyCode.toUpperCase()) {
      throw new PriceEngineError(
        "Manual override rule currency must match the market currency being priced.",
      );
    }
    const priceMajor = config.price_major;
    const priceMinorRaw = config.price_minor;
    let overrideMinor: bigint;
    if (priceMajor !== undefined && priceMajor !== null && String(priceMajor).trim() !== "") {
      overrideMinor = decimalStringToMinor(String(priceMajor), input.marketCurrencyExponent);
    } else if (priceMinorRaw !== undefined && priceMinorRaw !== null && String(priceMinorRaw).trim() !== "") {
      if (!/^\d+$/.test(String(priceMinorRaw).trim())) {
        throw new PriceEngineError("Manual override price_minor must be a whole non-negative number.");
      }
      overrideMinor = BigInt(String(priceMinorRaw).trim());
    } else {
      throw new PriceEngineError("Manual override requires a price.");
    }
    prePromoMarketPrice = divideRounded(overrideMinor, BigInt(1), roundingMode, roundingIncrement);
  } else {
    const baseCost = landedCost.totalLandedCostMinor;
    if (rule.method === "percentage_markup") {
      const basisPoints = configInteger(config, "basis_points", { min: 0, max: 100_000 }) ?? 0;
      prePromoReportingPrice =
        baseCost + applyBasisPoints(baseCost, basisPoints, "half_up");
    } else if (rule.method === "target_gross_margin") {
      const basisPoints = configInteger(config, "basis_points", { min: 1, max: 9_999 });
      if (basisPoints === null) {
        throw new PriceEngineError("Target gross margin rule requires basis_points between 1 and 9999.");
      }
      prePromoReportingPrice = divideRounded(
        baseCost * BASIS_POINT_DENOMINATOR,
        BASIS_POINT_DENOMINATOR - BigInt(basisPoints),
        "up",
      );
    } else if (rule.method === "fixed_fee") {
      const fixedFee = configBigInt(config, "fixed_minor");
      if (fixedFee === null) {
        throw new PriceEngineError("Fixed fee rule requires fixed_minor in reporting currency minor units.");
      }
      prePromoReportingPrice = baseCost + fixedFee;
    } else if (rule.method === "minimum_profit") {
      const minimumProfit = configBigInt(config, "minimum_profit_minor");
      if (minimumProfit === null) {
        throw new PriceEngineError(
          "Minimum profit rule requires minimum_profit_minor in reporting currency minor units.",
        );
      }
      const profitFloor = baseCost + minimumProfit;
      const minMargin = rule.minimumMarginBasisPoints;
      prePromoReportingPrice =
        minMargin !== null && minMargin !== undefined && minMargin > 0
          ? profitFloor > marginFloorPrice(baseCost, minMargin)
            ? profitFloor
            : marginFloorPrice(baseCost, minMargin)
          : profitFloor;
    } else {
      throw new PriceEngineError(`Unsupported pricing method "${String(rule.method)}".`);
    }

    prePromoMarketPrice = convertMinorUnitsWithRate({
      amountMinor: prePromoReportingPrice,
      fromExponent: landedCost.reportingCurrencyExponent,
      toExponent: input.marketCurrencyExponent,
      rate: input.reportingToMarketRate,
      bufferBasisPoints: input.marketBufferBasisPoints ?? 0,
      roundingMode,
      roundingIncrementMinor: roundingIncrement,
    });
  }

  const originalMarketPrice = prePromoMarketPrice;
  const promoBps = assertBasisPoints(
    rule.promotionalDiscountBasisPoints,
    "Promotional discount",
    9_000,
  );
  let sellingPriceMinor = originalMarketPrice;
  if (promoBps > 0) {
    const discount = divideRounded(
      originalMarketPrice * BigInt(promoBps),
      BASIS_POINT_DENOMINATOR,
      "half_up",
      roundingIncrement,
    );
    sellingPriceMinor = originalMarketPrice - discount > BigInt(0)
      ? originalMarketPrice - discount
      : BigInt(0);
  }

  const compareAtPriceMinor =
    promoBps > 0 && originalMarketPrice > sellingPriceMinor
      ? originalMarketPrice
      : null;

  const costInMarketCurrencyMinor = convertMinorUnitsWithRate({
    amountMinor: landedCost.totalLandedCostMinor,
    fromExponent: landedCost.reportingCurrencyExponent,
    toExponent: input.marketCurrencyExponent,
    rate: input.reportingToMarketRate,
    bufferBasisPoints: input.marketBufferBasisPoints ?? 0,
    roundingMode: "half_up",
    roundingIncrementMinor: 1,
  });

  const profitMinor = sellingPriceMinor - costInMarketCurrencyMinor;
  const marginBasisPoints = ratioBasisPoints(profitMinor, sellingPriceMinor);
  const markupBasisPoints = ratioBasisPoints(profitMinor, costInMarketCurrencyMinor);

  const minimumMargin = rule.minimumMarginBasisPoints;
  const belowMinimumMargin =
    minimumMargin !== null &&
    minimumMargin !== undefined &&
    marginBasisPoints < minimumMargin;
  if (belowMinimumMargin) {
    warnings.push(
      `Gross margin ${(marginBasisPoints / 100).toFixed(2)}% is below the configured minimum of ${(minimumMargin / 100).toFixed(2)}%.`,
    );
  }

  const alertThreshold = assertBasisPoints(
    rule.marginAlertThresholdBasisPoints ?? 0,
    "Margin alert threshold",
    10_000,
  );
  const belowAlertThreshold = marginBasisPoints < alertThreshold;
  if (belowAlertThreshold) {
    warnings.push(
      `Gross margin ${(marginBasisPoints / 100).toFixed(2)}% is below the margin alert threshold of ${(alertThreshold / 100).toFixed(2)}%.`,
    );
  }

  return {
    currencyCode: input.marketCurrencyCode.toUpperCase(),
    sellingPriceMinor,
    compareAtPriceMinor,
    costInMarketCurrencyMinor,
    marginBasisPoints,
    markupBasisPoints,
    belowMinimumMargin,
    belowAlertThreshold,
    warnings,
    rule: {
      id: rule.id ?? null,
      version: rule.version ?? null,
      name: rule.name,
      scope: rule.scope,
      method: rule.method,
    },
    fx: {
      supplierToReportingRate: landedCost.supplierFxRate,
      reportingToMarketRate: input.reportingToMarketRate,
      supplierSource: input.supplierFxSource ?? "Configured rate",
      marketSource: input.reportingToMarketFxSource ?? "Configured rate",
      supplierEffectiveAt: input.supplierFxEffectiveAt ?? null,
      marketEffectiveAt: input.reportingToMarketFxEffectiveAt ?? null,
      bufferBasisPoints: landedCost.bufferBasisPoints,
      marketBufferBasisPoints: input.marketBufferBasisPoints ?? 0,
    },
    landedCost: {
      totalLandedCostMinor: landedCost.totalLandedCostMinor,
      reportingCurrencyCode: landedCost.reportingCurrencyCode,
      costVersion: null,
    },
    calculatedAt: input.calculatedAt ?? new Date().toISOString(),
    applyPromotionalDiscount: promoBps > 0,
  };
}

export type LandedCostSnapshotJson = {
  supplierCurrencyCode: string;
  reportingCurrencyCode: string;
  supplierCurrencyExponent: number;
  reportingCurrencyExponent: number;
  supplierFxRate: string;
  bufferBasisPoints: number;
  quantity: number;
  moq: number;
  supplierUnitPriceMinor: string;
  appliedUnitPriceMinor: string;
  appliedTierMinQuantity: number | null;
  goodsCostReportingMinor: string;
  lines: Array<{ key: string; label: string; amountMinor: string }>;
  totalLandedCostMinor: string;
};

/** JSON-safe private cost breakdown: BigInt values are stored as strings. */
export function serializeLandedCost(cost: LandedCostResult): LandedCostSnapshotJson {
  return {
    supplierCurrencyCode: cost.supplierCurrencyCode,
    reportingCurrencyCode: cost.reportingCurrencyCode,
    supplierCurrencyExponent: cost.supplierCurrencyExponent,
    reportingCurrencyExponent: cost.reportingCurrencyExponent,
    supplierFxRate: cost.supplierFxRate,
    bufferBasisPoints: cost.bufferBasisPoints,
    quantity: cost.quantity,
    moq: cost.moq,
    supplierUnitPriceMinor: cost.supplierUnitPriceMinor.toString(),
    appliedUnitPriceMinor: cost.appliedUnitPriceMinor.toString(),
    appliedTierMinQuantity: cost.appliedTierMinQuantity,
    goodsCostReportingMinor: cost.goodsCostReportingMinor.toString(),
    lines: cost.lines.map((line) => ({
      key: line.key,
      label: line.label,
      amountMinor: line.amountMinor.toString(),
    })),
    totalLandedCostMinor: cost.totalLandedCostMinor.toString(),
  };
}
