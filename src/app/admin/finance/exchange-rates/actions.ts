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
import {
  getCurrencyMeta,
  getReportingCurrency,
  runMarginProtectionCheck,
  toJson,
  writeAuditLog,
} from "@/lib/server/services/supplier-hub";
import { createServiceClient } from "@/lib/supabase/admin";
import type { UserRole } from "@/lib/supabase/database.types";

const FINANCE_ROLES: readonly UserRole[] = ["super_admin", "finance_officer"];
const BASE_PATH = "/admin/finance/exchange-rates";

const uuidSchema = z.string().trim().uuid();
const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter ISO currency code.");

const ROUNDING_MODES = ["half_up", "up", "down"] as const;
const RULE_SCOPES = ["global", "market", "category", "product", "variant"] as const;
const RULE_METHODS = [
  "percentage_markup",
  "target_gross_margin",
  "fixed_fee",
  "minimum_profit",
  "manual_override",
] as const;
const ALERT_ACTIONS = ["acknowledged", "resolved", "dismissed"] as const;

function formText(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function isNextRedirect(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "digest" in error &&
      typeof (error as { digest?: unknown }).digest === "string" &&
      (error as { digest: string }).digest.startsWith("NEXT_REDIRECT"),
  );
}

function financeError(message: string): never {
  redirect(`${BASE_PATH}?error=${encodeURIComponent(message)}`);
}

function financeNotice(message: string): never {
  revalidatePath(BASE_PATH);
  revalidatePath("/admin/markets");
  revalidatePath("/admin/supplier-hub/discovery");
  redirect(`${BASE_PATH}?notice=${encodeURIComponent(message)}`);
}

async function requireFinance() {
  try {
    return await requireUserRole(FINANCE_ROLES);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      redirect(`/admin/login?next=${encodeURIComponent(BASE_PATH)}`);
    }
    if (error instanceof AuthorizationError) {
      financeError("Your role is not permitted to manage exchange rates or global pricing.");
    }
    throw error;
  }
}

function parseNonNegativeInt(raw: string, label: string, min: number, max: number): number {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${label} must be a whole number.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Currency metadata & reporting currency
// ---------------------------------------------------------------------------

export async function updateCurrencyMetadataAction(formData: FormData): Promise<void> {
  const auth = await requireFinance();
  const client = createServiceClient();
  try {
    const currencyCode = currencyCodeSchema.parse(formText(formData, "currencyCode"));
    const { data: currency } = await client
      .from("currencies")
      .select("code, minor_unit_exponent")
      .eq("code", currencyCode)
      .maybeSingle();
    if (!currency) throw new Error(`Currency ${currencyCode} is not registered.`);

    const displayPrecisionRaw = formText(formData, "displayPrecision");
    const displayPrecision =
      displayPrecisionRaw === ""
        ? currency.minor_unit_exponent
        : parseNonNegativeInt(displayPrecisionRaw, "Display precision", 0, 4);
    const bufferBasisPoints = parseNonNegativeInt(
      formText(formData, "bufferBasisPoints") || "0",
      "Rate buffer basis points",
      0,
      5000,
    );
    const roundingModeRaw = formText(formData, "roundingMode");
    if (!ROUNDING_MODES.includes(roundingModeRaw as (typeof ROUNDING_MODES)[number])) {
      throw new Error("Rounding mode must be half_up, up or down.");
    }
    const roundingMode = roundingModeRaw as (typeof ROUNDING_MODES)[number];
    const roundingIncrementMinor = parseNonNegativeInt(
      formText(formData, "roundingIncrementMinor") || "1",
      "Rounding increment (minor units)",
      1,
      1_000_000,
    );

    const { data: before } = await client
      .from("currency_metadata")
      .select("*")
      .eq("currency_code", currencyCode)
      .maybeSingle();

    const { error } = await client.from("currency_metadata").upsert(
      {
        currency_code: currencyCode,
        display_precision: displayPrecision,
        buffer_basis_points: bufferBasisPoints,
        rounding_mode: roundingMode,
        rounding_increment_minor: roundingIncrementMinor,
        is_supplier_currency: formData.get("isSupplierCurrency") === "on",
        is_market_currency: formData.get("isMarketCurrency") === "on",
        is_reporting_currency: before?.is_reporting_currency ?? false,
        updated_by: auth.user.id,
      },
      { onConflict: "currency_code" },
    );
    if (error) throw new Error(error.message || "Could not update currency metadata.");

    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "fx.currency_metadata_updated",
      entityType: "currency_metadata",
      entityId: currencyCode,
      beforeState: before ?? null,
      afterState: {
        currency_code: currencyCode,
        display_precision: displayPrecision,
        buffer_basis_points: bufferBasisPoints,
        rounding_mode: roundingMode,
        rounding_increment_minor: roundingIncrementMinor,
        is_supplier_currency: formData.get("isSupplierCurrency") === "on",
        is_market_currency: formData.get("isMarketCurrency") === "on",
      },
    });

    const margin = await runMarginProtectionCheck({
      client,
      actorId: auth.user.id,
      trigger: "Currency metadata change",
    });

    financeNotice(
      `${currencyCode} currency settings saved. Approved market prices were not changed.${
        margin.flagged > 0 ? ` ${margin.flagged} price(s) flagged for margin review.` : ""
      }`,
    );
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    if (error instanceof z.ZodError) {
      financeError(error.issues[0]?.message ?? "Invalid currency code.");
    }
    if (error instanceof Error) financeError(error.message);
    throw error;
  }
}

