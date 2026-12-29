import "server-only";

import Decimal from "decimal.js";
import { applyBasisPoints, sumKobo } from "@/lib/money";

export type QuotationCalculationInput = {
  /** Supplier cost in foreign currency minor units (e.g. USD cents, GBP pence). */
  supplierCostMinor: bigint;
  /** Exchange rate of 1 unit of foreign currency in NGN (e.g. "1600.50"). */
  exchangeRateToNgn: string;
  /** International shipping fee billed to customer in kobo. */
  shippingKobo: bigint;
  /** Transit insurance billed to customer in kobo. */
  insuranceKobo: bigint;
  /** Estimated customs duties & taxes billed to customer in kobo. */
  dutiesTaxesKobo: bigint;
  /** Procurement & handling fee in kobo. */
  handlingFeeKobo: bigint;
  /** Company service charge in kobo. */
  serviceChargeKobo: bigint;
  /** Local Nigerian delivery fee in kobo. */
  localDeliveryKobo: bigint;
  /** Required deposit percentage in basis points (0–10000). */
  depositBasisPoints: number;
};

export type CustomerQuotationBreakdown = {
  subtotalKobo: bigint;
  shippingKobo: bigint;
  insuranceKobo: bigint;
  dutiesTaxesKobo: bigint;
  handlingFeeKobo: bigint;
  serviceChargeKobo: bigint;
  localDeliveryKobo: bigint;
  totalKobo: bigint;
  depositBasisPoints: number;
  depositRequiredKobo: bigint;
  balanceOnDeliveryKobo: bigint;
};

export type InternalQuotationCalculation = {
  supplierCostNgnKobo: bigint;
  exchangeRateToNgn: string;
  customerBreakdown: CustomerQuotationBreakdown;
};

/**
 * Converts a foreign-currency supplier cost (minor units) into NGN kobo
 * using high-precision Decimal arithmetic rounded half-up to the nearest kobo.
 * Notice that 1 foreign minor unit * exchangeRateToNgn equals 1 NGN kobo when
 * both currencies have 2 decimal places (100 minor units per major unit).
 */
export function convertForeignMinorToNgnKobo(
  supplierCostMinor: bigint,
  exchangeRateToNgn: string,
): bigint {
  if (supplierCostMinor < BigInt(0)) {
    throw new RangeError("Supplier cost cannot be negative.");
  }

  let rate: Decimal;
  try {
    rate = new Decimal(exchangeRateToNgn);
  } catch {
    throw new TypeError("Exchange rate must be a valid decimal string.");
  }

  if (!rate.isFinite() || rate.lte(0)) {
    throw new RangeError("Exchange rate must be a positive finite number.");
  }

  const koboDecimal = new Decimal(supplierCostMinor.toString())
    .mul(rate)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);

  return BigInt(koboDecimal.toFixed(0));
}

export function calculateQuotation(
  input: QuotationCalculationInput,
): InternalQuotationCalculation {
  const nonNegativeFields: [string, bigint][] = [
    ["shippingKobo", input.shippingKobo],
    ["insuranceKobo", input.insuranceKobo],
    ["dutiesTaxesKobo", input.dutiesTaxesKobo],
    ["handlingFeeKobo", input.handlingFeeKobo],
    ["serviceChargeKobo", input.serviceChargeKobo],
    ["localDeliveryKobo", input.localDeliveryKobo],
  ];

  for (const [name, value] of nonNegativeFields) {
    if (value < BigInt(0)) {
      throw new RangeError(`${name} cannot be negative.`);
    }
  }

  const supplierCostNgnKobo = convertForeignMinorToNgnKobo(
    input.supplierCostMinor,
    input.exchangeRateToNgn,
  );

  const totalKobo = sumKobo([
    supplierCostNgnKobo,
    input.shippingKobo,
    input.insuranceKobo,
    input.dutiesTaxesKobo,
    input.handlingFeeKobo,
    input.serviceChargeKobo,
    input.localDeliveryKobo,
  ]);

  const depositRequiredKobo = applyBasisPoints(totalKobo, input.depositBasisPoints);

  return {
    supplierCostNgnKobo,
    exchangeRateToNgn: new Decimal(input.exchangeRateToNgn).toFixed(6),
    customerBreakdown: {
      subtotalKobo: supplierCostNgnKobo,
      shippingKobo: input.shippingKobo,
      insuranceKobo: input.insuranceKobo,
      dutiesTaxesKobo: input.dutiesTaxesKobo,
      handlingFeeKobo: input.handlingFeeKobo,
      serviceChargeKobo: input.serviceChargeKobo,
      localDeliveryKobo: input.localDeliveryKobo,
      totalKobo,
      depositBasisPoints: input.depositBasisPoints,
      depositRequiredKobo,
      balanceOnDeliveryKobo: totalKobo - depositRequiredKobo,
    },
  };
}
