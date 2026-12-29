"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { decimalStringToMinor, parseDecimalRate } from "@/lib/currency";
import {
  AuthenticationError,
  AuthorizationError,
  requireUserRole,
} from "@/lib/server/auth";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  runMarginProtectionCheck,
  writeAuditLog,
} from "@/lib/server/services/supplier-hub";
import type {
  Incoterm,
  Json,
  MarketStatus,
  ProviderConfigStatus,
  ShippingOriginType,
  UserRole,
} from "@/lib/supabase/database.types";

const MARKET_MANAGER_ROLES: readonly UserRole[] = ["super_admin", "store_manager"];
const SUPER_ADMIN_ROLES: readonly UserRole[] = ["super_admin"];
const FINANCE_ROLES: readonly UserRole[] = ["super_admin", "finance_officer"];

const MARKET_STATUSES: readonly MarketStatus[] = [
  "draft",
  "configuration_required",
  "awaiting_provider_approval",
  "testing",
  "active",
  "suspended",
];
const PROVIDER_CONFIG_STATUSES: readonly ProviderConfigStatus[] = [
  "not_configured",
  "awaiting_approval",
  "testing",
  "configured",
  "verified",
  "disabled",
];
const ORIGIN_TYPES: readonly ShippingOriginType[] = [
  "warehouse",
  "supplier_direct",
  "third_party",
  "unassigned",
];
const INCOTERMS: readonly Incoterm[] = ["DDP", "DAP", "DDU", "EXW", "FOB", "CIF"];

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens.");
const uuidSchema = z.string().trim().uuid("Invalid identifier.");
const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter ISO currency code.");

function redirectError(message: string): never {
  redirect(`/admin/markets?error=${encodeURIComponent(message)}`);
}

function redirectNotice(message: string): never {
  revalidatePath("/admin/markets");
  redirect(`/admin/markets?notice=${encodeURIComponent(message)}`);
}

function firstIssue(error: z.ZodError, fallback: string): never {
  redirectError(error.issues[0]?.message ?? fallback);
}

function dbErrorMessage(error: { code?: string; message?: string }): string {
  if (error.code === "23505") {
    return "A record with those unique values already exists.";
  }
  if (error.code === "23503") {
    return "A referenced record does not exist.";
  }
  return error.message || "The database rejected the change.";
}

async function requireRole(roles: readonly UserRole[]) {
  try {
    return await requireUserRole(roles);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      redirect("/admin/login?next=/admin/markets");
    }
    if (error instanceof AuthorizationError) {
      redirectError("Your role is not permitted to perform that action.");
    }
    throw error;
  }
}

function formText(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function parseOptionalInt(raw: string): number | null | "invalid" {
  if (raw === "") return null;
  if (!/^\d+$/.test(raw)) return "invalid";
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : "invalid";
}

function findSecretKey(value: unknown, path = ""): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findSecretKey(item, path);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      if (/(secret|private|password|token)/i.test(key)) {
        return path ? `${path}.${key}` : key;
      }
      const found = findSecretKey(nested, path ? `${path}.${key}` : key);
      if (found) return found;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Markets
// ---------------------------------------------------------------------------

const createMarketSchema = z.object({
  code: slugSchema,
  name: z.string().trim().min(2, "Market name is too short.").max(80),
  countryCode: z.string().trim().toUpperCase().length(2, "Choose a country."),
  baseCurrencyCode: currencyCodeSchema,
  locale: z
    .string()
    .trim()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/, "Locale must look like en-GB."),
  languageCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2,3}$/, "Language must be a 2–3 letter code such as en."),
  timezone: z.string().trim().min(1, "Timezone is required.").max(64),
});

