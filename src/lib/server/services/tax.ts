import "server-only";

import {
  calculateTaxMinor,
  type TaxCalculation,
  type TaxRuleRecord,
} from "@/lib/tax-engine";
import { createClient } from "@/lib/supabase/server";

type TaxRuleRow = {
  id: string;
  region: string | null;
  name: string;
  tax_type: TaxRuleRecord["taxType"];
  rate_basis_points: number;
  applies_to: TaxRuleRecord["appliesTo"];
  is_estimated: boolean;
  is_active: boolean;
};

export type CustomsRuleSummary = {
  id: string;
  name: string;
  hsCodePrefix: string | null;
  dutyBasisPoints: number | null;
  incoterm: "DDP" | "DAP" | null;
  isEstimated: boolean;
  notes: string | null;
};

function normalizeRegion(value: string): string {
  return value.trim().toLowerCase();
}

export async function getTaxRulesForMarket(input: {
  marketId: string;
  countryCode: string;
  region?: string | null;
}): Promise<TaxRuleRecord[]> {
  if (!input.marketId) return [];

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("tax_rules")
      .select(
        "id, region, name, tax_type, rate_basis_points, applies_to, is_estimated, is_active",
      )
      .eq("market_id", input.marketId)
      .eq("country_code", input.countryCode)
      .eq("is_active", true);

    if (error || !data) return [];

    const wantedRegion = input.region ? normalizeRegion(input.region) : "";
    return (data as unknown as TaxRuleRow[])
      .filter(
        (row) =>
          row.region === null ||
          (wantedRegion !== "" && normalizeRegion(row.region) === wantedRegion),
      )
      .map((row) => ({
        id: row.id,
        name: row.name,
        taxType: row.tax_type,
        rateBasisPoints: row.rate_basis_points,
        appliesTo: row.applies_to,
        isEstimated: row.is_estimated,
        isActive: row.is_active,
      }));
  } catch {
    return [];
  }
}

export async function calculateMarketTax(input: {
  marketId: string;
  countryCode: string;
  region?: string | null;
  goodsMinor: bigint;
  shippingMinor: bigint;
}): Promise<TaxCalculation> {
  const rules = await getTaxRulesForMarket({
    marketId: input.marketId,
    countryCode: input.countryCode,
    region: input.region,
  });

  return calculateTaxMinor({
    goodsMinor: input.goodsMinor,
    shippingMinor: input.shippingMinor,
    rules,
  });
}

/**
 * Customs rules are internal estimates for staff review and are not readable
 * by storefront (anon) sessions; an empty list means none are configured.
 */
export async function getCustomsRulesForMarket(input: {
  marketId: string;
  destinationCountryCode: string;
}): Promise<CustomsRuleSummary[]> {
  if (!input.marketId) return [];

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("customs_rules")
      .select(
        "id, name, hs_code_prefix, duty_basis_points, incoterm, is_estimated, notes",
      )
      .eq("market_id", input.marketId)
      .eq("destination_country_code", input.destinationCountryCode)
      .eq("is_active", true);

    if (error || !data) return [];

    return (
      data as unknown as {
        id: string;
        name: string;
        hs_code_prefix: string | null;
        duty_basis_points: number | null;
        incoterm: "DDP" | "DAP" | null;
        is_estimated: boolean;
        notes: string | null;
      }[]
    ).map((row) => ({
      id: row.id,
      name: row.name,
      hsCodePrefix: row.hs_code_prefix,
      dutyBasisPoints: row.duty_basis_points,
      incoterm: row.incoterm,
      isEstimated: row.is_estimated,
      notes: row.notes,
    }));
  } catch {
    return [];
  }
}