export async function setReportingCurrencyAction(formData: FormData): Promise<void> {
  const auth = await requireFinance();
  const client = createServiceClient();
  try {
    const currencyCode = currencyCodeSchema.parse(formText(formData, "reportingCurrencyCode"));
    const { data: currency } = await client
      .from("currencies")
      .select("code")
      .eq("code", currencyCode)
      .eq("is_active", true)
      .maybeSingle();
    if (!currency) throw new Error("Reporting currency must be an active registered currency.");

    const { data: previous } = await client
      .from("currency_metadata")
      .select("currency_code")
      .eq("is_reporting_currency", true)
      .maybeSingle();
    if (previous?.currency_code === currencyCode) {
      financeNotice(`${currencyCode} is already the reporting currency.`);
    }

    const { data: targetMeta } = await client
      .from("currency_metadata")
      .select("currency_code")
      .eq("currency_code", currencyCode)
      .maybeSingle();
    if (!targetMeta) {
      const { error: insertError } = await client.from("currency_metadata").insert({
        currency_code: currencyCode,
        display_precision: await getCurrencyMeta(client, currencyCode).then(
          (meta) => meta.minorUnitExponent,
        ),
        is_reporting_currency: false,
        is_supplier_currency: false,
        is_market_currency: false,
        updated_by: auth.user.id,
      });
      if (insertError) throw new Error(insertError.message);
    }

    const { error: clearError } = await client
      .from("currency_metadata")
      .update({ is_reporting_currency: false, updated_by: auth.user.id })
      .eq("is_reporting_currency", true);
    if (clearError) throw new Error(clearError.message);

    const { error } = await client
      .from("currency_metadata")
      .update({ is_reporting_currency: true, updated_by: auth.user.id })
      .eq("currency_code", currencyCode);
    if (error) throw new Error(error.message);

    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "fx.reporting_currency_changed",
      entityType: "currency_metadata",
      entityId: currencyCode,
      beforeState: { reporting_currency: previous?.currency_code ?? null },
      afterState: { reporting_currency: currencyCode },
    });

    const margin = await runMarginProtectionCheck({
      client,
      actorId: auth.user.id,
      trigger: "Reporting currency change",
    });

    financeNotice(
      `Reporting currency set to ${currencyCode}. Historical price snapshots keep their stored reporting currency and rates.${
        margin.flagged > 0 ? ` ${margin.flagged} price(s) flagged for margin review.` : ""
      }`,
    );
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    if (error instanceof z.ZodError) {
      financeError(error.issues[0]?.message ?? "Invalid currency code.");
    }
    if (error instanceof Error) financeError(error.message);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Exchange rate snapshots
// ---------------------------------------------------------------------------