export async function createMarketAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const supabase = await createClient();
  const countryCode = formText(formData, "countryCode").toUpperCase();

  let locale = formText(formData, "locale");
  if (!locale) {
    const { data: country } = await supabase
      .from("countries")
      .select("default_locale")
      .eq("code", countryCode)
      .maybeSingle();
    locale = country?.default_locale ?? "";
  }

  const parsed = createMarketSchema.safeParse({
    code: formText(formData, "code"),
    name: formText(formData, "name"),
    countryCode,
    baseCurrencyCode: formText(formData, "baseCurrencyCode"),
    locale,
    languageCode: formText(formData, "languageCode") || "en",
    timezone: formText(formData, "timezone") || "UTC",
  });
  if (!parsed.success) firstIssue(parsed.error, "Invalid market details.");

  const { error } = await supabase.from("markets").insert({
    code: parsed.data.code,
    name: parsed.data.name,
    country_code: parsed.data.countryCode,
    base_currency_code: parsed.data.baseCurrencyCode,
    locale: parsed.data.locale,
    language_code: parsed.data.languageCode,
    timezone: parsed.data.timezone,
    status: "draft",
    is_default: false,
  });
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice(
    `Market "${parsed.data.name}" created as draft. Configure payment, shipping, currencies, and compliance before activation.`,
  );
}

export async function updateMarketStatusAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const status = formText(formData, "status");
  if (!MARKET_STATUSES.includes(status as MarketStatus)) {
    redirectError("Unknown market status.");
  }
  const nextStatus = status as MarketStatus;

  const supabase = await createClient();
  const { data: market } = await supabase
    .from("markets")
    .select("id, is_default, status")
    .eq("id", marketId.data)
    .maybeSingle();
  if (!market) redirectError("Market not found.");

  if (nextStatus !== "active" && market.is_default) {
    redirectError(
      "The default market cannot be deactivated. Activate another market and make it the default first.",
    );
  }

  const { error } = await supabase
    .from("markets")
    .update({ status: nextStatus })
    .eq("id", marketId.data);
  if (error) redirectError(error.message);

  redirectNotice(`Market status set to ${nextStatus.replaceAll("_", " ")}.`);
}

export async function setDefaultMarketAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");

  const supabase = await createClient();
  const { data: market } = await supabase
    .from("markets")
    .select("id, status")
    .eq("id", marketId.data)
    .maybeSingle();
  if (!market) redirectError("Market not found.");
  if (market.status !== "active") {
    redirectError("Only an active market can be set as the default market.");
  }

  const { error: clearError } = await supabase
    .from("markets")
    .update({ is_default: false })
    .eq("is_default", true)
    .neq("id", marketId.data);
  if (clearError) redirectError(dbErrorMessage(clearError));

  const { error } = await supabase
    .from("markets")
    .update({ is_default: true })
    .eq("id", marketId.data);
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice("Default market updated.");
}

export async function updateComplianceAction(formData: FormData): Promise<void> {
  const auth = await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");

  const legalReviewed = formData.get("legalReviewed") === "on";
  const supportReady = formData.get("supportReady") === "on";
  const note = formText(formData, "note").slice(0, 500);
  const recordedAt = new Date().toISOString();

  const supabase = await createClient();
  const rows = [
    {
      market_id: marketId.data,
      key: "compliance.legal_reviewed",
      value: {
        verified: legalReviewed,
        note: note || null,
        recorded_by: auth.user.id,
        recorded_at: recordedAt,
      },
      is_public: false,
      updated_by: auth.user.id,
    },
    {
      market_id: marketId.data,
      key: "compliance.support_ready",
      value: {
        verified: supportReady,
        note: note || null,
        recorded_by: auth.user.id,
        recorded_at: recordedAt,
      },
      is_public: false,
      updated_by: auth.user.id,
    },
  ];

  const { error } = await supabase
    .from("market_settings")
    .upsert(rows, { onConflict: "market_id,key" });
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice("Compliance readiness updated.");
}

// ---------------------------------------------------------------------------
// Market currencies
// ---------------------------------------------------------------------------

