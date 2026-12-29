import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  calculateLandedCost,
  calculateSellingPrice,
  convertMinorUnitsWithRate,
  ratioBasisPoints,
  resolvePricingRule,
  serializeLandedCost,
  PriceEngineError,
  type LandedCostResult,
  type PricingRuleInput,
  type RoundingMode,
  type SupplierPriceTier,
} from "@/lib/global-pricing";
import type {
  CurrencyMeta,
} from "@/lib/currency";
import { decimalStringToMinor } from "@/lib/currency";
import { getSupplierProvider } from "@/lib/server/suppliers/connectors";
import { parseSupplierProductUrl } from "@/lib/suppliers/url-import";
import type { Database, Json, ProductType } from "@/lib/supabase/database.types";

export type DbClient = SupabaseClient<Database>;

export class HubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HubError";
  }
}

export function toJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

export function formatBps(basisPoints: number): string {
  return `${(basisPoints / 100).toFixed(2)}%`;
}

// ---------------------------------------------------------------------------
// Currency, FX and pricing-rule lookup
// ---------------------------------------------------------------------------

type CurrencyRow = {
  code: string;
  name: string;
  symbol: string;
  minor_unit_exponent: number;
};

export function currencyMetaFromRow(row: CurrencyRow): CurrencyMeta {
  return {
    code: row.code,
    name: row.name,
    symbol: row.symbol,
    minorUnitExponent: row.minor_unit_exponent,
  };
}

export async function getCurrencyMeta(
  client: DbClient,
  currencyCode: string,
): Promise<CurrencyMeta> {
  const { data, error } = await client
    .from("currencies")
    .select("code, name, symbol, minor_unit_exponent")
    .eq("code", currencyCode.toUpperCase())
    .maybeSingle();
  if (error || !data) {
    throw new HubError(`Currency ${currencyCode} is not configured.`);
  }
  return currencyMetaFromRow(data as CurrencyRow);
}

export async function getReportingCurrency(
  client: DbClient,
): Promise<CurrencyMeta> {
  const { data: meta } = await client
    .from("currency_metadata")
    .select("currency_code")
    .eq("is_reporting_currency", true)
    .maybeSingle();
  const code = meta?.currency_code ?? "NGN";
  return getCurrencyMeta(client, code);
}

export async function getCurrencyMetadata(
  client: DbClient,
  currencyCode: string,
): Promise<{
  currencyCode: string;
  bufferBasisPoints: number;
  roundingMode: RoundingMode;
  roundingIncrementMinor: number;
} | null> {
  const { data } = await client
    .from("currency_metadata")
    .select("currency_code, buffer_basis_points, rounding_mode, rounding_increment_minor")
    .eq("currency_code", currencyCode.toUpperCase())
    .maybeSingle();
  if (!data) return null;
  return {
    currencyCode: data.currency_code,
    bufferBasisPoints: data.buffer_basis_points,
    roundingMode: data.rounding_mode,
    roundingIncrementMinor: Number(data.rounding_increment_minor),
  };
}

export type LatestRate = {
  rate: string;
  source: string;
  effectiveAt: string | null;
};

export async function getLatestExchangeRate(
  client: DbClient,
  fromCurrency: string,
  toCurrency: string,
): Promise<LatestRate | null> {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) {
    return { rate: "1", source: "Same currency (no conversion)", effectiveAt: null };
  }
  const { data, error } = await client
    .from("exchange_rates")
    .select("rate, source, effective_at")
    .eq("base_currency_code", from)
    .eq("quote_currency_code", to)
    .order("effective_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return {
    rate: String(data.rate),
    source: data.source,
    effectiveAt: data.effective_at,
  };
}

export function ruleFromRow(row: {
  id: string;
  version: number;
  name: string;
  scope: "global" | "market" | "category" | "product" | "variant";
  scope_ref: string | null;
  method:
    | "percentage_markup"
    | "target_gross_margin"
    | "fixed_fee"
    | "minimum_profit"
    | "manual_override";
  config: Json;
  currency_code: string | null;
  minimum_margin_basis_points: number | null;
  margin_alert_threshold_basis_points: number;
  promotional_discount_basis_points: number;
  is_active: boolean;
}): PricingRuleInput {
  return {
    id: row.id,
    version: row.version,
    name: row.name,
    scope: row.scope,
    scopeRef: row.scope_ref,
    method: row.method,
    config:
      row.config && typeof row.config === "object" && !Array.isArray(row.config)
        ? (row.config as Record<string, unknown>)
        : {},
    currencyCode: row.currency_code,
    minimumMarginBasisPoints: row.minimum_margin_basis_points,
    marginAlertThresholdBasisPoints: row.margin_alert_threshold_basis_points,
    promotionalDiscountBasisPoints: row.promotional_discount_basis_points,
    isActive: row.is_active,
  };
}

// ---------------------------------------------------------------------------
// Staging variants
// ---------------------------------------------------------------------------

export type StagingVariantCandidate = {
  supplierSku: string;
  supplierVariantName: string;
  attributes: Record<string, string>;
  supplierPriceMinor: bigint;
  moq: number;
};

type RawVariantJson = {
  supplierSku?: string;
  sku?: string;
  name?: string;
  attributes?: Record<string, string>;
  supplierPriceMinor?: number | string;
  priceMinor?: number | string;
  moq?: number;
};

export function parseVariantsJson(
  variantsJson: Json,
  fallbackPriceMinor: bigint,
  fallbackMoq: number,
  fallbackSku: string,
): StagingVariantCandidate[] {
  const list = Array.isArray(variantsJson) ? (variantsJson as RawVariantJson[]) : [];
  const seen = new Set<string>();
  const candidates: StagingVariantCandidate[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const sku = String(raw.supplierSku ?? raw.sku ?? "").trim();
    if (!sku || seen.has(sku)) continue;
    seen.add(sku);
    const priceRaw = raw.supplierPriceMinor ?? raw.priceMinor;
    let price = fallbackPriceMinor;
    if (priceRaw !== undefined && priceRaw !== null && /^\d+$/.test(String(priceRaw))) {
      price = BigInt(String(priceRaw));
    }
    candidates.push({
      supplierSku: sku,
      supplierVariantName: String(raw.name ?? "Default").trim() || "Default",
      attributes:
        raw.attributes && typeof raw.attributes === "object" && !Array.isArray(raw.attributes)
          ? Object.fromEntries(
              Object.entries(raw.attributes).map(([k, v]) => [k, String(v)]),
            )
          : {},
      supplierPriceMinor: price,
      moq: Number.isInteger(raw.moq) && (raw.moq ?? 0) > 0 ? Number(raw.moq) : fallbackMoq,
    });
  }
  if (candidates.length === 0) {
    candidates.push({
      supplierSku: fallbackSku,
      supplierVariantName: "Default",
      attributes: {},
      supplierPriceMinor: fallbackPriceMinor,
      moq: fallbackMoq,
    });
  }
  return candidates;
}

export function parsePriceTiers(tiersJson: Json): SupplierPriceTier[] {
  const list = Array.isArray(tiersJson) ? (tiersJson as Array<Record<string, unknown>>) : [];
  const tiers: SupplierPriceTier[] = [];
  for (const tier of list) {
    if (!tier || typeof tier !== "object") continue;
    const minQuantity = Number(tier.minQuantity ?? tier.min_quantity);
    const unitRaw = tier.unitPriceMinor ?? tier.unit_price_minor;
    if (!Number.isInteger(minQuantity) || minQuantity <= 0) continue;
    if (!/^\d+$/.test(String(unitRaw ?? ""))) continue;
    tiers.push({ minQuantity, unitPriceMinor: BigInt(String(unitRaw)) });
  }
  return tiers;
}