export async function recordExchangeRateSnapshotAction(formData: FormData): Promise<void> {
  const auth = await requireFinance();
  const client = createServiceClient();
  try {
    const base = currencyCodeSchema.parse(formText(formData, "baseCurrencyCode"));
    const quote = currencyCodeSchema.parse(formText(formData, "quoteCurrencyCode"));
    if (base === quote) throw new Error("Base and quote currencies must differ.");
    const rateRaw = formText(formData, "rate");
    try {
      parseDecimalRate(rateRaw);
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : "Invalid exchange rate.");
    }
    if (!/^\d{1,9}(?:\.\d{1,10})?$/.test(rateRaw)) {
      throw new Error("Exchange rate must be a positive decimal with at most 10 decimal places.");
    }
    const source = formText(formData, "source").slice(0, 120);
    if (source.length < 2) {
      throw new Error("Record the rate source (e.g. approved provider or manual reference).");
    }
    const effectiveRaw = formText(formData, "effectiveAt");
    let effectiveAt: string | null = null;
    if (effectiveRaw) {
      const parsed = new Date(effectiveRaw);
      if (Number.isNaN(parsed.getTime())) throw new Error("Invalid effective date/time.");
      effectiveAt = parsed.toISOString();
    }
    const notes = formText(formData, "notes").slice(0, 500);
    const isManualOverride = formData.get("isManualOverride") === "on";

    for (const code of [base, quote]) {
      const { data: currency } = await client
        .from("currencies")
        .select("code")
        .eq("code", code)
        .eq("is_active", true)
        .maybeSingle();
      if (!currency) throw new Error(`Currency ${code} is not active.`);
    }

    const { data: inserted, error } = await client
      .from("exchange_rates")
      .insert({
        base_currency_code: base,
        quote_currency_code: quote,
        rate: rateRaw,
        source: isManualOverride ? `${source} (manual override)` : source,
        effective_at: effectiveAt ?? new Date().toISOString(),
        created_by: auth.user.id,
      })
      .select("id, base_currency_code, quote_currency_code, rate, source, effective_at")
      .single();
    if (error || !inserted) throw new Error(error?.message ?? "Could not record exchange rate.");

    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "fx.exchange_rate_recorded",
      entityType: "exchange_rates",
      entityId: inserted.id,
      beforeState: null,
      afterState: {
        base_currency_code: base,
        quote_currency_code: quote,
        rate: String(inserted.rate),
        source: inserted.source,
        effective_at: inserted.effective_at,
        is_manual_override: isManualOverride,
        notes: notes || null,
      },
    });

    const margin = await runMarginProtectionCheck({
      client,
      actorId: auth.user.id,
      trigger: "Exchange rate snapshot",
    });

    financeNotice(
      `Rate ${base}/${quote} = ${rateRaw} recorded. Historical prices and orders were not overwritten.${
        margin.flagged > 0
          ? ` ${margin.flagged} price(s) dropped below margin thresholds and were flagged (${margin.alertsCreated} new alert(s)).`
          : " No margin alerts triggered."
      }`,
    );
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    if (error instanceof z.ZodError) {
      financeError(error.issues[0]?.message ?? "Invalid currency code.");
    }
    if (error instanceof Error) financeError(error.message);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Pricing rule versions
// ---------------------------------------------------------------------------