export async function addMarketCurrencyAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const currencyCode = currencyCodeSchema.safeParse(formText(formData, "currencyCode"));
  if (!currencyCode.success) firstIssue(currencyCode.error, "Invalid currency.");

  const supabase = await createClient();
  const { data: currency } = await supabase
    .from("currencies")
    .select("code")
    .eq("code", currencyCode.data)
    .eq("is_active", true)
    .maybeSingle();
  if (!currency) redirectError("That currency is not active.");

  const { data: existing } = await supabase
    .from("market_currencies")
    .select("currency_code, is_active, display_order")
    .eq("market_id", marketId.data);

  const current = (existing ?? []).find((c) => c.currency_code === currencyCode.data);
  if (current?.is_active) {
    redirectError("That currency is already active for this market.");
  }

  if (current) {
    const { error } = await supabase
      .from("market_currencies")
      .update({ is_active: true })
      .eq("market_id", marketId.data)
      .eq("currency_code", currencyCode.data);
    if (error) redirectError(dbErrorMessage(error));
  } else {
    const nextOrder =
      (existing ?? []).reduce((max, c) => Math.max(max, c.display_order), 0) + 1;
    const { error } = await supabase.from("market_currencies").insert({
      market_id: marketId.data,
      currency_code: currencyCode.data,
      is_default: false,
      is_active: true,
      display_order: nextOrder,
    });
    if (error) redirectError(dbErrorMessage(error));
  }

  redirectNotice(`Currency ${currencyCode.data} is now available for this market.`);
}

export async function removeMarketCurrencyAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const currencyCode = currencyCodeSchema.safeParse(formText(formData, "currencyCode"));
  if (!currencyCode.success) firstIssue(currencyCode.error, "Invalid currency.");

  const supabase = await createClient();
  const { data: market } = await supabase
    .from("markets")
    .select("base_currency_code")
    .eq("id", marketId.data)
    .maybeSingle();
  if (!market) redirectError("Market not found.");
  if (market.base_currency_code === currencyCode.data) {
    redirectError("The market base currency cannot be removed.");
  }

  const { error } = await supabase
    .from("market_currencies")
    .delete()
    .eq("market_id", marketId.data)
    .eq("currency_code", currencyCode.data);
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice(`Currency ${currencyCode.data} removed from this market.`);
}

// ---------------------------------------------------------------------------
// Payment provider configuration (non-secret public config only)
// ---------------------------------------------------------------------------

export async function upsertPaymentProviderConfigAction(
  formData: FormData,
): Promise<void> {
  await requireRole(SUPER_ADMIN_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const providerCode = formText(formData, "providerCode");
  const currencyCode = currencyCodeSchema.safeParse(formText(formData, "currencyCode"));
  if (!currencyCode.success) firstIssue(currencyCode.error, "Invalid currency.");
  const environment = formText(formData, "environment");
  if (environment !== "test" && environment !== "live") {
    redirectError("Environment must be test or live.");
  }
  const status = formText(formData, "status");
  if (!PROVIDER_CONFIG_STATUSES.includes(status as ProviderConfigStatus)) {
    redirectError("Unknown provider configuration status.");
  }

  const publicConfigRaw = formText(formData, "publicConfig");
  let publicConfig: Json = {};
  if (publicConfigRaw) {
    try {
      const parsed = JSON.parse(publicConfigRaw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        redirectError("Public configuration must be a JSON object.");
      }
      const secretKey = findSecretKey(parsed);
      if (secretKey) {
        redirectError(
          `"${secretKey}" looks like a secret. Store only non-secret settings here; secret keys stay in server environment variables.`,
        );
      }
      publicConfig = parsed as Json;
    } catch {
      redirectError("Public configuration must be valid JSON.");
    }
  }

  const supabase = await createClient();
  const { data: supported } = await supabase
    .from("payment_provider_currencies")
    .select("provider_code, currency_code")
    .eq("provider_code", providerCode)
    .eq("currency_code", currencyCode.data)
    .maybeSingle();
  if (!supported) {
    redirectError("That payment provider is not enabled for the selected currency.");
  }

  const { error } = await supabase.from("payment_provider_configs").upsert(
    {
      market_id: marketId.data,
      provider_code: providerCode,
      currency_code: currencyCode.data,
      environment,
      is_enabled: formData.get("isEnabled") === "on",
      status: status as ProviderConfigStatus,
      public_config: publicConfig,
    },
    { onConflict: "market_id,provider_code,currency_code,environment" },
  );
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice("Payment provider configuration saved.");
}

// ---------------------------------------------------------------------------
// Shipping configuration
// ---------------------------------------------------------------------------

export async function createShippingZoneAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const code = slugSchema.safeParse(formText(formData, "code"));
  if (!code.success) firstIssue(code.error, "Invalid zone code.");
  const name = formText(formData, "name");
  if (name.length < 2) redirectError("Zone name is required.");
  const regions = formText(formData, "regions")
    .split(",")
    .map((region) => region.trim())
    .filter((region) => region.length > 0);

  const supabase = await createClient();
  const { error } = await supabase.from("shipping_zones").insert({
    market_id: marketId.data,
    code: code.data,
    name,
    regions,
    is_active: true,
  });
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice("Shipping zone created.");
}