// ---------------------------------------------------------------------------
// Pricing service
// ---------------------------------------------------------------------------

export type PricingComponentsInput = {
  quantity: number;
  chinaDomesticShippingMinor: bigint;
  internationalFreightMinor: bigint;
  volumetricShippingMinor: bigint;
  insuranceMinor: bigint;
  insuranceBasisPoints: number;
  dutiesTaxesMinor: bigint;
  dutiesTaxesBasisPoints: number;
  clearingCostsMinor: bigint;
  localLastMileMinor: bigint;
  paymentProcessingFeeBasisPoints: number;
  paymentProcessingFixedMinor: bigint;
  serviceFeeBasisPoints: number;
  serviceFeeFixedMinor: bigint;
};

export type PricingPreviewVariant = {
  supplierSku: string;
  supplierVariantName: string;
  attributes: Record<string, string>;
  supplierPriceMinor: string;
  moq: number;
  landedCost: ReturnType<typeof serializeLandedCost>;
  costCalculationId: string;
  costVersion: number;
  sellingPriceMinor: string;
  compareAtPriceMinor: string | null;
  costInMarketCurrencyMinor: string;
  marginBasisPoints: number;
  markupBasisPoints: number;
  belowMinimumMargin: boolean;
  belowAlertThreshold: boolean;
  warnings: string[];
};

export type PricingPreview = {
  schemaVersion: 1;
  productSourceId: string;
  marketId: string;
  marketCode: string;
  marketName: string;
  currencyCode: string;
  currencyExponent: number;
  reportingCurrencyCode: string;
  reportingCurrencyExponent: number;
  supplierCurrencyCode: string;
  supplierCurrencyExponent: number;
  sourceSupplierPriceMinor: string;
  sourceSupplierMoq: number;
  rule: {
    id: string;
    version: number;
    name: string;
    scope: string;
    method: string;
    marginAlertThresholdBasisPoints: number;
    minimumMarginBasisPoints: number | null;
    promotionalDiscountBasisPoints: number;
  };
  fx: {
    supplierToReporting: {
      rawRate: string;
      bufferBasisPoints: number;
      source: string;
      effectiveAt: string | null;
    };
    reportingToMarket: {
      rawRate: string;
      bufferBasisPoints: number;
      source: string;
      effectiveAt: string | null;
    };
  };
  inputs: Record<string, string | number>;
  variants: PricingPreviewVariant[];
  calculatedAt: string;
};

