import { describe, expect, it } from "vitest";
import { applyBasisPoints, formatNgn, nairaStringToKobo, sumKobo } from "./money";

describe("money utilities", () => {
  it("formats integer kobo values as NGN", () => {
    expect(formatNgn(BigInt(2500000))).toBe("₦25,000");
    expect(formatNgn(BigInt(2500050))).toBe("₦25,000.50");
    expect(formatNgn(125000, { showDecimals: true })).toBe("₦1,250.00");
    expect(formatNgn(BigInt(-50000))).toBe("-₦500");
  });

  it("parses Naira decimal strings into integer kobo without floats", () => {
    expect(nairaStringToKobo("12500")).toBe(BigInt(1_250_000));
    expect(nairaStringToKobo("12,500.5")).toBe(BigInt(1_250_050));
    expect(nairaStringToKobo("0.99")).toBe(BigInt(99));
    expect(() => nairaStringToKobo("10.999")).toThrow(TypeError);
    expect(() => nairaStringToKobo("abc")).toThrow(TypeError);
  });

  it("sums kobo arrays safely", () => {
    expect(sumKobo([BigInt(100), BigInt(250), BigInt(50)])).toBe(BigInt(400));
  });

  it("applies basis points with half-up rounding", () => {
    expect(applyBasisPoints(BigInt(10001), 5000)).toBe(BigInt(5001));
    expect(applyBasisPoints(BigInt(200000), 10000)).toBe(BigInt(200000));
    expect(() => applyBasisPoints(BigInt(100), 10001)).toThrow(RangeError);
  });
});