export async function createShippingMethodAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const providerCode = formText(formData, "providerCode");
  const code = slugSchema.safeParse(formText(formData, "code"));
  if (!code.success) firstIssue(code.error, "Invalid method code.");
  const name = formText(formData, "name");
  if (name.length < 2) redirectError("Method name is required.");
  const serviceLevel = formText(formData, "serviceLevel").toLowerCase() || "standard";
  if (!/^[a-z_]{2,24}$/.test(serviceLevel)) {
    redirectError("Service level must be lowercase letters or underscores.");
  }
  const originType = formText(formData, "originType");
  if (!ORIGIN_TYPES.includes(originType as ShippingOriginType)) {
    redirectError("Choose a valid fulfilment origin type.");
  }
  const incotermRaw = formText(formData, "incoterm").toUpperCase();
  if (incotermRaw && !INCOTERMS.includes(incotermRaw as Incoterm)) {
    redirectError("Choose a valid Incoterm or leave it blank.");
  }
  const minDays = parseOptionalInt(formText(formData, "estimatedDaysMin"));
  const maxDays = parseOptionalInt(formText(formData, "estimatedDaysMax"));
  if (minDays === "invalid" || maxDays === "invalid") {
    redirectError("Estimated delivery days must be whole numbers.");
  }
  if (minDays !== null && maxDays !== null && minDays > maxDays) {
    redirectError("Estimated minimum days cannot exceed maximum days.");
  }

  const supabase = await createClient();
  const { data: provider } = await supabase
    .from("shipping_providers")
    .select("code")
    .eq("code", providerCode)
    .eq("is_active", true)
    .maybeSingle();
  if (!provider) redirectError("Choose an active shipping provider.");

  const { error } = await supabase.from("shipping_methods").insert({
    market_id: marketId.data,
    provider_code: providerCode,
    code: code.data,
    name,
    service_level: serviceLevel,
    origin_type: originType as ShippingOriginType,
    incoterm: incotermRaw ? (incotermRaw as Incoterm) : null,
    estimated_days_min: minDays,
    estimated_days_max: maxDays,
    is_active: true,
  });
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice("Shipping method created.");
}