export type SourceRow = {
  id: string;
  provider_key: string;
  source_marketplace: string;
  supplier_id: string | null;
  supplier_store_identifier: string;
  supplier_store_name: string | null;
  supplier_product_id: string;
  original_url: string;
  original_name: string;
  translated_name: string | null;
  original_description: string | null;
  edited_description: string | null;
  images: Json;
  variants: Json;
  source_sku_refs: Json;
  moq: number;
  supplier_currency_code: string;
  supplier_unit_price_minor: number;
  supplier_price_tiers: Json;
  price_retrieved_at: string;
  staging_status:
    | "staged"
    | "in_review"
    | "translated"
    | "priced"
    | "approved"
    | "published"
    | "rejected"
    | "archived";
  product_status: "draft" | "review" | "approved" | "published" | "archived";
  category_id: string | null;
  product_type: ProductType;
  image_rights_basis:
    | "supplier_authorized"
    | "ty_owned"
    | "pending_verification"
    | "unknown";
  image_rights_notes: string | null;
  source_payload: Json;
  pricing_preview: Json;
  import_job_id: string | null;
  imported_product_id: string | null;
  approved_at: string | null;
  approved_by: string | null;
  published_at: string | null;
  published_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export function sourceHasVerifiedImageRights(source: {
  image_rights_basis: string;
}): boolean {
  return (
    source.image_rights_basis === "supplier_authorized" ||
    source.image_rights_basis === "ty_owned"
  );
}

export async function loadSourceVariants(
  client: DbClient,
  source: SourceRow,
): Promise<StagingVariantCandidate[]> {
  const { data: mapped } = await client
    .from("supplier_variant_sources")
    .select("supplier_sku, supplier_variant_name, attributes, supplier_price_minor, moq")
    .eq("product_source_id", source.id)
    .order("created_at", { ascending: true });
  if (mapped && mapped.length > 0) {
    return mapped.map((row) => ({
      supplierSku: row.supplier_sku,
      supplierVariantName: row.supplier_variant_name,
      attributes:
        row.attributes && typeof row.attributes === "object" && !Array.isArray(row.attributes)
          ? Object.fromEntries(
              Object.entries(row.attributes).map(([k, v]) => [k, String(v)]),
            )
          : {},
      supplierPriceMinor: BigInt(row.supplier_price_minor),
      moq: row.moq > 0 ? row.moq : source.moq,
    }));
  }
  return parseVariantsJson(
    source.variants,
    BigInt(source.supplier_unit_price_minor),
    source.moq,
    `${source.supplier_product_id}-DEFAULT`,
  );
}

function snapshotInputPayload(input: PricingComponentsInput): Record<string, string | number> {
  return {
    quantity: input.quantity,
    chinaDomesticShippingMinor: input.chinaDomesticShippingMinor.toString(),
    internationalFreightMinor: input.internationalFreightMinor.toString(),
    volumetricShippingMinor: input.volumetricShippingMinor.toString(),
    insuranceMinor: input.insuranceMinor.toString(),
    insuranceBasisPoints: input.insuranceBasisPoints,
    dutiesTaxesMinor: input.dutiesTaxesMinor.toString(),
    dutiesTaxesBasisPoints: input.dutiesTaxesBasisPoints,
    clearingCostsMinor: input.clearingCostsMinor.toString(),
    localLastMileMinor: input.localLastMileMinor.toString(),
    paymentProcessingFeeBasisPoints: input.paymentProcessingFeeBasisPoints,
    paymentProcessingFixedMinor: input.paymentProcessingFixedMinor.toString(),
    serviceFeeBasisPoints: input.serviceFeeBasisPoints,
    serviceFeeFixedMinor: input.serviceFeeFixedMinor.toString(),
  };
}

function inputSnapshotFromJson(value: Json): PricingComponentsInput {
  const obj = value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
  const big = (key: string): bigint => {
    const raw = String(obj[key] ?? "0");
    return /^\d+$/.test(raw) ? BigInt(raw) : BigInt(0);
  };
  const int = (key: string): number => {
    const value = Number(obj[key] ?? 0);
    return Number.isInteger(value) ? value : 0;
  };
  return {
    quantity: Math.max(1, int("quantity")),
    chinaDomesticShippingMinor: big("chinaDomesticShippingMinor"),
    internationalFreightMinor: big("internationalFreightMinor"),
    volumetricShippingMinor: big("volumetricShippingMinor"),
    insuranceMinor: big("insuranceMinor"),
    insuranceBasisPoints: int("insuranceBasisPoints"),
    dutiesTaxesMinor: big("dutiesTaxesMinor"),
    dutiesTaxesBasisPoints: int("dutiesTaxesBasisPoints"),
    clearingCostsMinor: big("clearingCostsMinor"),
    localLastMileMinor: big("localLastMileMinor"),
    paymentProcessingFeeBasisPoints: int("paymentProcessingFeeBasisPoints"),
    paymentProcessingFixedMinor: big("paymentProcessingFixedMinor"),
    serviceFeeBasisPoints: int("serviceFeeBasisPoints"),
    serviceFeeFixedMinor: big("serviceFeeFixedMinor"),
  };
}

export async function calculateStagingPricing(input: {
  client: DbClient;
  source: SourceRow;
  marketId: string;
  currencyCode?: string;
  ruleId?: string | null;
  components: PricingComponentsInput;
  actorId: string;
}): Promise<PricingPreview> {
  const { client, source, actorId } = input;

  if (source.staging_status === "rejected" || source.staging_status === "archived") {
    throw new HubError("Rejected or archived imports cannot be priced.");
  }

  const [{ data: market }, reporting, supplierCurrency] = await Promise.all([
    client
      .from("markets")
      .select("id, code, name, base_currency_code, status")
      .eq("id", input.marketId)
      .maybeSingle(),
    getReportingCurrency(client),
    getCurrencyMeta(client, source.supplier_currency_code),
  ]);
  if (!market) throw new HubError("Choose a valid market.");

  const currencyCode = (input.currencyCode || market.base_currency_code).toUpperCase();
  const { data: marketCurrencyRow } = await client
    .from("market_currencies")
    .select("currency_code")
    .eq("market_id", market.id)
    .eq("currency_code", currencyCode)
    .eq("is_active", true)
    .maybeSingle();
  if (!marketCurrencyRow) {
    throw new HubError(
      `${currencyCode} is not enabled for ${market.name}. Add it to the market before pricing.`,
    );
  }
  if (market.status !== "active") {
    // Pricing a configured/test market is allowed for preparation, but never
    // makes it storefront-visible because storefront only reads active markets.
  }
  const marketCurrency = await getCurrencyMeta(client, currencyCode);
  const [reportingMetadata, marketCurrencyMetadata] = await Promise.all([
    getCurrencyMetadata(client, reporting.code),
    getCurrencyMetadata(client, currencyCode),
  ]);
  const supplierBuffer = reportingMetadata?.bufferBasisPoints ?? 0;
  const marketBuffer = marketCurrencyMetadata?.bufferBasisPoints ?? 0;

  let ruleRow = null;
  if (input.ruleId) {
    const { data } = await client
      .from("pricing_rule_versions")
      .select("*")
      .eq("id", input.ruleId)
      .eq("is_active", true)
      .maybeSingle();
    ruleRow = data;
  }
  if (!ruleRow) {
    const { data: activeRules } = await client
      .from("pricing_rule_versions")
      .select("*")
      .eq("is_active", true)
      .order("version", { ascending: false });
    const rules = (activeRules ?? []).map(ruleFromRow);
    const resolved = resolvePricingRule(rules, {
      productId: source.imported_product_id,
      categoryId: source.category_id,
      marketId: market.id,
      marketCode: market.code,
    });
    if (resolved?.id) {
      ruleRow = (activeRules ?? []).find((row) => row.id === resolved.id) ?? null;
    }
  }
  if (!ruleRow) {
    throw new HubError(
      "Create an active pricing rule in Exchange Rates & Global Pricing before pricing products.",
    );
  }
  const rule = ruleFromRow(ruleRow);

  const [supplierFx, marketFx] = await Promise.all([
    getLatestExchangeRate(client, supplierCurrency.code, reporting.code),
    getLatestExchangeRate(client, reporting.code, marketCurrency.code),
  ]);
  if (!supplierFx) {
    throw new HubError(
      `Record an exchange rate from ${supplierCurrency.code} to ${reporting.code} before pricing.`,
    );
  }
  if (!marketFx) {
    throw new HubError(
      `Record an exchange rate from ${reporting.code} to ${marketCurrency.code} before pricing.`,
    );
  }

  const variantCandidates = await loadSourceVariants(client, source);
  const tiers = parsePriceTiers(source.supplier_price_tiers);
  const calculatedAt = new Date().toISOString();
  const previewVariants: PricingPreviewVariant[] = [];

  for (const candidate of variantCandidates) {
    const landedCost: LandedCostResult = calculateLandedCost({
      supplierCurrencyCode: supplierCurrency.code,
      reportingCurrencyCode: reporting.code,
      supplierCurrencyExponent: supplierCurrency.minorUnitExponent,
      reportingCurrencyExponent: reporting.minorUnitExponent,
      supplierUnitPriceMinor: candidate.supplierPriceMinor,
      supplierPriceTiers:
        candidate.supplierPriceMinor === BigInt(source.supplier_unit_price_minor)
          ? tiers
          : undefined,
      quantity: input.components.quantity,
      moq: Math.max(source.moq, candidate.moq),
      supplierFxRate: supplierFx.rate,
      bufferBasisPoints: supplierBuffer,
      chinaDomesticShippingMinor: input.components.chinaDomesticShippingMinor,
      internationalFreightMinor: input.components.internationalFreightMinor,
      volumetricShippingMinor: input.components.volumetricShippingMinor,
      insuranceMinor: input.components.insuranceMinor,
      insuranceBasisPoints: input.components.insuranceBasisPoints,
      dutiesTaxesMinor: input.components.dutiesTaxesMinor,
      dutiesTaxesBasisPoints: input.components.dutiesTaxesBasisPoints,
      clearingCostsMinor: input.components.clearingCostsMinor,
      localLastMileMinor: input.components.localLastMileMinor,
      paymentProcessingFeeBasisPoints: input.components.paymentProcessingFeeBasisPoints,
      paymentProcessingFixedMinor: input.components.paymentProcessingFixedMinor,
      serviceFeeBasisPoints: input.components.serviceFeeBasisPoints,
      serviceFeeFixedMinor: input.components.serviceFeeFixedMinor,
    });

    const selling = calculateSellingPrice({
      landedCost,
      marketCurrencyCode: marketCurrency.code,
      marketCurrencyExponent: marketCurrency.minorUnitExponent,
      reportingToMarketRate: marketFx.rate,
      marketBufferBasisPoints: marketBuffer,
      rule,
      rounding: {
        mode: marketCurrencyMetadata?.roundingMode ?? "half_up",
        incrementMinor: marketCurrencyMetadata?.roundingIncrementMinor ?? 1,
      },
      supplierFxSource: supplierFx.source,
      supplierFxEffectiveAt: supplierFx.effectiveAt,
      reportingToMarketFxSource: marketFx.source,
      reportingToMarketFxEffectiveAt: marketFx.effectiveAt,
      calculatedAt,
    });

    const snapshot = serializeLandedCost(landedCost);
    const { data: costCalc, error: costError } = await client
      .from("product_cost_calculations")
      .insert({
        product_source_id: source.id,
        reporting_currency_code: reporting.code,
        quantity: input.components.quantity,
        supplier_unit_price_minor: Number(candidate.supplierPriceMinor),
        supplier_currency_code: supplierCurrency.code,
        supplier_fx_rate_to_reporting: supplierFx.rate,
        supplier_fx_source: supplierFx.source,
        supplier_fx_effective_at: supplierFx.effectiveAt,
        buffer_basis_points: supplierBuffer,
        input_snapshot: toJson(snapshotInputPayload(input.components)),
        breakdown: toJson({
          ...snapshot,
          fx: {
            supplier_to_reporting: {
              raw_rate: supplierFx.rate,
              buffer_basis_points: supplierBuffer,
              source: supplierFx.source,
            },
            reporting_to_market: {
              raw_rate: marketFx.rate,
              buffer_basis_points: marketBuffer,
              source: marketFx.source,
            },
          },
          supplier_sku: candidate.supplierSku,
        }),
        total_landed_cost_minor: Number(landedCost.totalLandedCostMinor),
        pricing_rule_version_id: rule.id ?? null,
        calculated_by: actorId,
        calculated_at: calculatedAt,
      })
      .select("id, cost_version")
      .single();
    if (costError || !costCalc) {
      throw new HubError(costError?.message ?? "Could not store the landed-cost calculation.");
    }

    previewVariants.push({
      supplierSku: candidate.supplierSku,
      supplierVariantName: candidate.supplierVariantName,
      attributes: candidate.attributes,
      supplierPriceMinor: candidate.supplierPriceMinor.toString(),
      moq: Math.max(source.moq, candidate.moq),
      landedCost: snapshot,
      costCalculationId: costCalc.id,
      costVersion: costCalc.cost_version,
      sellingPriceMinor: selling.sellingPriceMinor.toString(),
      compareAtPriceMinor: selling.compareAtPriceMinor?.toString() ?? null,
      costInMarketCurrencyMinor: selling.costInMarketCurrencyMinor.toString(),
      marginBasisPoints: selling.marginBasisPoints,
      markupBasisPoints: selling.markupBasisPoints,
      belowMinimumMargin: selling.belowMinimumMargin,
      belowAlertThreshold: selling.belowAlertThreshold,
      warnings: selling.warnings,
    });
  }

  const preview: PricingPreview = {
    schemaVersion: 1,
    productSourceId: source.id,
    marketId: market.id,
    marketCode: market.code,
    marketName: market.name,
    currencyCode: marketCurrency.code,
    currencyExponent: marketCurrency.minorUnitExponent,
    reportingCurrencyCode: reporting.code,
    reportingCurrencyExponent: reporting.minorUnitExponent,
    supplierCurrencyCode: supplierCurrency.code,
    supplierCurrencyExponent: supplierCurrency.minorUnitExponent,
    sourceSupplierPriceMinor: String(source.supplier_unit_price_minor),
    sourceSupplierMoq: source.moq,
    rule: {
      id: rule.id ?? "",
      version: rule.version ?? 0,
      name: rule.name,
      scope: rule.scope,
      method: rule.method,
      marginAlertThresholdBasisPoints: rule.marginAlertThresholdBasisPoints ?? 0,
      minimumMarginBasisPoints: rule.minimumMarginBasisPoints ?? null,
      promotionalDiscountBasisPoints: rule.promotionalDiscountBasisPoints ?? 0,
    },
    fx: {
      supplierToReporting: {
        rawRate: supplierFx.rate,
        bufferBasisPoints: supplierBuffer,
        source: supplierFx.source,
        effectiveAt: supplierFx.effectiveAt,
      },
      reportingToMarket: {
        rawRate: marketFx.rate,
        bufferBasisPoints: marketBuffer,
        source: marketFx.source,
        effectiveAt: marketFx.effectiveAt,
      },
    },
    inputs: snapshotInputPayload(input.components),
    variants: previewVariants,
    calculatedAt,
  };

  const wasPublished =
    source.staging_status === "published" || source.staging_status === "approved";
  const nextStatus = wasPublished ? source.staging_status : "priced";
  const { error: updateError } = await client
    .from("supplier_product_sources")
    .update({
      pricing_preview: toJson(preview),
      staging_status: nextStatus,
    })
    .eq("id", source.id);
  if (updateError) {
    throw new HubError(updateError.message || "Could not save the pricing preview.");
  }

  await writeAuditLog(client, {
    actorId,
    action: wasPublished ? "global_hub.price_revision_calculated" : "global_hub.product_priced",
    entityType: "supplier_product_sources",
    entityId: source.id,
    afterState: {
      market_id: preview.marketId,
      currency_code: preview.currencyCode,
      rule_id: preview.rule.id,
      variants: preview.variants.length,
    },
  });

  return preview;
}

// ---------------------------------------------------------------------------
// Approval and publishing (explicit only; never automatic)
// ---------------------------------------------------------------------------

export function previewFromSource(source: SourceRow): PricingPreview | null {
  const raw = source.pricing_preview as unknown as PricingPreview | null;
  if (
    !raw ||
    typeof raw !== "object" ||
    raw.schemaVersion !== 1 ||
    !raw.marketId ||
    !Array.isArray(raw.variants) ||
    raw.variants.length === 0 ||
    typeof raw.sourceSupplierPriceMinor !== "string" ||
    typeof raw.sourceSupplierMoq !== "number"
  ) {
    return null;
  }
  return raw;
}

function assertPreviewMatchesSource(source: SourceRow, preview: PricingPreview): void {
  if (
    preview.supplierCurrencyCode !== source.supplier_currency_code ||
    preview.sourceSupplierPriceMinor !== String(source.supplier_unit_price_minor) ||
    preview.sourceSupplierMoq !== source.moq
  ) {
    throw new HubError(
      "The supplier price, currency or MOQ changed after this pricing preview was calculated. Recalculate pricing before approving.",
    );
  }
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function sanitizeSkuPart(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

async function generateUniqueProductSlug(
  client: DbClient,
  base: string,
): Promise<string> {
  const baseSlug = base || "product";
  let candidate = baseSlug;
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const { data } = await client
      .from("products")
      .select("id")
      .eq("slug", candidate)
      .maybeSingle();
    if (!data) return candidate;
    const suffix = `-${attempt + 1}`;
    candidate = `${baseSlug.slice(0, 70 - suffix.length)}${suffix}`;
  }
  return `${baseSlug.slice(0, 50)}-${Date.now().toString(36)}`;
}

async function generateUniqueVariantSku(
  client: DbClient,
  base: string,
  index: number,
): Promise<string> {
  const cleaned = sanitizeSkuPart(base).slice(0, 48) || "TY-VARIANT";
  const primary = `${cleaned}-${index + 1}`.slice(0, 64);
  let candidate = primary;
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const { data } = await client
      .from("product_variants")
      .select("id")
      .eq("sku", candidate)
      .maybeSingle();
    if (!data) return candidate;
    candidate = `${primary.slice(0, 58)}-${attempt + 1}`;
  }
  return `TY-${Date.now().toString(36).toUpperCase()}-${index + 1}`;
}

export type ApproveResult = {
  productId: string;
  variantsMapped: number;
  pricesWritten: number;
  marginWarnings: string[];
  status: "approved" | "published";
};

export async function approveStagingSource(input: {
  client: DbClient;
  source: SourceRow;
  actorId: string;
  confirmBelowThreshold: boolean;
  approvalNote: string;
}): Promise<ApproveResult> {
  const { client, source, actorId } = input;
  if (!["priced", "approved", "published"].includes(source.staging_status)) {
    throw new HubError("Price the import before approving it.");
  }
  const preview = previewFromSource(source);
  if (!preview) throw new HubError("Run the price calculation before approval.");
  assertPreviewMatchesSource(source, preview);

  const customerName = (source.translated_name ?? "").trim() || source.original_name.trim();
  if (!source.translated_name?.trim()) {
    throw new HubError(
      "Save the translated/customer product name in Review before approval.",
    );
  }
  if (!source.category_id) {
    throw new HubError("Choose a catalogue category before approval.");
  }
  if (!sourceHasVerifiedImageRights(source)) {
    throw new HubError(
      "Confirm image rights (supplier authorized or TY owned) before approval.",
    );
  }
  const description =
    source.edited_description?.trim() || source.original_description?.trim() || "";
  if (!description) {
    throw new HubError("Add a customer-facing description before approval.");
  }

  const warnings = preview.variants.flatMap((variant) => variant.warnings);
  const hasBelowThreshold = preview.variants.some(
    (variant) => variant.belowMinimumMargin || variant.belowAlertThreshold,
  );
  if (hasBelowThreshold && !input.confirmBelowThreshold) {
    throw new HubError(
      "One or more variants are below the configured margin threshold. Adjust the price/rule or explicitly confirm the exception with a note.",
    );
  }
  if (hasBelowThreshold && input.confirmBelowThreshold && input.approvalNote.trim().length < 5) {
    throw new HubError(
      "Add an approval note (at least 5 characters) explaining the margin exception.",
    );
  }

  const wasPublished = source.staging_status === "published";

  // Resolve/create the backing supplier directory record.
  let supplierId = source.supplier_id;
  if (!supplierId) {
    const supplierName =
      source.supplier_store_name?.trim() ||
      `${source.source_marketplace} store ${source.supplier_store_identifier}`;
    const { data: existingSupplier } = await client
      .from("suppliers")
      .select("id")
      .eq("name", supplierName)
      .eq("marketplace", source.source_marketplace)
      .maybeSingle();
    if (existingSupplier) {
      supplierId = existingSupplier.id;
    } else {
      const { data: newSupplier, error: supplierError } = await client
        .from("suppliers")
        .insert({
          name: supplierName,
          country_code: "CN",
          marketplace: source.source_marketplace,
          website_url: source.source_marketplace.includes("1688")
            ? "https://www.1688.com"
            : source.source_marketplace.toLowerCase().includes("pinduoduo")
              ? "https://www.pinduoduo.com"
              : source.source_marketplace.toLowerCase().includes("alibaba")
                ? "https://www.alibaba.com"
                : null,
          currency_code: source.supplier_currency_code,
          lead_time_days: null,
          is_active: true,
          internal_notes: `Created from Global Supplier Hub staging import ${source.id}.`,
        })
        .select("id")
        .single();
      if (supplierError || !newSupplier) {
        throw new HubError(supplierError?.message ?? "Could not create supplier record.");
      }
      supplierId = newSupplier.id;
    }
    await client
      .from("supplier_product_sources")
      .update({ supplier_id: supplierId })
      .eq("id", source.id);
  }

  // Upsert supplier variant sources from staged variants/preview.
  const { data: existingVariantSources } = await client
    .from("supplier_variant_sources")
    .select("*")
    .eq("product_source_id", source.id);
  if (!existingVariantSources || existingVariantSources.length === 0) {
    const rows = preview.variants.map((variant) => ({
      product_source_id: source.id,
      supplier_sku: variant.supplierSku,
      supplier_variant_name: variant.supplierVariantName,
      attributes: toJson(variant.attributes ?? {}),
      supplier_price_minor: Number(BigInt(variant.supplierPriceMinor)),
      currency_code: source.supplier_currency_code,
      moq: variant.moq,
      is_available: true,
    }));
    const { error } = await client
      .from("supplier_variant_sources")
      .upsert(rows, { onConflict: "product_source_id,supplier_sku" });
    if (error) throw new HubError(error.message || "Could not record supplier variants.");
  }

  const { data: variantSources, error: variantSourceError } = await client
    .from("supplier_variant_sources")
    .select("*")
    .eq("product_source_id", source.id)
    .order("created_at", { ascending: true });
  if (variantSourceError || !variantSources || variantSources.length === 0) {
    throw new HubError("Supplier variants could not be loaded for approval.");
  }

  const previewBySku = new Map(preview.variants.map((variant) => [variant.supplierSku, variant]));
  const shortDescription = description.slice(0, 180);

  let productId = source.imported_product_id;
  if (!productId) {
    const slugBase = `${slugify(customerName) || "product"}-${sanitizeSkuPart(
      `${source.provider_key}-${source.supplier_product_id}`,
    ).toLowerCase()}`.slice(0, 80);
    const slug = await generateUniqueProductSlug(client, slugBase);
    const { data: product, error: productError } = await client
      .from("products")
      .insert({
        category_id: source.category_id,
        name: customerName,
        slug,
        description,
        short_description: shortDescription,
        status: "draft",
        currency_code: preview.reportingCurrencyCode,
        is_featured: false,
        product_type: source.product_type,
        brand: source.supplier_store_name?.trim() || null,
      })
      .select("id")
      .single();
    if (productError || !product) {
      throw new HubError(productError?.message ?? "Could not create draft product.");
    }
    productId = product.id;
  } else {
    const { error: productError } = await client
      .from("products")
      .update({
        category_id: source.category_id,
        name: customerName,
        description,
        short_description: shortDescription,
        product_type: source.product_type,
        currency_code: preview.reportingCurrencyCode,
        brand: source.supplier_store_name?.trim() || null,
      })
      .eq("id", productId);
    if (productError) throw new HubError(productError.message || "Could not update product.");
  }

  // Product images are copied once; staging always retains rights metadata.
  const { count: imageCount } = await client
    .from("product_images")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId);
  if ((imageCount ?? 0) === 0 && Array.isArray(source.images)) {
    const images = (source.images as Array<{ url?: string; alt?: string }>).filter(
      (image) => typeof image?.url === "string" && image.url.startsWith("https://"),
    );
    if (images.length > 0) {
      const rows = images.slice(0, 10).map((image, index) => ({
        product_id: productId as string,
        url: image.url as string,
        alt_text: (image.alt || customerName).slice(0, 200),
        sort_order: index,
        is_primary: index === 0,
      }));
      const { error: imageError } = await client.from("product_images").insert(rows);
      if (imageError) throw new HubError(imageError.message || "Could not save product images.");
    }
  }

  // Ensure a variant exists with a stable platform SKU and supplier mapping.
  const existingPrices = await client
    .from("market_product_prices")
    .select("variant_id, tax_inclusive, is_active")
    .eq("market_id", preview.marketId)
    .eq("currency_code", preview.currencyCode);
  const existingPriceByVariant = new Map(
    (existingPrices.data ?? []).map((row) => [row.variant_id, row]),
  );

  let variantsMapped = 0;
  let pricesWritten = 0;
  for (let index = 0; index < variantSources.length; index += 1) {
    const sourceVariant = variantSources[index];
    const variantPreview = previewBySku.get(sourceVariant.supplier_sku);
    if (!variantPreview) {
      throw new HubError(
        `Variant "${sourceVariant.supplier_sku}" has no price preview. Reprice before approval.`,
      );
    }

    let variantId = sourceVariant.mapped_variant_id;
    if (!variantId) {
      const platformSku = await generateUniqueVariantSku(
        client,
        `TY-${source.provider_key}-${source.supplier_product_id}`,
        index,
      );
      const legacyNgn =
        preview.currencyCode === "NGN"
          ? Number(BigInt(variantPreview.sellingPriceMinor))
          : 0;
      const legacyCompare =
        preview.currencyCode === "NGN" && variantPreview.compareAtPriceMinor
          ? Number(BigInt(variantPreview.compareAtPriceMinor))
          : null;
      const { data: createdVariant, error: variantError } = await client
        .from("product_variants")
        .insert({
          product_id: productId,
          sku: platformSku,
          name: sourceVariant.supplier_variant_name,
          attributes: toJson(sourceVariant.attributes ?? {}),
          unit_price_kobo: legacyNgn,
          compare_at_price_kobo: legacyCompare,
          is_active: true,
          sort_order: index,
        })
        .select("id")
        .single();
      if (variantError || !createdVariant) {
        throw new HubError(variantError?.message ?? "Could not create product variant.");
      }
      variantId = createdVariant.id;
      const { error: mapError } = await client
        .from("supplier_variant_sources")
        .update({ mapped_variant_id: variantId })
        .eq("id", sourceVariant.id);
      if (mapError) throw new HubError(mapError.message || "Could not map supplier variant.");
    }
    variantsMapped += 1;

    const existingPrice = existingPriceByVariant.get(variantId);
    const selling = Number(BigInt(variantPreview.sellingPriceMinor));
    const compareAt = variantPreview.compareAtPriceMinor
      ? Number(BigInt(variantPreview.compareAtPriceMinor))
      : null;
    const { error: priceError } = await client
      .from("market_product_prices")
      .upsert(
        {
          market_id: preview.marketId,
          variant_id: variantId,
          currency_code: preview.currencyCode,
          selling_price_minor: selling,
          compare_at_price_minor: compareAt !== null && compareAt > selling ? compareAt : null,
          tax_inclusive: existingPrice?.tax_inclusive ?? false,
          is_active: wasPublished ? true : (existingPrice?.is_active ?? false),
          source_cost_calculation_id: variantPreview.costCalculationId,
          pricing_rule_version_id: preview.rule.id,
          reporting_currency_code: preview.reportingCurrencyCode,
          exchange_rate: preview.fx.reportingToMarket.rawRate,
          exchange_rate_source: `${preview.fx.reportingToMarket.source} (buffer ${preview.fx.reportingToMarket.bufferBasisPoints} bps)`,
          exchange_rate_effective_at: preview.fx.reportingToMarket.effectiveAt,
          price_calculated_at: preview.calculatedAt,
          margin_basis_points_at_approval: variantPreview.marginBasisPoints,
          priced_by: actorId,
        },
        { onConflict: "market_id,variant_id,currency_code" },
      );
    if (priceError) throw new HubError(priceError.message || "Could not store market price.");
    pricesWritten += 1;
  }

  // Reuse the existing supplier_products directory entity.
  const primaryVariantSource = variantSources[0];
  const primaryPreview = previewBySku.get(primaryVariantSource.supplier_sku);
  const primaryMappedId = primaryVariantSource.mapped_variant_id ?? null;
  const existingSupplierProduct = await client
    .from("supplier_products")
    .select("id")
    .eq("supplier_id", supplierId)
    .eq("product_id", productId)
    .eq("supplier_url", source.original_url)
    .maybeSingle();
  if (existingSupplierProduct.data) {
    const { error } = await client
      .from("supplier_products")
      .update({
        variant_id: primaryMappedId,
        supplier_sku: primaryVariantSource.supplier_sku,
        unit_cost_minor: Number(BigInt(primaryPreview?.supplierPriceMinor ?? "0")),
        currency_code: source.supplier_currency_code,
        moq: source.moq,
      })
      .eq("id", existingSupplierProduct.data.id);
    if (error) throw new HubError(error.message || "Could not update supplier product link.");
  } else {
    const { error } = await client.from("supplier_products").insert({
      supplier_id: supplierId,
      product_id: productId,
      variant_id: primaryMappedId,
      supplier_sku: primaryVariantSource.supplier_sku,
      supplier_url: source.original_url,
      unit_cost_minor: Number(BigInt(primaryPreview?.supplierPriceMinor ?? "0")),
      currency_code: source.supplier_currency_code,
      moq: source.moq,
      internal_notes: `Global Supplier Hub staging ${source.id} (${source.provider_key}).`,
    });
    if (error) throw new HubError(error.message || "Could not link supplier product.");
  }

  const nextStagingStatus = wasPublished ? "published" : "approved";
  const nextProductStatus = wasPublished ? "published" : "approved";
  const { error: sourceError } = await client
    .from("supplier_product_sources")
    .update({
      imported_product_id: productId,
      supplier_id: supplierId,
      staging_status: nextStagingStatus,
      product_status: nextProductStatus,
      approved_at: source.approved_at ?? new Date().toISOString(),
      approved_by: actorId,
    })
    .eq("id", source.id);
  if (sourceError) throw new HubError(sourceError.message || "Could not update staging record.");

  await writeAuditLog(client, {
    actorId,
    action: wasPublished
      ? "global_hub.price_revision_approved"
      : "global_hub.product_approved",
    entityType: "supplier_product_sources",
    entityId: source.id,
    afterState: {
      product_id: productId,
      variants_mapped: variantsMapped,
      prices_written: pricesWritten,
      margin_warnings: warnings.length,
      approval_note: input.approvalNote.trim() || null,
      published_price_retained: wasPublished,
    },
  });

  return {
    productId,
    variantsMapped,
    pricesWritten,
    marginWarnings: warnings,
    status: nextStagingStatus === "published" ? "published" : "approved",
  };
}

