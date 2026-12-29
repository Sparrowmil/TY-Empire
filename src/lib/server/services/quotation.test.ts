import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { calculateQuotation, convertForeignMinorToNgnKobo } from "./quotation";

describe("quotation calculator", () => {
  it("converts foreign minor units to NGN kobo using decimal precision", () => {
    // $100.00 (10000 cents) at ₦1,625.50 per USD = ₦162,550.00 (16,255,000 kobo)
    expect(convertForeignMinorToNgnKobo(BigInt(10_000), "1625.50")).toBe(
      BigInt(16_255_000),
    );
  });

  it("rejects non-positive exchange rates and negative costs", () => {
    expect(() => convertForeignMinorToNgnKobo(BigInt(100), "0")).toThrow(RangeError);
    expect(() => convertForeignMinorToNgnKobo(BigInt(-1), "1500")).toThrow(RangeError);
    expect(() => convertForeignMinorToNgnKobo(BigInt(100), "bad")).toThrow(TypeError);
  });

  it("computes total landed cost and deposit breakdown cleanly", () => {
    const result = calculateQuotation({
      supplierCostMinor: BigInt(5_000), // $50.00
      exchangeRateToNgn: "1600",
      shippingKobo: BigInt(1_500_000), // ₦15,000
      insuranceKobo: BigInt(200_000), // ₦2,000
      dutiesTaxesKobo: BigInt(800_000), // ₦8,000
      handlingFeeKobo: BigInt(250_000), // ₦2,500
      serviceChargeKobo: BigInt(800_000), // ₦8,000
      localDeliveryKobo: BigInt(350_000), // ₦3,500
      depositBasisPoints: 5000, // 50%
    });

    // Supplier cost = ₦80,000; fees = ₦39,000; total = ₦119,000
    expect(result.supplierCostNgnKobo).toBe(BigInt(8_000_000));
    expect(result.customerBreakdown.totalKobo).toBe(BigInt(11_900_000));
    expect(result.customerBreakdown.depositRequiredKobo).toBe(BigInt(5_950_000));
    expect(result.customerBreakdown.balanceOnDeliveryKobo).toBe(BigInt(5_950_000));
  });
});