export async function createPricingRuleAction(formData: FormData): Promise<void> {
  const auth = await requireFinance();
  const client = createServiceClient();
  try {
    const name = formText(formData, "name");
    if (name.length < 2) throw new Error("Rule name is required.");
    const scopeRaw = formText(formData, "scope");
    if (!RULE_SCOPES.includes(scopeRaw as (typeof RULE_SCOPES)[number])) {
      throw new Error("Choose a valid pricing rule scope.");
    }
    const scope = scopeRaw as (typeof RULE_SCOPES)[number];

    let scopeRef: string | null = null;
    if (scope !== "global") {
      const ref = uuidSchema.safeParse(formText(formData, "scopeRef"));
      if (!ref.success) throw new Error("Choose the record this pricing rule applies to.");
      scopeRef = ref.data;
      const table =
        scope === "market"
          ? "markets"
          : scope === "category"
            ? "categories"
            : scope === "product"
              ? "products"
              : "product_variants";
      const { data: target } = await client
        .from(table)
        .select("id")
        .eq("id", scopeRef)
        .maybeSingle();
      if (!target) throw new Error(`The selected ${scope} record was not found.`);
    }

    const methodRaw = formText(formData, "method");
    if (!RULE_METHODS.includes(methodRaw as (typeof RULE_METHODS)[number])) {
      throw new Error("Choose a valid pricing method.");
    }
    const method = methodRaw as (typeof RULE_METHODS)[number];
    const reporting = await getReportingCurrency(client);

    let config: Record<string, unknown> = {};
    let ruleCurrencyCode: string | null = null;

    if (method === "percentage_markup" || method === "target_gross_margin") {
      const basisPoints = parseNonNegativeInt(
        formText(formData, "basisPoints"),
        "Basis points",
        method === "target_gross_margin" ? 1 : 0,
        method === "target_gross_margin" ? 9999 : 100_000,
      );
      config = { basis_points: basisPoints };
    } else if (method === "fixed_fee" || method === "minimum_profit") {
      const moneyRaw = formText(formData, "moneyValue");
      if (!moneyRaw) {
        throw new Error(
          `Enter the ${method === "fixed_fee" ? "fixed fee" : "minimum profit"} in ${reporting.code} major units.`,
        );
      }
      const minor = decimalStringToMinor(moneyRaw, reporting.minorUnitExponent);
      if (minor <= BigInt(0)) throw new Error("Amount must be greater than zero.");
      config =
        method === "fixed_fee"
          ? { fixed_minor: minor.toString() }
          : { minimum_profit_minor: minor.toString() };
    } else {
      const currencyCode = currencyCodeSchema.parse(formText(formData, "ruleCurrencyCode"));
      const meta = await getCurrencyMeta(client, currencyCode);
      const moneyRaw = formText(formData, "moneyValue");
      if (!moneyRaw) throw new Error("Enter the manual override price.");
      const minor = decimalStringToMinor(moneyRaw, meta.minorUnitExponent);
      if (minor <= BigInt(0)) throw new Error("Manual override price must be greater than zero.");
      ruleCurrencyCode = currencyCode;
      config = { price_major: moneyRaw.replace(/,/g, "") };
    }

    const promotionalDiscountBasisPoints = parseNonNegativeInt(
      formText(formData, "promotionalDiscountBasisPoints") || "0",
      "Promotional discount basis points",
      0,
      9000,
    );
    const marginAlertThresholdBasisPoints = parseNonNegativeInt(
      formText(formData, "marginAlertThresholdBasisPoints") || "1500",
      "Margin alert threshold basis points",
      0,
      10000,
    );
    const minimumMarginRaw = formText(formData, "minimumMarginBasisPoints");
    const minimumMarginBasisPoints =
      minimumMarginRaw === ""
        ? null
        : parseNonNegativeInt(minimumMarginRaw, "Minimum margin basis points", 0, 10000);
    const notes = formText(formData, "notes").slice(0, 500);

    // Versioning: deactivate the previous active rule for this exact scope/ref.
    let previousQuery = client
      .from("pricing_rule_versions")
      .select("id, version, name, is_active")
      .eq("scope", scope)
      .eq("is_active", true);
    previousQuery = scopeRef
      ? previousQuery.eq("scope_ref", scopeRef)
      : previousQuery.is("scope_ref", null);
    const { data: previous } = await previousQuery.maybeSingle();

    if (previous) {
      const { error: deactivateError } = await client
        .from("pricing_rule_versions")
        .update({ is_active: false })
        .eq("id", previous.id);
      if (deactivateError) throw new Error(deactivateError.message);
    }

    const { data: inserted, error } = await client
      .from("pricing_rule_versions")
      .insert({
        name,
        scope,
        scope_ref: scopeRef,
        method,
        config: toJson(config),
        currency_code: ruleCurrencyCode,
        minimum_margin_basis_points: minimumMarginBasisPoints,
        margin_alert_threshold_basis_points: marginAlertThresholdBasisPoints,
        promotional_discount_basis_points: promotionalDiscountBasisPoints,
        is_active: true,
        notes: notes || null,
        created_by: auth.user.id,
      })
      .select("id, version")
      .single();
    if (error || !inserted) {
      if (previous) {
        await client
          .from("pricing_rule_versions")
          .update({ is_active: true })
          .eq("id", previous.id);
      }
      throw new Error(error?.message ?? "Could not create pricing rule version.");
    }

    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "pricing.rule_version_created",
      entityType: "pricing_rule_versions",
      entityId: inserted.id,
      beforeState: previous ?? null,
      afterState: {
        id: inserted.id,
        version: inserted.version,
        name,
        scope,
        scope_ref: scopeRef,
        method,
        config,
        currency_code: ruleCurrencyCode,
        minimum_margin_basis_points: minimumMarginBasisPoints,
        margin_alert_threshold_basis_points: marginAlertThresholdBasisPoints,
        promotional_discount_basis_points: promotionalDiscountBasisPoints,
      },
    });

    financeNotice(
      `Pricing rule version #${inserted.version} "${name}" created. Existing approved prices are unchanged until products are explicitly repriced and approved.`,
    );
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    if (error instanceof z.ZodError) {
      financeError(error.issues[0]?.message ?? "Invalid pricing rule input.");
    }
    if (error instanceof Error) financeError(error.message);
    throw error;
  }
}