export async function publishStagingSource(input: {
  client: DbClient;
  source: SourceRow;
  actorId: string;
}): Promise<{ productId: string; pricesActivated: number }> {
  const { client, source, actorId } = input;
  if (source.staging_status !== "approved" && source.staging_status !== "published") {
    throw new HubError("Only approved imports can be published.");
  }
  const preview = previewFromSource(source);
  if (!preview || !source.imported_product_id) {
    throw new HubError("Approve the import before publishing.");
  }
  if (!source.translated_name?.trim() || !source.category_id) {
    throw new HubError("Complete the customer-facing review fields before publishing.");
  }
  if (!sourceHasVerifiedImageRights(source)) {
    throw new HubError("Confirm image rights before publishing.");
  }

  const { data: product } = await client
    .from("products")
    .select("id, status")
    .eq("id", source.imported_product_id)
    .maybeSingle();
  if (!product) throw new HubError("Imported draft product not found.");

  const { error: productError } = await client
    .from("products")
    .update({ status: "active" })
    .eq("id", product.id);
  if (productError) throw new HubError(productError.message || "Could not publish product.");

  const { data: variantSources } = await client
    .from("supplier_variant_sources")
    .select("mapped_variant_id")
    .eq("product_source_id", source.id);
  const variantIds = (variantSources ?? [])
    .map((row) => row.mapped_variant_id)
    .filter((id): id is string => Boolean(id));
  let pricesActivated = 0;
  if (variantIds.length > 0) {
    const { data: updatedPrices, error: priceError } = await client
      .from("market_product_prices")
      .update({ is_active: true })
      .eq("market_id", preview.marketId)
      .eq("currency_code", preview.currencyCode)
      .in("variant_id", variantIds)
      .not("source_cost_calculation_id", "is", null)
      .select("id");
    if (priceError) throw new HubError(priceError.message || "Could not activate market prices.");
    pricesActivated = updatedPrices?.length ?? 0;
  }
  if (pricesActivated === 0) {
    throw new HubError("No approved market prices are linked to this import. Re-approve pricing first.");
  }

  const { error: sourceError } = await client
    .from("supplier_product_sources")
    .update({
      staging_status: "published",
      product_status: "published",
      published_at: new Date().toISOString(),
      published_by: actorId,
    })
    .eq("id", source.id);
  if (sourceError) throw new HubError(sourceError.message || "Could not update staging status.");

  await writeAuditLog(client, {
    actorId,
    action: "global_hub.product_published",
    entityType: "supplier_product_sources",
    entityId: source.id,
    afterState: {
      product_id: product.id,
      market_id: preview.marketId,
      currency_code: preview.currencyCode,
      prices_activated: pricesActivated,
    },
  });

  return { productId: product.id, pricesActivated };
}

