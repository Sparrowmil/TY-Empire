import { describe, expect, it } from "vitest";
import { calculateTaxMinor, type TaxRuleRecord } from "./tax-engine";

const rule = (overrides: Partial<TaxRuleRecord>): TaxRuleRecord => ({
  id: "r1",
  name: "VAT",
  taxType: "vat",
  rateBasisPoints: 750,
  appliesTo: "goods",
  isEstimated: false,
  isActive: true,
  ...overrides,
});

describe("calculateTaxMinor", () => {
  it("returns zero tax with configured=false when no rules exist", () => {
    const result = calculateTaxMinor({
      goodsMinor: BigInt(100000),
      shippingMinor: BigInt(5000),
      rules: [],
    });
    expect(result).toEqual({
      taxMinor: BigInt(0),
      lines: [],
      estimated: false,
      configured: false,
    });
  });

  it("computes tax from configured rules only", () => {
    const result = calculateTaxMinor({
      goodsMinor: BigInt(100000),
      shippingMinor: BigInt(5000),
      rules: [rule({ rateBasisPoints: 750 })],
    });
    expect(result.configured).toBe(true);
    expect(result.taxMinor).toBe(BigInt(7500));
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].taxableMinor).toBe(BigInt(100000));
  });

  it("applies rules to shipping or both bases", () => {
    const result = calculateTaxMinor({
      goodsMinor: BigInt(100000),
      shippingMinor: BigInt(10000),
      rules: [
        rule({ id: "r-ship", appliesTo: "shipping", rateBasisPoints: 500 }),
        rule({ id: "r-both", appliesTo: "both", rateBasisPoints: 1000 }),
      ],
    });
    expect(result.taxMinor).toBe(BigInt(500 + 11000));
    expect(result.lines.map((l) => l.taxableMinor)).toEqual([BigInt(10000), BigInt(110000)]);
  });

  it("skips inactive rules and flags estimated rules", () => {
    const result = calculateTaxMinor({
      goodsMinor: BigInt(10000),
      shippingMinor: BigInt(0),
      rules: [
        rule({ id: "off", isActive: false }),
        rule({ id: "est", isEstimated: true, rateBasisPoints: 1000 }),
      ],
    });
    expect(result.lines).toHaveLength(1);
    expect(result.estimated).toBe(true);
    expect(result.taxMinor).toBe(BigInt(1000));
  });

  it("rejects negative bases", () => {
    expect(() =>
      calculateTaxMinor({ goodsMinor: BigInt(-1), shippingMinor: BigInt(0), rules: [] }),
    ).toThrow(RangeError);
  });
});
