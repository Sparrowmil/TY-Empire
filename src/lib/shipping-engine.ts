/**
 * Pure shipping selection and rate arithmetic. Rates come exclusively from
 * configured shipping tables; nothing here fabricates a quotation.
 */

export type ShippingZoneRecord = {
  id: string;
  code: string;
  name: string;
  regions: string[];
  isActive: boolean;
};

export type ShippingRateRecord = {
  methodId: string;
  zoneId: string;
  currencyCode: string;
  minWeightGrams: number;
  maxWeightGrams: number | null;
  basePriceMinor: number;
  perKgMinor: number;
  isActive: boolean;
};

export function normalizeRegion(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Picks the zone matching the destination region, preferring region-specific
 * zones over catch-all zones (empty regions list).
 */
export function selectShippingZone(
  zones: readonly ShippingZoneRecord[],
  region?: string | null,
): ShippingZoneRecord | null {
  const active = zones.filter((zone) => zone.isActive);
  const wanted = region ? normalizeRegion(region) : "";

  if (wanted) {
    const exact = active.find((zone) =>
      zone.regions.some((item) => normalizeRegion(item) === wanted),
    );
    if (exact) return exact;
  }

  const catchAll = active.find((zone) => zone.regions.length === 0);
  return catchAll ?? null;
}

/**
 * Returns the matching rate for a method/zone/weight/currency, or null when
 * no configured rate applies.
 */
export function selectShippingRate(
  rates: readonly ShippingRateRecord[],
  input: {
    methodId: string;
    zoneId: string;
    currencyCode: string;
    weightGrams: number;
  },
): ShippingRateRecord | null {
  const weight = Math.max(0, Math.ceil(input.weightGrams));
  const matches = rates
    .filter(
      (rate) =>
        rate.isActive &&
        rate.methodId === input.methodId &&
        rate.zoneId === input.zoneId &&
        rate.currencyCode === input.currencyCode &&
        weight >= rate.minWeightGrams &&
        (rate.maxWeightGrams === null || weight <= rate.maxWeightGrams),
    )
    .sort((a, b) => b.minWeightGrams - a.minWeightGrams);

  return matches[0] ?? null;
}

/**
 * Rate = base price + per started kilogram. All arithmetic is integer minor
 * units with no floating point.
 */
export function computeShippingRateMinor(
  rate: Pick<ShippingRateRecord, "basePriceMinor" | "perKgMinor">,
  weightGrams: number,
): bigint {
  if (
    !Number.isFinite(weightGrams) ||
    weightGrams < 0 ||
    rate.basePriceMinor < 0 ||
    rate.perKgMinor < 0
  ) {
    throw new RangeError("Shipping weights and rates cannot be negative.");
  }
  const chargeableKg = BigInt(Math.ceil(weightGrams / 1000));
  return (
    BigInt(Math.trunc(rate.basePriceMinor)) +
    BigInt(Math.trunc(rate.perKgMinor)) * chargeableKg
  );
}
