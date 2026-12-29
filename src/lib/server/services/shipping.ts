import "server-only";

import type { Incoterm, ShippingOriginType } from "@/lib/supabase/database.types";
import {
  computeShippingRateMinor,
  selectShippingRate,
  selectShippingZone,
  type ShippingRateRecord,
  type ShippingZoneRecord,
} from "@/lib/shipping-engine";
import { createClient } from "@/lib/supabase/server";

export class ShippingAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShippingAdapterError";
  }
}

export type ShippingAdapter = {
  adapterKey: string;
  supportsLiveQuotes: boolean;
  supportsLabels: boolean;
};

// Only adapters with implemented integrations are registered. External
// carrier APIs are added here once approved; until then their methods are
// excluded rather than returning fabricated quotations.
const SHIPPING_ADAPTERS: Record<string, ShippingAdapter> = {
  manual: {
    adapterKey: "manual",
    supportsLiveQuotes: false,
    supportsLabels: false,
  },
};

export function getShippingAdapter(adapterKey: string | null): ShippingAdapter {
  const adapter = adapterKey ? SHIPPING_ADAPTERS[adapterKey] : undefined;
  if (!adapter) {
    throw new ShippingAdapterError(
      `No shipping adapter is registered for "${adapterKey ?? "unset"}".`,
    );
  }
  return adapter;
}

export function listRegisteredShippingAdapters(): ShippingAdapter[] {
  return Object.values(SHIPPING_ADAPTERS);
}

export type ShippingOption = {
  methodId: string;
  methodCode: string;
  methodName: string;
  providerCode: string;
  providerName: string;
  serviceLevel: string;
  originType: ShippingOriginType;
  incoterm: Incoterm | null;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  zoneId: string;
  zoneCode: string;
  zoneName: string;
  currencyCode: string;
  priceMinor: bigint;
};

type ZoneRow = {
  id: string;
  code: string;
  name: string;
  regions: string[] | null;
  is_active: boolean;
  shipping_rates: {
    method_id: string;
    zone_id: string;
    currency_code: string;
    min_weight_grams: number;
    max_weight_grams: number | null;
    base_price_minor: number | string;
    per_kg_minor: number | string;
    is_active: boolean;
  }[];
};

type MethodRow = {
  id: string;
  code: string;
  name: string;
  service_level: string;
  origin_type: ShippingOriginType;
  incoterm: Incoterm | null;
  estimated_days_min: number | null;
  estimated_days_max: number | null;
  is_active: boolean;
  shipping_providers:
    | { code: string; name: string; provider_type: "manual" | "api"; adapter_key: string | null; is_active: boolean }
    | null;
};

/**
 * Returns configured shipping options for a market destination. Options
 * without a matching active rate in the requested currency are omitted; no
 * estimates are invented.
 */
export async function getShippingOptionsForMarket(input: {
  marketId: string;
  currencyCode: string;
  region?: string | null;
  weightGrams: number;
}): Promise<ShippingOption[]> {
  if (!input.marketId) {
    return [];
  }

  try {
    const supabase = await createClient();
    const [zonesResult, methodsResult] = await Promise.all([
      supabase
        .from("shipping_zones")
        .select(
          "id, code, name, regions, is_active, shipping_rates(method_id, zone_id, currency_code, min_weight_grams, max_weight_grams, base_price_minor, per_kg_minor, is_active)",
        )
        .eq("market_id", input.marketId)
        .eq("is_active", true),
      supabase
        .from("shipping_methods")
        .select(
          "id, code, name, service_level, origin_type, incoterm, estimated_days_min, estimated_days_max, is_active, shipping_providers!shipping_methods_provider_code_fkey(code, name, provider_type, adapter_key, is_active)",
        )
        .eq("market_id", input.marketId)
        .eq("is_active", true),
    ]);

    if (zonesResult.error || methodsResult.error || !zonesResult.data || !methodsResult.data) {
      return [];
    }

    const zones: ShippingZoneRecord[] = (zonesResult.data as unknown as ZoneRow[]).map((z) => ({
      id: z.id,
      code: z.code,
      name: z.name,
      regions: z.regions ?? [],
      isActive: z.is_active,
    }));
    const zone = selectShippingZone(zones, input.region);
    if (!zone) {
      return [];
    }

    const rates: ShippingRateRecord[] = (zonesResult.data as unknown as ZoneRow[])
      .flatMap((z) => z.shipping_rates ?? [])
      .map((rate) => ({
        methodId: rate.method_id,
        zoneId: rate.zone_id,
        currencyCode: rate.currency_code,
        minWeightGrams: rate.min_weight_grams,
        maxWeightGrams: rate.max_weight_grams,
        basePriceMinor: Number(rate.base_price_minor),
        perKgMinor: Number(rate.per_kg_minor),
        isActive: rate.is_active,
      }));

    const options: ShippingOption[] = [];
    for (const method of methodsResult.data as unknown as MethodRow[]) {
      const provider = method.shipping_providers;
      if (!provider || !provider.is_active) continue;
      try {
        getShippingAdapter(provider.adapter_key);
      } catch {
        continue;
      }
      const rate = selectShippingRate(rates, {
        methodId: method.id,
        zoneId: zone.id,
        currencyCode: input.currencyCode,
        weightGrams: input.weightGrams,
      });
      if (!rate) continue;

      options.push({
        methodId: method.id,
        methodCode: method.code,
        methodName: method.name,
        providerCode: provider.code,
        providerName: provider.name,
        serviceLevel: method.service_level,
        originType: method.origin_type,
        incoterm: method.incoterm,
        estimatedDaysMin: method.estimated_days_min,
        estimatedDaysMax: method.estimated_days_max,
        zoneId: zone.id,
        zoneCode: zone.code,
        zoneName: zone.name,
        currencyCode: rate.currencyCode,
        priceMinor: computeShippingRateMinor(rate, input.weightGrams),
      });
    }

    return options;
  } catch {
    return [];
  }
}
