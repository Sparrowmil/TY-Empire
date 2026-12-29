import { describe, expect, it } from "vitest";
import {
  convertMinorUnits,
  decimalStringToMinor,
  formatMoney,
  minorUnitsToDecimalString,
  parseDecimalRate,
} from "./currency";

const NGN = { code: "NGN", name: "Nigerian Naira", symbol: "₦", minorUnitExponent: 2 };
const USD = { code: "USD", name: "US Dollar", symbol: "$", minorUnitExponent: 2 };
const JPY = { code: "JPY", name: "Japanese Yen", symbol: "¥", minorUnitExponent: 0 };
const KWD = { code: "KWD", name: "Kuwaiti Dinar", symbol: "د.ك", minorUnitExponent: 3 };

describe("currency helpers", () => {
  it("formats minor units per currency exponent", () => {
    expect(formatMoney(BigInt(350000), NGN)).toBe("₦3,500");
    expect(formatMoney(BigInt(123456), USD)).toBe("$1,234.56");
    expect(formatMoney(BigInt(1234), JPY)).toBe("¥1,234");
    expect(formatMoney(BigInt(1234), KWD)).toBe("د.ك 1.234");
    expect(formatMoney(BigInt(500), KWD)).toBe("د.ك 0.5");
    expect(formatMoney(BigInt(-250000), USD)).toBe("-$2,500");
  });

  it("converts minor units exactly using decimal-string rates", () => {
    // 7,500.00 USD -> NGN at 1600.5 = 12,003,750.00 NGN
    expect(
      convertMinorUnits({
        amountMinor: BigInt(750000),
        fromExponent: 2,
        toExponent: 2,
        rate: "1600.5",
      }),
    ).toBe(BigInt(1200375000));

    // 100.00 NGN -> USD at 0.0006246 = 0.06246 USD -> 6 cents (half-up)
    expect(
      convertMinorUnits({
        amountMinor: BigInt(10000),
        fromExponent: 2,
        toExponent: 2,
        rate: "0.0006246",
      }),
    ).toBe(BigInt(6));

    // Exponent differences: 1,250 JPY (exp 0) -> NGN at 8.5 = 10,625.00
    expect(
      convertMinorUnits({
        amountMinor: BigInt(1250),
        fromExponent: 0,
        toExponent: 2,
        rate: "8.5",
      }),
    ).toBe(BigInt(1062500));

    // 250.50 USD (exp 2) -> KWD (exp 3) at 0.307 = 76.9035 -> 76.904
    expect(
      convertMinorUnits({
        amountMinor: BigInt(25050),
        fromExponent: 2,
        toExponent: 3,
        rate: "0.307",
      }),
    ).toBe(BigInt(76904));
  });

  it("rounds half away from zero and handles zero", () => {
    expect(
      convertMinorUnits({
        amountMinor: BigInt(5),
        fromExponent: 2,
        toExponent: 2,
        rate: "0.1",
      }),
    ).toBe(BigInt(1));
    expect(
      convertMinorUnits({
        amountMinor: BigInt(0),
        fromExponent: 2,
        toExponent: 2,
        rate: "1600",
      }),
    ).toBe(BigInt(0));
    expect(
      convertMinorUnits({
        amountMinor: BigInt(-100),
        fromExponent: 2,
        toExponent: 2,
        rate: "1.5",
      }),
    ).toBe(BigInt(-150));
  });

  it("parses decimal strings with currency precision", () => {
    expect(decimalStringToMinor("1250.5", 2)).toBe(BigInt(125050));
    expect(decimalStringToMinor("1,250", 2)).toBe(BigInt(125000));
    expect(decimalStringToMinor("1250", 0)).toBe(BigInt(1250));
    expect(decimalStringToMinor("1.234", 3)).toBe(BigInt(1234));
    expect(() => decimalStringToMinor("12.345", 2)).toThrow(TypeError);
    expect(() => decimalStringToMinor("12.5", 0)).toThrow(TypeError);
    expect(() => decimalStringToMinor("abc", 2)).toThrow(TypeError);
  });

  it("renders minor units back to exact decimal strings", () => {
    expect(minorUnitsToDecimalString(BigInt(1050), 2)).toBe("10.50");
    expect(minorUnitsToDecimalString(BigInt(1050), 0)).toBe("1050");
    expect(minorUnitsToDecimalString(BigInt(-5), 3)).toBe("-0.005");
  });

  it("rejects invalid rates", () => {
    expect(() => parseDecimalRate("0")).toThrow(RangeError);
    expect(() => parseDecimalRate("-1.2")).toThrow(TypeError);
    expect(() => parseDecimalRate("1e3")).toThrow(TypeError);
  });
});