// ---------------------------------------------------------------------------
// Sync checks and margin protection
// ---------------------------------------------------------------------------

export async function runSupplierSyncCheck(input: {
  client: DbClient;
  providerKey: string;
  actorId: string;
  runType?:
    | "product_details"
    | "price"
    | "variants"
    | "stock_status"
    | "supplier_status"
    | "discontinuation"
    | "manual";
}): Promise<{ status: "skipped_pending_approval" | "completed"; message: string }> {
  const provider = getSupplierProvider(input.providerKey);
  if (!provider) throw new HubError("Unknown supplier provider.");
  const providerStatus = provider.getStatus();
  const now = new Date().toISOString();

  // All registered connectors are pending approval, so no remote call is made.
  // Approved market prices are never overwritten by sync checks.
  const { error } = await input.client.from("supplier_sync_runs").insert({
    provider_key: provider.providerKey,
    run_type: input.runType ?? "manual",
    status: "skipped_pending_approval",
    error_message:
      "Provider API is pending approval; no remote data was fetched and no prices were changed.",
    details: toJson({
      connection_health: providerStatus.connectionHealth,
      credentials_present: providerStatus.credentialsPresent,
      missing_credentials: providerStatus.missingCredentialVars,
      note: provider.notes,
    }),
    triggered_by: input.actorId,
    completed_at: now,
  });
  if (error) throw new HubError(error.message || "Could not record sync run.");

  await input.client
    .from("supplier_integrations")
    .update({
      last_health_check_at: now,
      connection_health: providerStatus.connectionHealth,
      status: "pending_approval",
    })
    .eq("provider_key", provider.providerKey);

  return {
    status: "skipped_pending_approval",
    message: `${provider.displayName} is pending approval. Sync check recorded without fetching remote data or changing approved prices.`,
  };
}

