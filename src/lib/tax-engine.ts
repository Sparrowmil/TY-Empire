/**
 * Tax arithmetic driven entirely by configured rules. Zero rules yields zero
 * tax with `configured: false`; this module never invents rates.
 */

export type TaxRuleRecord = {
  id: string;
  name: string;
  taxType: string;
  rateBasisPoints: number;
  appliesTo: "goods" | "shipping" | "both";
  isEstimated: boolean;
  isActive: boolean;
};

export type TaxLine = {
  ruleId: string;
  name: string;
  taxType: string;
  rateBasisPoints: number;
  taxableMinor: bigint;
  taxMinor: bigint;
  isEstimated: boolean;
};

export type TaxCalculation = {
  taxMinor: bigint;
  lines: TaxLine[];
  estimated: boolean;
  configured: boolean;
};

function applyBasisPoints(amountMinor: bigint, basisPoints: number): bigint {
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000) {
    throw new RangeError("Tax rate basis points must be between 0 and 10000.");
  }
  return (amountMinor * BigInt(basisPoints) + BigInt(5_000)) / BigInt(10_000);
}

export function calculateTaxMinor(input: {
  goodsMinor: bigint;
  shippingMinor: bigint;
  rules: readonly TaxRuleRecord[];
}): TaxCalculation {
  const { goodsMinor, shippingMinor, rules } = input;
  if (goodsMinor < BigInt(0) || shippingMinor < BigInt(0)) {
    throw new RangeError("Taxable amounts cannot be negative.");
  }

  const active = rules.filter((rule) => rule.isActive);
  if (active.length === 0) {
    return {
      taxMinor: BigInt(0),
      lines: [],
      estimated: false,
      configured: false,
    };
  }

  const lines: TaxLine[] = [];
  let total = BigInt(0);
  let estimated = false;

  for (const rule of active) {
    const taxable =
      rule.appliesTo === "goods"
        ? goodsMinor
        : rule.appliesTo === "shipping"
          ? shippingMinor
          : goodsMinor + shippingMinor;
    const taxMinor = applyBasisPoints(taxable, rule.rateBasisPoints);
    if (rule.isEstimated) estimated = true;
    total += taxMinor;
    lines.push({
      ruleId: rule.id,
      name: rule.name,
      taxType: rule.taxType,
      rateBasisPoints: rule.rateBasisPoints,
      taxableMinor: taxable,
      taxMinor,
      isEstimated: rule.isEstimated,
    });
  }

  return { taxMinor: total, lines, estimated, configured: true };
}