export async function deactivatePricingRuleAction(formData: FormData): Promise<void> {
  const auth = await requireFinance();
  const client = createServiceClient();
  try {
    const ruleId = uuidSchema.parse(formText(formData, "ruleId"));
    const { data: rule } = await client
      .from("pricing_rule_versions")
      .select("id, name, version, is_active")
      .eq("id", ruleId)
      .maybeSingle();
    if (!rule) throw new Error("Pricing rule not found.");
    const { error } = await client
      .from("pricing_rule_versions")
      .update({ is_active: false })
      .eq("id", ruleId);
    if (error) throw new Error(error.message);
    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "pricing.rule_version_deactivated",
      entityType: "pricing_rule_versions",
      entityId: ruleId,
      beforeState: rule,
      afterState: { is_active: false },
    });
    financeNotice(`Pricing rule #${rule.version} "${rule.name}" deactivated.`);
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    if (error instanceof z.ZodError) {
      financeError(error.issues[0]?.message ?? "Invalid rule.");
    }
    if (error instanceof Error) financeError(error.message);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Pricing alerts
// ---------------------------------------------------------------------------

export async function updatePricingAlertAction(formData: FormData): Promise<void> {
  const auth = await requireFinance();
  const client = createServiceClient();
  try {
    const alertId = uuidSchema.parse(formText(formData, "alertId"));
    const action = formText(formData, "alertAction");
    if (!ALERT_ACTIONS.includes(action as (typeof ALERT_ACTIONS)[number])) {
      throw new Error("Choose a valid alert action.");
    }
    const note = formText(formData, "resolutionNote").slice(0, 500);
    if ((action === "resolved" || action === "dismissed") && note.length < 3) {
      throw new Error("Add a short resolution note.");
    }
    const { data: alert } = await client
      .from("pricing_alerts")
      .select("id, status, reason")
      .eq("id", alertId)
      .maybeSingle();
    if (!alert) throw new Error("Pricing alert not found.");
    const { error } = await client
      .from("pricing_alerts")
      .update({
        status: action as "acknowledged" | "resolved" | "dismissed",
        acknowledged_by: auth.user.id,
        acknowledged_at: new Date().toISOString(),
        resolution_note: note || null,
      })
      .eq("id", alertId);
    if (error) throw new Error(error.message);
    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: `pricing.alert_${action}`,
      entityType: "pricing_alerts",
      entityId: alertId,
      beforeState: { status: alert.status },
      afterState: { status: action, resolution_note: note || null },
    });
    financeNotice(`Pricing alert marked ${action}. Approved prices were not changed.`);
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    if (error instanceof z.ZodError) {
      financeError(error.issues[0]?.message ?? "Invalid alert.");
    }
    if (error instanceof Error) financeError(error.message);
    throw error;
  }
}