type MarginPriceRow = {
  id: string;
  market_id: string;
  variant_id: string;
  currency_code: string;
  selling_price_minor: number | string;
  source_cost_calculation_id: string;
  pricing_rule_version_id: string | null;
};

export async function runMarginProtectionCheck(input: {
  client: DbClient;
  actorId: string | null;
  trigger: string;
  productSourceId?: string | null;
}): Promise<{ checked: number; flagged: number; alertsCreated: number }> {
  const { client } = input;
  let priceQuery = client
    .from("market_product_prices")
    .select(
      "id, market_id, variant_id, currency_code, selling_price_minor, source_cost_calculation_id, pricing_rule_version_id",
    )
    .not("source_cost_calculation_id", "is", null);
  if (input.productSourceId) {
    const { data: variantSources } = await client
      .from("supplier_variant_sources")
      .select("mapped_variant_id")
      .eq("product_source_id", input.productSourceId);
    const variantIds = (variantSources ?? [])
      .map((row) => row.mapped_variant_id)
      .filter((id): id is string => Boolean(id));
    if (variantIds.length === 0) return { checked: 0, flagged: 0, alertsCreated: 0 };
    priceQuery = priceQuery.in("variant_id", variantIds);
  }
  const { data: priceRows, error: priceError } = await priceQuery;
  if (priceError || !priceRows) {
    return { checked: 0, flagged: 0, alertsCreated: 0 };
  }

  let checked = 0;
  let flagged = 0;
  let alertsCreated = 0;

  for (const priceRow of priceRows as unknown as MarginPriceRow[]) {
    checked += 1;
    try {
      const [{ data: costCalc }, { data: ruleRow }, { data: market }, { data: variant }] =
        await Promise.all([
          client
            .from("product_cost_calculations")
            .select("*")
            .eq("id", priceRow.source_cost_calculation_id)
            .maybeSingle(),
          priceRow.pricing_rule_version_id
            ? client
                .from("pricing_rule_versions")
                .select("*")
                .eq("id", priceRow.pricing_rule_version_id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          client
            .from("markets")
            .select("id, code, name, base_currency_code")
            .eq("id", priceRow.market_id)
            .maybeSingle(),
          client
            .from("product_variants")
            .select("id, name, sku, product_id")
            .eq("id", priceRow.variant_id)
            .maybeSingle(),
        ]);
      if (!costCalc || !ruleRow || !market) continue;
      const rule = ruleFromRow(ruleRow);
      const reporting = await getCurrencyMeta(client, costCalc.reporting_currency_code);
      const supplierCurrency = await getCurrencyMeta(client, costCalc.supplier_currency_code);
      const marketCurrency = await getCurrencyMeta(client, priceRow.currency_code);
      const supplierFx = await getLatestExchangeRate(
        client,
        supplierCurrency.code,
        reporting.code,
      );
      const marketFx = await getLatestExchangeRate(
        client,
        reporting.code,
        marketCurrency.code,
      );
      if (!supplierFx || !marketFx) continue;
      const [reportingMeta, marketMeta] = await Promise.all([
        getCurrencyMetadata(client, reporting.code),
        getCurrencyMetadata(client, marketCurrency.code),
      ]);
      const components = inputSnapshotFromJson(costCalc.input_snapshot);
      const tiers = await (async () => {
        const { data: sourceRow } = await client
          .from("supplier_product_sources")
          .select("moq, supplier_price_tiers, supplier_unit_price_minor")
          .eq("id", costCalc.product_source_id ?? "00000000-0000-0000-0000-000000000000")
          .maybeSingle();
        return sourceRow ? parsePriceTiers(sourceRow.supplier_price_tiers) : [];
      })();
      const landed = calculateLandedCost({
        supplierCurrencyCode: supplierCurrency.code,
        reportingCurrencyCode: reporting.code,
        supplierCurrencyExponent: supplierCurrency.minorUnitExponent,
        reportingCurrencyExponent: reporting.minorUnitExponent,
        supplierUnitPriceMinor: BigInt(costCalc.supplier_unit_price_minor),
        supplierPriceTiers:
          BigInt(costCalc.supplier_unit_price_minor) > BigInt(0) ? tiers : undefined,
        quantity: components.quantity,
        moq: Math.max(1, costCalc.quantity >= components.quantity ? 1 : 1),
        supplierFxRate: supplierFx.rate,
        bufferBasisPoints: reportingMeta?.bufferBasisPoints ?? costCalc.buffer_basis_points,
        chinaDomesticShippingMinor: components.chinaDomesticShippingMinor,
        internationalFreightMinor: components.internationalFreightMinor,
        volumetricShippingMinor: components.volumetricShippingMinor,
        insuranceMinor: components.insuranceMinor,
        insuranceBasisPoints: components.insuranceBasisPoints,
        dutiesTaxesMinor: components.dutiesTaxesMinor,
        dutiesTaxesBasisPoints: components.dutiesTaxesBasisPoints,
        clearingCostsMinor: components.clearingCostsMinor,
        localLastMileMinor: components.localLastMileMinor,
        paymentProcessingFeeBasisPoints: components.paymentProcessingFeeBasisPoints,
        paymentProcessingFixedMinor: components.paymentProcessingFixedMinor,
        serviceFeeBasisPoints: components.serviceFeeBasisPoints,
        serviceFeeFixedMinor: components.serviceFeeFixedMinor,
      });
      const currentPriceBigInt = BigInt(String(priceRow.selling_price_minor));
      if (currentPriceBigInt <= BigInt(0)) continue;
      const costInMarketCurrencyMinor = convertMinorUnitsWithRate({
        amountMinor: landed.totalLandedCostMinor,
        fromExponent: reporting.minorUnitExponent,
        toExponent: marketCurrency.minorUnitExponent,
        rate: marketFx.rate,
        bufferBasisPoints: marketMeta?.bufferBasisPoints ?? 0,
        roundingMode: "half_up",
        roundingIncrementMinor: 1,
      });
      const profitMinor = currentPriceBigInt - costInMarketCurrencyMinor;
      const marginBasisPoints = ratioBasisPoints(profitMinor, currentPriceBigInt);
      const alertThresholdBps = rule.marginAlertThresholdBasisPoints ?? 0;
      const minimumMarginBps = rule.minimumMarginBasisPoints;
      const belowAlertThreshold = marginBasisPoints < alertThresholdBps;
      const belowMinimumMargin =
        minimumMarginBps !== null &&
        minimumMarginBps !== undefined &&
        marginBasisPoints < minimumMarginBps;
      if (!belowAlertThreshold && !belowMinimumMargin) continue;
      flagged += 1;

      const currentPriceMinor = Number(currentPriceBigInt);
      const reason = `${input.trigger}: approved price now yields an estimated gross margin of ${(
        marginBasisPoints / 100
      ).toFixed(2)}% against current landed cost, below the ${(
        alertThresholdBps / 100
      ).toFixed(2)}% alert threshold` +
        (belowMinimumMargin ? " and configured minimum margin" : "") +
        ". Approved retail price was not changed.";

      const { data: existingAlert } = await client
        .from("pricing_alerts")
        .select("id")
        .eq("variant_id", priceRow.variant_id)
        .eq("market_id", priceRow.market_id)
        .eq("currency_code", priceRow.currency_code)
        .in("status", ["open", "acknowledged"])
        .limit(1)
        .maybeSingle();

      let alertId = existingAlert?.id ?? null;
      if (alertId) {
        await client
          .from("pricing_alerts")
          .update({
            current_price_minor: currentPriceMinor,
            estimated_landed_cost_minor: Number(costInMarketCurrencyMinor),
            estimated_price_minor: currentPriceMinor,
            margin_basis_points: marginBasisPoints,
            threshold_basis_points: alertThresholdBps,
            reason,
          })
          .eq("id", alertId);
      } else {
        const { data: insertedAlert } = await client
          .from("pricing_alerts")
          .insert({
            product_source_id: costCalc.product_source_id,
            variant_id: priceRow.variant_id,
            market_id: priceRow.market_id,
            currency_code: priceRow.currency_code,
            current_price_minor: currentPriceMinor,
            estimated_landed_cost_minor: Number(costInMarketCurrencyMinor),
            estimated_price_minor: currentPriceMinor,
            margin_basis_points: marginBasisPoints,
            threshold_basis_points: alertThresholdBps,
            reason,
            status: "open",
          })
          .select("id")
          .single();
        alertId = insertedAlert?.id ?? null;
        if (alertId) alertsCreated += 1;
      }

      if (alertId) {
        const { data: staffRoles } = await client
          .from("user_roles")
          .select("user_id, role")
          .eq("is_active", true)
          .in("role", ["super_admin", "finance_officer", "store_manager"]);
        const recipients = Array.from(
          new Set((staffRoles ?? []).map((row) => row.user_id)),
        );
        if (recipients.length > 0) {
          const notifications = recipients.map((userId) => ({
            user_id: userId,
            channel: "in_app" as const,
            type: "pricing_margin_alert",
            title: `Margin alert: ${variant?.name ?? priceRow.variant_id}`,
            body: `${market.name} (${priceRow.currency_code}) ${variant?.sku ?? ""}: ${reason} Review and approve any price change explicitly.`,
            metadata: toJson({
              alert_id: alertId,
              variant_id: priceRow.variant_id,
              product_id: variant?.product_id ?? null,
              market_id: priceRow.market_id,
              currency_code: priceRow.currency_code,
            }),
            idempotency_key: `pricing-alert:${alertId}:${userId}:${marginBasisPoints}:${priceRow.selling_price_minor}`,
          }));
          await client.from("notifications").insert(notifications);
        }
      }
    } catch (marginError) {
      // A missing rate or malformed legacy snapshot must never block a rate
      // recording action; the next check picks it up once corrected.
      console.error("runMarginProtectionCheck row failed", marginError);
      continue;
    }
  }

  return { checked, flagged, alertsCreated };
}

// ---------------------------------------------------------------------------
// Audit logging and manual staging import helpers
// ---------------------------------------------------------------------------

export async function writeAuditLog(
  client: DbClient,
  input: {
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    beforeState?: unknown;
    afterState?: unknown;
  },
): Promise<void> {
  try {
    await client.from("audit_logs").insert({
      actor_id: input.actorId,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId,
      before_state: input.beforeState === undefined ? null : toJson(input.beforeState),
      after_state: input.afterState === undefined ? null : toJson(input.afterState),
    });
  } catch {
    // Audit logging must not interrupt the primary operation.
  }
}

export function defaultSupplierCurrencyForProvider(providerKey: string): string {
  if (providerKey === "alibaba") return "USD";
  return "CNY";
}

export type ManualVariantInput = {
  supplierSku: string;
  name: string;
  priceMinor?: bigint;
  moq?: number;
  attributes?: Record<string, string>;
};

export function parseManualVariantLines(
  raw: string,
  currencyExponent: number,
  defaultMoq: number,
): ManualVariantInput[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 50) {
    throw new HubError("Add at most 50 variants at a time.");
  }
  const variants: ManualVariantInput[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const parts = line.split("|").map((part) => part.trim());
    const name = parts[0] ?? "";
    const sku = parts[1] ?? "";
    if (!name || !sku) {
      throw new HubError(
        "Variant lines must look like: Variant name | SUPPLIER-SKU | price | moq",
      );
    }
    if (seen.has(sku)) throw new HubError(`Duplicate supplier SKU "${sku}".`);
    seen.add(sku);
    let priceMinor: bigint | undefined;
    if (parts[2]) {
      priceMinor = decimalStringToMinor(parts[2], currencyExponent);
    }
    let moq: number | undefined;
    if (parts[3]) {
      if (!/^\d+$/.test(parts[3]) || Number(parts[3]) <= 0) {
        throw new HubError("Variant MOQ must be a positive whole number.");
      }
      moq = Number(parts[3]);
    }
    let attributes: Record<string, string> | undefined;
    if (parts[4]) {
      attributes = {};
      for (const pair of parts[4].split(",")) {
        const [key, ...rest] = pair.split("=");
        if (key?.trim() && rest.length > 0) {
          attributes[key.trim()] = rest.join("=").trim();
        }
      }
    }
    variants.push({
      supplierSku: sku.slice(0, 120),
      name: name.slice(0, 200),
      priceMinor,
      moq: moq ?? defaultMoq,
      attributes,
    });
  }
  return variants;
}

