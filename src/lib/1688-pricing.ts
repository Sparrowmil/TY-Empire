import Decimal from "decimal.js";

export class PricingInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PricingInputError";
  }
}

export const MONEY_2DP_PATTERN = /^\d{1,8}(?:\.\d{1,2})?$/;
export const MARGIN_PATTERN = /^\d{1,3}(?:\.\d{1,2})?$/;
export const WEIGHT_PATTERN = /^\d{1,4}(?:\.\d{1,3})?$/;

export function isPositiveDecimalString(value: string, pattern?: RegExp): boolean {
  const trimmed = value.trim();
  if (pattern && !pattern.test(trimmed)) return false;
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return false;
  const parsed = new Decimal(trimmed);
  return parsed.isFinite() && parsed.greaterThan(0);
}

export function isNonNegativeDecimalString(value: string, pattern?: RegExp): boolean {
  const trimmed = value.trim();
  if (pattern && !pattern.test(trimmed)) return false;
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return false;
  const parsed = new Decimal(trimmed);
  return parsed.isFinite() && parsed.greaterThanOrEqualTo(0);
}

export type LandedCostInput = {
  costCny: string;
  domesticCny?: string | null;
  weightKg: string;
  fxRateCnyToNgn: string;
  freightPerKgNgn: string;
  marginMultiplier: string;
};

export type LandedCostResult = {
  rawNgn: string;
  ngnRounded: string;
  weightGrams: number;
};

function parseDecimal(value: string | null | undefined, label: string): Decimal {
  if (value === null || value === undefined) {
    throw new PricingInputError(`${label} is required.`);
  }
  const trimmed = String(value).trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new PricingInputError(`${label} must be a non-negative decimal number.`);
  }
  const parsed = new Decimal(trimmed);
  if (!parsed.isFinite()) {
    throw new PricingInputError(`${label} must be a finite decimal number.`);
  }
  return parsed;
}

/**
 * Mirrors public.calculate_ngn_price in SQL:
 * ((cost + domestic) * fx + weight * freight) * margin, rounded to the nearest 100 NGN.
 * All inputs are decimal strings; no JavaScript floating-point arithmetic is used.
 */
export function calculateLandedNgn(input: LandedCostInput): LandedCostResult {
  const cost = parseDecimal(input.costCny, "Supplier cost");
  const domestic = parseDecimal(input.domesticCny ?? "0", "Domestic shipping cost");
  const weight = parseDecimal(input.weightKg, "Weight");
  const fxRate = parseDecimal(input.fxRateCnyToNgn, "CNY to NGN exchange rate");
  const freight = parseDecimal(input.freightPerKgNgn, "Freight rate per kg");
  const margin = parseDecimal(input.marginMultiplier, "Profit margin multiplier");

  if (fxRate.lessThanOrEqualTo(0)) {
    throw new PricingInputError("CNY to NGN exchange rate must be positive.");
  }
  if (margin.lessThanOrEqualTo(0)) {
    throw new PricingInputError("Profit margin multiplier must be positive.");
  }

  const raw = cost
    .plus(domestic)
    .times(fxRate)
    .plus(weight.times(freight))
    .times(margin);

  const rounded = raw.div(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(100);

  return {
    rawNgn: raw.toFixed(2),
    ngnRounded: rounded.toFixed(2),
    weightGrams: weight.times(1000).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber(),
  };
}

export function ngnToKobo(ngn: string): bigint {
  return BigInt(new Decimal(ngn).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));
}

export function formatNgnAmount(ngn: string): string {
  try {
    return `₦${Number(ngn).toLocaleString("en-NG", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  } catch {
    return `₦${ngn}`;
  }
}
