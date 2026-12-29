import { describe, expect, it } from "vitest";
import {
  computeShippingRateMinor,
  selectShippingRate,
  selectShippingZone,
  type ShippingRateRecord,
  type ShippingZoneRecord,
} from "./shipping-engine";

const zones: ShippingZoneRecord[] = [
  { id: "z-lagos", code: "lagos", name: "Lagos", regions: ["Lagos"], isActive: true },
  { id: "z-wide", code: "nigeria-wide", name: "Rest of Nigeria", regions: [], isActive: true },
  { id: "z-off", code: "paused", name: "Paused", regions: ["Abuja"], isActive: false },
];

const rates: ShippingRateRecord[] = [
  {
    methodId: "m1",
    zoneId: "z-lagos",
    currencyCode: "NGN",
    minWeightGrams: 0,
    maxWeightGrams: null,
    basePriceMinor: 350000,
    perKgMinor: 0,
    isActive: true,
  },
  {
    methodId: "m1",
    zoneId: "z-wide",
    currencyCode: "NGN",
    minWeightGrams: 0,
    maxWeightGrams: 5000,
    basePriceMinor: 550000,
    perKgMinor: 10000,
    isActive: true,
  },
  {
    methodId: "m1",
    zoneId: "z-wide",
    currencyCode: "NGN",
    minWeightGrams: 5001,
    maxWeightGrams: null,
    basePriceMinor: 800000,
    perKgMinor: 10000,
    isActive: true,
  },
];

describe("shipping engine", () => {
  it("prefers a region-specific zone over the catch-all zone", () => {
    expect(selectShippingZone(zones, "lagos")?.id).toBe("z-lagos");
    expect(selectShippingZone(zones, " Lagos ")?.id).toBe("z-lagos");
    expect(selectShippingZone(zones, "Kano")?.id).toBe("z-wide");
    expect(selectShippingZone(zones, undefined)?.id).toBe("z-wide");
  });

  it("ignores inactive zones even when a region matches", () => {
    expect(selectShippingZone(zones, "Abuja")?.id).toBe("z-wide");
  });

  it("returns null when no active catch-all zone exists", () => {
    expect(selectShippingZone([zones[0]], "Kano")).toBeNull();
  });

  it("selects a rate by method, zone, currency and weight bracket", () => {
    const light = selectShippingRate(rates, {
      methodId: "m1",
      zoneId: "z-wide",
      currencyCode: "NGN",
      weightGrams: 500,
    });
    expect(light?.minWeightGrams).toBe(0);

    const heavy = selectShippingRate(rates, {
      methodId: "m1",
      zoneId: "z-wide",
      currencyCode: "NGN",
      weightGrams: 6000,
    });
    expect(heavy?.minWeightGrams).toBe(5001);

    expect(
      selectShippingRate(rates, {
        methodId: "m1",
        zoneId: "z-wide",
        currencyCode: "USD",
        weightGrams: 500,
      }),
    ).toBeNull();
  });

  it("computes base + per started kilogram in integer minor units", () => {
    const base = { basePriceMinor: 550000, perKgMinor: 10000 };
    expect(computeShippingRateMinor(base, 0)).toBe(BigInt(550000));
    expect(computeShippingRateMinor(base, 1)).toBe(BigInt(560000));
    expect(computeShippingRateMinor(base, 1000)).toBe(BigInt(560000));
    expect(computeShippingRateMinor(base, 1001)).toBe(BigInt(570000));
  });

  it("rejects negative weights", () => {
    expect(() =>
      computeShippingRateMinor({ basePriceMinor: 100, perKgMinor: 0 }, -1),
    ).toThrow(RangeError);
  });
});