export function parseManualImageLines(
  raw: string,
  rightsBasis: "supplier_authorized" | "ty_owned" | "pending_verification" | "unknown",
  rightsNotes: string,
): Array<{ url: string; alt?: string; rightsBasis: string; rightsNotes: string }> {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 10) throw new HubError("Add at most 10 image URLs.");
  const images: Array<{ url: string; alt?: string; rightsBasis: string; rightsNotes: string }> = [];
  for (const line of lines) {
    const [urlRaw, ...altParts] = line.split("|").map((part) => part.trim());
    try {
      const parsed = new URL(urlRaw);
      if (parsed.protocol !== "https:") {
        throw new Error("https only");
      }
    } catch {
      throw new HubError(`Image URL must be a valid https:// URL: ${urlRaw.slice(0, 80)}`);
    }
    images.push({
      url: urlRaw,
      alt: altParts.join(" ") || undefined,
      rightsBasis,
      rightsNotes: rightsNotes || "Rights metadata recorded at manual import.",
    });
  }
  return images;
}

export async function resolveStagingPreviewOrThrow(
  client: DbClient,
  sourceId: string,
): Promise<{ source: SourceRow; preview: PricingPreview }> {
  const { data: source, error } = await client
    .from("supplier_product_sources")
    .select("*")
    .eq("id", sourceId)
    .maybeSingle();
  if (error || !source) throw new HubError("Import record not found.");
  const preview = previewFromSource(source as SourceRow);
  if (!preview) throw new HubError("Import has not been priced yet.");
  return { source: source as SourceRow, preview };
}

export { parseSupplierProductUrl, PriceEngineError };