export async function createShippingRateAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const methodId = uuidSchema.safeParse(formText(formData, "methodId"));
  if (!methodId.success) redirectError("Choose a shipping method.");
  const zoneId = uuidSchema.safeParse(formText(formData, "zoneId"));
  if (!zoneId.success) redirectError("Choose a shipping zone.");
  const currencyCode = currencyCodeSchema.safeParse(formText(formData, "currencyCode"));
  if (!currencyCode.success) firstIssue(currencyCode.error, "Invalid currency.");

  const minWeight = parseOptionalInt(formText(formData, "minWeightGrams"));
  const maxWeight = parseOptionalInt(formText(formData, "maxWeightGrams"));
  if (minWeight === "invalid" || maxWeight === "invalid") {
    redirectError("Weights must be whole grams.");
  }
  const minWeightGrams = minWeight ?? 0;
  if (maxWeight !== null && maxWeight <= minWeightGrams) {
    redirectError("Maximum weight must be greater than minimum weight.");
  }

  const supabase = await createClient();
  const [methodRes, zoneRes, currencyRes, marketCurrencyRes] = await Promise.all([
    supabase.from("shipping_methods").select("id, market_id").eq("id", methodId.data).maybeSingle(),
    supabase.from("shipping_zones").select("id, market_id").eq("id", zoneId.data).maybeSingle(),
    supabase.from("currencies").select("minor_unit_exponent").eq("code", currencyCode.data).maybeSingle(),
    supabase
      .from("market_currencies")
      .select("currency_code")
      .eq("market_id", marketId.data)
      .eq("currency_code", currencyCode.data)
      .eq("is_active", true)
      .maybeSingle(),
  ]);
  if (!methodRes.data || methodRes.data.market_id !== marketId.data) {
    redirectError("That shipping method does not belong to this market.");
  }
  if (!zoneRes.data || zoneRes.data.market_id !== marketId.data) {
    redirectError("That shipping zone does not belong to this market.");
  }
  if (!currencyRes.data) redirectError("Unknown currency.");
  if (!marketCurrencyRes.data) {
    redirectError("Add that currency to the market before creating rates in it.");
  }

  let baseMinor: bigint;
  let perKgMinor: bigint;
  try {
    baseMinor = decimalStringToMinor(
      formText(formData, "basePrice"),
      currencyRes.data.minor_unit_exponent,
    );
    perKgMinor = decimalStringToMinor(
      formText(formData, "perKg") || "0",
      currencyRes.data.minor_unit_exponent,
    );
  } catch (error) {
    redirectError(error instanceof Error ? error.message : "Invalid rate amount.");
  }

  const { error } = await supabase.from("shipping_rates").insert({
    method_id: methodId.data,
    zone_id: zoneId.data,
    currency_code: currencyCode.data,
    min_weight_grams: minWeightGrams,
    max_weight_grams: maxWeight,
    base_price_minor: Number(baseMinor),
    per_kg_minor: Number(perKgMinor),
    is_active: true,
  });
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice("Shipping rate created.");
}

// ---------------------------------------------------------------------------
// Market pricing and availability
// ---------------------------------------------------------------------------

export async function upsertMarketPriceAction(formData: FormData): Promise<void> {
  await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const variantId = uuidSchema.safeParse(formText(formData, "variantId"));
  if (!variantId.success) redirectError("Choose a product variant.");
  const currencyCode = currencyCodeSchema.safeParse(formText(formData, "currencyCode"));
  if (!currencyCode.success) firstIssue(currencyCode.error, "Invalid currency.");

  const supabase = await createClient();
  const [variantRes, currencyRes, marketCurrencyRes] = await Promise.all([
    supabase.from("product_variants").select("id").eq("id", variantId.data).maybeSingle(),
    supabase
      .from("currencies")
      .select("minor_unit_exponent")
      .eq("code", currencyCode.data)
      .maybeSingle(),
    supabase
      .from("market_currencies")
      .select("currency_code")
      .eq("market_id", marketId.data)
      .eq("currency_code", currencyCode.data)
      .eq("is_active", true)
      .maybeSingle(),
  ]);
  if (!variantRes.data) redirectError("Product variant not found.");
  if (!currencyRes.data) redirectError("Unknown currency.");
  if (!marketCurrencyRes.data) {
    redirectError("Add that currency to the market before setting prices in it.");
  }

  let sellingMinor: bigint;
  let compareAtMinor: bigint | null = null;
  try {
    sellingMinor = decimalStringToMinor(
      formText(formData, "sellingPrice"),
      currencyRes.data.minor_unit_exponent,
    );
    const compareRaw = formText(formData, "compareAtPrice");
    if (compareRaw) {
      compareAtMinor = decimalStringToMinor(
        compareRaw,
        currencyRes.data.minor_unit_exponent,
      );
    }
  } catch (error) {
    redirectError(error instanceof Error ? error.message : "Invalid price amount.");
  }

  if (compareAtMinor !== null && compareAtMinor <= sellingMinor) {
    redirectError("Compare-at price must be higher than the selling price.");
  }

  const { error } = await supabase.from("market_product_prices").upsert(
    {
      market_id: marketId.data,
      variant_id: variantId.data,
      currency_code: currencyCode.data,
      selling_price_minor: Number(sellingMinor),
      compare_at_price_minor:
        compareAtMinor !== null ? Number(compareAtMinor) : null,
      tax_inclusive: formData.get("taxInclusive") === "on",
      is_active: formData.get("isActive") === "on",
    },
    { onConflict: "market_id,variant_id,currency_code" },
  );
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice("Market price saved.");
}

export async function setProductAvailabilityAction(
  formData: FormData,
): Promise<void> {
  const auth = await requireRole(MARKET_MANAGER_ROLES);
  const marketId = uuidSchema.safeParse(formText(formData, "marketId"));
  if (!marketId.success) redirectError("Invalid market.");
  const productId = uuidSchema.safeParse(formText(formData, "productId"));
  if (!productId.success) redirectError("Choose a product.");

  const supabase = await createClient();
  const { data: product } = await supabase
    .from("products")
    .select("id")
    .eq("id", productId.data)
    .maybeSingle();
  if (!product) redirectError("Product not found.");

  const { error } = await supabase.from("market_product_availability").upsert(
    {
      market_id: marketId.data,
      product_id: productId.data,
      is_available: formData.get("isAvailable") === "on",
      availability_note: formText(formData, "availabilityNote").slice(0, 200) || null,
      updated_by: auth.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "market_id,product_id" },
  );
  if (error) redirectError(dbErrorMessage(error));

  redirectNotice("Market product availability saved.");
}

// ---------------------------------------------------------------------------
// Exchange rate snapshots
// ---------------------------------------------------------------------------

export async function recordExchangeRateAction(formData: FormData): Promise<void> {
  const auth = await requireRole(FINANCE_ROLES);
  const base = currencyCodeSchema.safeParse(formText(formData, "baseCurrencyCode"));
  if (!base.success) firstIssue(base.error, "Invalid base currency.");
  const quote = currencyCodeSchema.safeParse(formText(formData, "quoteCurrencyCode"));
  if (!quote.success) firstIssue(quote.error, "Invalid quote currency.");
  if (base.data === quote.data) {
    redirectError("Base and quote currencies must differ.");
  }

  const rate = formText(formData, "rate");
  try {
    parseDecimalRate(rate);
  } catch (error) {
    redirectError(error instanceof Error ? error.message : "Invalid exchange rate.");
  }
  if (!/^\d{1,9}(?:\.\d{1,6})?$/.test(rate)) {
    redirectError("Exchange rate must have at most 15 significant digits.");
  }
  const source = formText(formData, "source").slice(0, 120) || "Manual entry";

  const supabase = await createClient();
  const { data: inserted, error } = await supabase
    .from("exchange_rates")
    .insert({
      base_currency_code: base.data,
      quote_currency_code: quote.data,
      rate: rate,
      source,
      created_by: auth.user.id,
    })
    .select("id, base_currency_code, quote_currency_code, rate, source, effective_at")
    .single();
  if (error || !inserted) redirectError(dbErrorMessage(error ?? {}));

  const service = createServiceClient();
  await writeAuditLog(service, {
    actorId: auth.user.id,
    action: "fx.exchange_rate_recorded",
    entityType: "exchange_rates",
    entityId: inserted.id,
    afterState: {
      base_currency_code: inserted.base_currency_code,
      quote_currency_code: inserted.quote_currency_code,
      rate: String(inserted.rate),
      source: inserted.source,
      effective_at: inserted.effective_at,
      entry_point: "admin_markets",
    },
  });
  const margin = await runMarginProtectionCheck({
    client: service,
    actorId: auth.user.id,
    trigger: "Exchange rate snapshot",
  });

  redirectNotice(
    margin.flagged > 0
      ? `Exchange rate snapshot recorded. ${margin.flagged} priced product(s) were flagged for margin review; approved retail prices were not changed.`
      : "Exchange rate snapshot recorded. Approved retail prices were not changed.",
  );
}
