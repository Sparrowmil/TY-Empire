"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { decimalStringToMinor } from "@/lib/currency";
import {
  AuthenticationError,
  AuthorizationError,
  requireUserRole,
} from "@/lib/server/auth";
import { createServiceClient } from "@/lib/supabase/admin";
import {
  approveStagingSource,
  calculateStagingPricing,
  defaultSupplierCurrencyForProvider,
  getReportingCurrency,
  HubError,
  parseManualImageLines,
  parseManualVariantLines,
  parseSupplierProductUrl,
  PriceEngineError,
  publishStagingSource,
  runMarginProtectionCheck,
  runSupplierSyncCheck,
  toJson,
  writeAuditLog,
  type PricingComponentsInput,
  type SourceRow,
} from "@/lib/server/services/supplier-hub";
import { getSupplierProvider } from "@/lib/server/suppliers/connectors";
import type { ProductType, UserRole } from "@/lib/supabase/database.types";

const IMPORT_ROLES: readonly UserRole[] = [
  "super_admin",
  "store_manager",
  "sourcing_officer",
];

const uuidSchema = z.string().trim().uuid();
const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter ISO currency code.");

const IMAGE_RIGHTS_VALUES = [
  "supplier_authorized",
  "ty_owned",
  "pending_verification",
  "unknown",
] as const;
type ImageRightsBasis = (typeof IMAGE_RIGHTS_VALUES)[number];

function formText(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function discoveryError(message: string): never {
  redirect(`/admin/supplier-hub/discovery?error=${encodeURIComponent(message)}`);
}

function importsError(message: string): never {
  redirect(`/admin/supplier-hub/imports?error=${encodeURIComponent(message)}`);
}

function importNotice(id: string, message: string): never {
  revalidatePath("/admin/supplier-hub/discovery");
  revalidatePath("/admin/supplier-hub/imports");
  revalidatePath(`/admin/supplier-hub/imports/${id}`);
  redirect(`/admin/supplier-hub/imports/${id}?notice=${encodeURIComponent(message)}`);
}

function importError(id: string, message: string): never {
  redirect(`/admin/supplier-hub/imports/${id}?error=${encodeURIComponent(message)}`);
}

async function requireImportRole(redirectPath = "/admin/supplier-hub/discovery") {
  try {
    return await requireUserRole(IMPORT_ROLES);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      redirect(`/admin/login?next=${encodeURIComponent(redirectPath)}`);
    }
    if (error instanceof AuthorizationError) {
      redirect(
        `${redirectPath}?error=${encodeURIComponent(
          "Your role is not permitted to manage supplier imports.",
        )}`,
      );
    }
    throw error;
  }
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

async function loadSourceForAction(
  client: ReturnType<typeof createServiceClient>,
  formData: FormData,
): Promise<SourceRow> {
  const id = uuidSchema.safeParse(formText(formData, "sourceId"));
  if (!id.success) discoveryError("Invalid import record.");
  const { data, error } = await client
    .from("supplier_product_sources")
    .select("*")
    .eq("id", id.data)
    .maybeSingle();
  if (error || !data) discoveryError("Import record not found.");
  return data as SourceRow;
}

async function readMajorMinor(
  formData: FormData,
  key: string,
  exponent: number,
  label: string,
  required: boolean,
): Promise<bigint> {
  const raw = formText(formData, key);
  if (!raw) {
    if (required) throw new HubError(`${label} is required.`);
    return BigInt(0);
  }
  try {
    return decimalStringToMinor(raw, exponent);
  } catch (error) {
    throw new HubError(
      `${label}: ${error instanceof Error ? error.message : "invalid amount."}`,
    );
  }
}

function readBps(formData: FormData, key: string, label: string): number {
  const raw = formText(formData, key);
  if (!raw) return 0;
  if (!/^\d{1,5}$/.test(raw)) {
    throw new HubError(`${label} must be a whole number of basis points.`);
  }
  const value = Number(raw);
  if (value < 0 || value > 10000) {
    throw new HubError(`${label} must be between 0 and 10000 basis points (0–100%).`);
  }
  return value;
}

function readPositiveInt(
  formData: FormData,
  key: string,
  label: string,
  fallback?: number,
): number {
  const raw = formText(formData, key);
  if (!raw) {
    if (fallback !== undefined) return fallback;
    throw new HubError(`${label} is required.`);
  }
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
    throw new HubError(`${label} must be a positive whole number.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > 1_000_000_000) {
    throw new HubError(`${label} is too large.`);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Discovery / staging import
// ---------------------------------------------------------------------------

export async function stageImportAction(formData: FormData): Promise<void> {
  const auth = await requireImportRole();
  const client = createServiceClient();

  try {
    const providerKey = formText(formData, "providerKey").toLowerCase();
    const provider = getSupplierProvider(providerKey);
    if (!provider) throw new HubError("Choose a supported supplier marketplace.");

    const { data: integration } = await client
      .from("supplier_integrations")
      .select("provider_key")
      .eq("provider_key", providerKey)
      .maybeSingle();
    if (!integration) throw new HubError("That provider is not registered.");

    const sourceUrl = formText(formData, "sourceUrl");
    const parsedUrl = parseSupplierProductUrl(providerKey, sourceUrl);
    if (!parsedUrl.ok) throw new HubError(parsedUrl.error);
    const descriptor = parsedUrl.descriptor;

    const supplierCurrencyCode = currencyCodeSchema.parse(
      formText(formData, "supplierCurrencyCode") ||
        defaultSupplierCurrencyForProvider(providerKey),
    );
    const { data: currencyRow } = await client
      .from("currencies")
      .select("code, minor_unit_exponent")
      .eq("code", supplierCurrencyCode)
      .eq("is_active", true)
      .maybeSingle();
    if (!currencyRow) throw new HubError(`${supplierCurrencyCode} is not an active currency.`);

    const unitPriceMinor = await readMajorMinor(
      formData,
      "supplierUnitPrice",
      currencyRow.minor_unit_exponent,
      "Supplier unit price",
      true,
    );
    const moq = readPositiveInt(formData, "moq", "MOQ", 1);

    const originalNameRaw = formText(formData, "originalName");
    const originalName = (
      originalNameRaw || `Imported ${descriptor.marketplace} product ${descriptor.productId}`
    ).slice(0, 200);
    const originalDescription = formText(formData, "originalDescription").slice(0, 4000);
    const supplierStoreName = formText(formData, "supplierStoreName").slice(0, 160) || null;
    const imageRightsBasis = IMAGE_RIGHTS_VALUES.includes(
      formText(formData, "imageRightsBasis") as ImageRightsBasis,
    )
      ? (formText(formData, "imageRightsBasis") as ImageRightsBasis)
      : "pending_verification";
    const imageRightsNotes = formText(formData, "imageRightsNotes").slice(0, 500);

    const variantLines = parseManualVariantLines(
      formText(formData, "variants"),
      currencyRow.minor_unit_exponent,
      moq,
    );
    const variantsJson = variantLines.map((variant) => ({
      supplierSku: variant.supplierSku,
      name: variant.name,
      attributes: variant.attributes ?? {},
      supplierPriceMinor: (variant.priceMinor ?? unitPriceMinor).toString(),
      moq: variant.moq ?? moq,
    }));

    const images = parseManualImageLines(
      formText(formData, "imageUrls"),
      imageRightsBasis,
      imageRightsNotes,
    );

    let categoryId: string | null = null;
    const categoryRaw = formText(formData, "categoryId");
    if (categoryRaw) {
      const cat = uuidSchema.safeParse(categoryRaw);
      if (!cat.success) throw new HubError("Invalid category.");
      const { data: category } = await client
        .from("categories")
        .select("id")
        .eq("id", cat.data)
        .maybeSingle();
      if (!category) throw new HubError("Category not found.");
      categoryId = category.id;
    }

    let supplierId: string | null = null;
    const supplierRaw = formText(formData, "supplierId");
    if (supplierRaw) {
      const supplier = uuidSchema.safeParse(supplierRaw);
      if (!supplier.success) throw new HubError("Invalid supplier.");
      const { data: supplierRow } = await client
        .from("suppliers")
        .select("id")
        .eq("id", supplier.data)
        .maybeSingle();
      if (!supplierRow) throw new HubError("Supplier not found.");
      supplierId = supplierRow.id;
    }

    const productTypeRaw = formText(formData, "productType");
    const productType: ProductType =
      productTypeRaw === "ready_stock" ? "ready_stock" : "import_on_demand";
    const now = new Date().toISOString();

    // Duplicate prevention on source marketplace + supplier product identifier.
    const { data: existing } = await client
      .from("supplier_product_sources")
      .select("id")
      .eq("provider_key", providerKey)
      .eq("supplier_store_identifier", descriptor.storeIdentifier)
      .eq("supplier_product_id", descriptor.productId)
      .maybeSingle();
    if (existing) {
      const { data: dupJob } = await client
        .from("supplier_import_jobs")
        .insert({
          provider_key: providerKey,
          job_type: "url_import",
          status: "skipped_pending_approval",
          query: descriptor.canonicalUrl,
          input_payload: toJson({
            duplicate_of: existing.id,
            note: "Duplicate supplier product prevented.",
          }),
          result_count: 0,
          error_message: "Duplicate of an existing staged import.",
          started_at: now,
          completed_at: now,
          created_by: auth.user.id,
        })
        .select("id")
        .single();
      void dupJob;
      importNotice(
        existing.id,
        "This supplier product is already staged. Duplicate import prevented; opened the existing staging record.",
      );
    }

    const sourcePayload = {
      imported_via: "manual_url_staging_fallback",
      provider_api_status: "pending_approval",
      remote_fetch_performed: false,
      submitted_canonical_url: descriptor.canonicalUrl,
      provider_notes: provider.notes,
    };

    const { data: job, error: jobError } = await client
      .from("supplier_import_jobs")
      .insert({
        provider_key: providerKey,
        job_type: "url_import",
        status: "completed",
        query: descriptor.canonicalUrl,
        input_payload: toJson({
          provider_key: providerKey,
          product_id: descriptor.productId,
          store_identifier: descriptor.storeIdentifier,
          manual_staging: true,
        }),
        result_count: 1,
        started_at: now,
        completed_at: now,
        created_by: auth.user.id,
      })
      .select("id")
      .single();
    if (jobError || !job) throw new HubError(jobError?.message ?? "Could not record import job.");

    const { data: inserted, error: insertError } = await client
      .from("supplier_product_sources")
      .insert({
        provider_key: providerKey,
        source_marketplace: descriptor.marketplace,
        supplier_id: supplierId,
        supplier_store_identifier: descriptor.storeIdentifier,
        supplier_store_name: supplierStoreName,
        supplier_product_id: descriptor.productId,
        original_url: descriptor.canonicalUrl,
        original_name: originalName,
        original_description: originalDescription || null,
        images: toJson(images),
        variants: toJson(variantsJson),
        source_sku_refs: toJson(variantsJson.map((variant) => variant.supplierSku)),
        moq,
        supplier_currency_code: supplierCurrencyCode,
        supplier_unit_price_minor: Number(unitPriceMinor),
        supplier_price_tiers: toJson([]),
        price_retrieved_at: now,
        staging_status: "staged",
        product_status: "draft",
        category_id: categoryId,
        product_type: productType,
        image_rights_basis: imageRightsBasis,
        image_rights_notes: imageRightsNotes || null,
        source_payload: toJson(sourcePayload),
        import_job_id: job.id,
        created_by: auth.user.id,
      })
      .select("id")
      .single();

    if (insertError || !inserted) {
      await client
        .from("supplier_import_jobs")
        .update({ status: "failed", error_message: insertError?.message ?? "Insert failed." })
        .eq("id", job.id);
      if (insertError?.code === "23505") {
        const { data: raced } = await client
          .from("supplier_product_sources")
          .select("id")
          .eq("provider_key", providerKey)
          .eq("supplier_store_identifier", descriptor.storeIdentifier)
          .eq("supplier_product_id", descriptor.productId)
          .maybeSingle();
        if (raced) {
          importNotice(
            raced.id,
            "This supplier product is already staged. Duplicate import prevented.",
          );
        }
      }
      throw new HubError(insertError?.message ?? "Could not stage the import.");
    }

    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "global_hub.import_staged",
      entityType: "supplier_product_sources",
      entityId: inserted.id,
      afterState: {
        provider_key: providerKey,
        supplier_product_id: descriptor.productId,
        supplier_store_identifier: descriptor.storeIdentifier,
        supplier_currency_code: supplierCurrencyCode,
        moq,
        variants: variantsJson.length,
        images: images.length,
        staging_status: "staged",
      },
    });

    importNotice(
      inserted.id,
      "Import staged. No remote supplier API call was made and nothing was published.",
    );
  } catch (error) {
    if (error instanceof HubError || error instanceof z.ZodError || error instanceof PriceEngineError) {
      discoveryError(error instanceof z.ZodError ? (error.issues[0]?.message ?? "Invalid input.") : error.message);
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Staging review, supplier price observation, pricing, approval, publish
// ---------------------------------------------------------------------------

export async function saveStagingReviewAction(formData: FormData): Promise<void> {
  const auth = await requireImportRole("/admin/supplier-hub/imports");
  const client = createServiceClient();
  const source = await loadSourceForAction(client, formData);

  try {
    if (source.staging_status === "rejected" || source.staging_status === "archived") {
      throw new HubError("Rejected or archived imports cannot be edited.");
    }
    const translatedName = formText(formData, "translatedName").slice(0, 200);
    const editedDescription = formText(formData, "editedDescription").slice(0, 4000);
    const imageRightsBasisRaw = formText(formData, "imageRightsBasis");
    const imageRightsBasis = IMAGE_RIGHTS_VALUES.includes(imageRightsBasisRaw as ImageRightsBasis)
      ? (imageRightsBasisRaw as ImageRightsBasis)
      : source.image_rights_basis;
    const imageRightsNotes = formText(formData, "imageRightsNotes").slice(0, 500);
    const imageRightsChanged =
      imageRightsBasis !== source.image_rights_basis || imageRightsNotes !== (source.image_rights_notes ?? "");

    const images = parseManualImageLines(
      formText(formData, "imageUrls"),
      imageRightsBasis,
      imageRightsNotes,
    );

    let categoryId = source.category_id;
    const categoryRaw = formText(formData, "categoryId");
    if (categoryRaw) {
      const parsed = uuidSchema.safeParse(categoryRaw);
      if (!parsed.success) throw new HubError("Invalid category.");
      const { data: category } = await client
        .from("categories")
        .select("id")
        .eq("id", parsed.data)
        .maybeSingle();
      if (!category) throw new HubError("Category not found.");
      categoryId = category.id;
    } else {
      categoryId = null;
    }

    const productTypeRaw = formText(formData, "productType");
    const productType: ProductType =
      productTypeRaw === "ready_stock" ? "ready_stock" : "import_on_demand";

    const nextStatus =
      source.staging_status === "staged" ? "in_review" : source.staging_status;

    const { error } = await client
      .from("supplier_product_sources")
      .update({
        translated_name: translatedName || null,
        edited_description: editedDescription || null,
        images: toJson(images),
        category_id: categoryId,
        product_type: productType,
        image_rights_basis: imageRightsBasis,
        image_rights_notes: imageRightsNotes || null,
        staging_status: nextStatus,
      })
      .eq("id", source.id);
    if (error) throw new HubError(dbErrorMessage(error));

    if (source.imported_product_id) {
      const customerName = translatedName || source.original_name;
      const description =
        editedDescription || source.original_description || "";
      const { error: productError } = await client
        .from("products")
        .update({
          name: customerName,
          description,
          short_description: description.slice(0, 180),
          category_id: categoryId ?? undefined,
          product_type: productType,
        })
        .eq("id", source.imported_product_id);
      if (productError) {
        throw new HubError(
          `Staging saved, but the linked product could not be updated: ${productError.message}`,
        );
      }
    }

    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "global_hub.staging_review_saved",
      entityType: "supplier_product_sources",
      entityId: source.id,
      beforeState: {
        translated_name: source.translated_name,
        edited_description: source.edited_description,
        category_id: source.category_id,
        product_type: source.product_type,
        image_rights_basis: source.image_rights_basis,
        staging_status: source.staging_status,
      },
      afterState: {
        translated_name: translatedName || null,
        edited_description: editedDescription || null,
        category_id: categoryId,
        product_type: productType,
        image_rights_basis: imageRightsBasis,
        image_rights_changed: imageRightsChanged,
        images: images.length,
        staging_status: nextStatus,
      },
    });

    importNotice(
      source.id,
      source.imported_product_id
        ? "Review saved and linked product details updated. Approved retail prices were not changed."
        : "Review translation and customer-facing details saved.",
    );
  } catch (error) {
    if (error instanceof HubError) importError(source.id, error.message);
    throw error;
  }
}

export async function updateSupplierPriceAction(formData: FormData): Promise<void> {
  const auth = await requireImportRole("/admin/supplier-hub/imports");
  const client = createServiceClient();
  const source = await loadSourceForAction(client, formData);

  try {
    if (source.staging_status === "rejected" || source.staging_status === "archived") {
      throw new HubError("Rejected or archived imports cannot be updated.");
    }
    const { data: currencyRow } = await client
      .from("currencies")
      .select("minor_unit_exponent")
      .eq("code", source.supplier_currency_code)
      .maybeSingle();
    if (!currencyRow) throw new HubError("Supplier currency metadata is missing.");
    const newPriceMinor = await readMajorMinor(
      formData,
      "supplierUnitPrice",
      currencyRow.minor_unit_exponent,
      "Supplier unit price",
      true,
    );
    const newMoq = readPositiveInt(formData, "moq", "MOQ", source.moq);
    const now = new Date().toISOString();
    const oldPrice = BigInt(source.supplier_unit_price_minor);
    const changed = oldPrice !== newPriceMinor || source.moq !== newMoq;

    if (!changed) {
      importNotice(source.id, "Supplier price and MOQ are unchanged.");
    }

    await client.from("supplier_price_history").insert({
      product_source_id: source.id,
      supplier_sku: null,
      unit_price_minor: Number(newPriceMinor),
      currency_code: source.supplier_currency_code,
      moq: newMoq,
      is_available: true,
      source: "manual_observation",
      changed: true,
      observed_at: now,
      created_by: auth.user.id,
    });

    const { error } = await client
      .from("supplier_product_sources")
      .update({
        supplier_unit_price_minor: Number(newPriceMinor),
        moq: newMoq,
        price_retrieved_at: now,
      })
      .eq("id", source.id);
    if (error) throw new HubError(dbErrorMessage(error));

    // Existing approved market prices are intentionally left untouched.
    const marginResult = await runMarginProtectionCheck({
      client,
      actorId: auth.user.id,
      trigger: "Supplier price update",
      productSourceId: source.id,
    });

    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "global_hub.supplier_price_observed",
      entityType: "supplier_product_sources",
      entityId: source.id,
      beforeState: {
        supplier_unit_price_minor: source.supplier_unit_price_minor,
        moq: source.moq,
      },
      afterState: {
        supplier_unit_price_minor: Number(newPriceMinor),
        moq: newMoq,
        currency_code: source.supplier_currency_code,
        margin_flagged: marginResult.flagged,
        margin_alerts_created: marginResult.alertsCreated,
        approved_prices_changed: false,
      },
    });

    importNotice(
      source.id,
      `Supplier price observation recorded. Approved retail prices were not changed.${
        marginResult.flagged > 0
          ? ` ${marginResult.flagged} market price(s) flagged for review.`
          : ""
      } Recalculate and explicitly approve any price revision.`,
    );
  } catch (error) {
    if (error instanceof HubError) importError(source.id, error.message);
    throw error;
  }
}

export async function priceStagingAction(formData: FormData): Promise<void> {
  const auth = await requireImportRole("/admin/supplier-hub/imports");
  const client = createServiceClient();
  const source = await loadSourceForAction(client, formData);

  try {
    if (source.staging_status === "rejected" || source.staging_status === "archived") {
      throw new HubError("Rejected or archived imports cannot be priced.");
    }
    const marketCurrencyRaw = formText(formData, "marketCurrency");
    const [marketIdRaw, currencyRaw] = marketCurrencyRaw.split("|");
    const marketId = uuidSchema.safeParse(marketIdRaw ?? "");
    if (!marketId.success) throw new HubError("Choose a market and currency.");
    const currencyCode = currencyCodeSchema.parse(currencyRaw || "NGN");
    const ruleIdRaw = formText(formData, "ruleId");
    let ruleId: string | null = null;
    if (ruleIdRaw) {
      const rule = uuidSchema.safeParse(ruleIdRaw);
      if (!rule.success) throw new HubError("Invalid pricing rule.");
      ruleId = rule.data;
    }

    const reporting = await getReportingCurrency(client);
    const exp = reporting.minorUnitExponent;
    const quantity = readPositiveInt(formData, "quantity", "Quantity", source.moq);

    const components: PricingComponentsInput = {
      quantity,
      chinaDomesticShippingMinor: await readMajorMinor(formData, "chinaDomesticShipping", exp, "China domestic shipping", false),
      internationalFreightMinor: await readMajorMinor(formData, "internationalFreight", exp, "International freight", false),
      volumetricShippingMinor: await readMajorMinor(formData, "volumetricShipping", exp, "Volumetric shipping", false),
      insuranceMinor: await readMajorMinor(formData, "insuranceFixed", exp, "Insurance fixed amount", false),
      insuranceBasisPoints: readBps(formData, "insuranceBps", "Insurance basis points"),
      dutiesTaxesMinor: await readMajorMinor(formData, "dutiesFixed", exp, "Duties/taxes fixed amount", false),
      dutiesTaxesBasisPoints: readBps(formData, "dutiesBps", "Duties/taxes basis points"),
      clearingCostsMinor: await readMajorMinor(formData, "clearingCosts", exp, "Clearing costs", false),
      localLastMileMinor: await readMajorMinor(formData, "localLastMile", exp, "Local last-mile delivery", false),
      paymentProcessingFeeBasisPoints: readBps(formData, "paymentFeeBps", "Payment processing fee basis points"),
      paymentProcessingFixedMinor: await readMajorMinor(formData, "paymentFeeFixed", exp, "Payment processing fixed fee", false),
      serviceFeeBasisPoints: readBps(formData, "serviceFeeBps", "Service fee basis points"),
      serviceFeeFixedMinor: await readMajorMinor(formData, "serviceFeeFixed", exp, "Service fee fixed amount", false),
    };

    const preview = await calculateStagingPricing({
      client,
      source,
      marketId: marketId.data,
      currencyCode,
      ruleId,
      components,
      actorId: auth.user.id,
    });

    const warningCount = preview.variants.filter(
      (variant) => variant.belowMinimumMargin || variant.belowAlertThreshold,
    ).length;

    importNotice(
      source.id,
      `Pricing preview saved for ${preview.variants.length} variant(s) in ${preview.currencyCode}.${
        warningCount > 0
          ? ` ${warningCount} variant(s) are below margin thresholds and require explicit confirmation at approval.`
          : " Margins are within configured thresholds."
      }`,
    );
  } catch (error) {
    if (error instanceof HubError || error instanceof PriceEngineError || error instanceof z.ZodError) {
      importError(
        source.id,
        error instanceof z.ZodError
          ? (error.issues[0]?.message ?? "Invalid pricing input.")
          : error.message,
      );
    }
    throw error;
  }
}

export async function approveStagingAction(formData: FormData): Promise<void> {
  const auth = await requireImportRole("/admin/supplier-hub/imports");
  const client = createServiceClient();
  const source = await loadSourceForAction(client, formData);

  try {
    const result = await approveStagingSource({
      client,
      source,
      actorId: auth.user.id,
      confirmBelowThreshold: formData.get("confirmBelowThreshold") === "on",
      approvalNote: formText(formData, "approvalNote"),
    });
    revalidatePath("/admin/modules/products");
    importNotice(
      source.id,
      `Approved: ${result.variantsMapped} variant(s) and ${result.pricesWritten} market price record(s) saved.${
        result.status === "published"
          ? " Price revision approved explicitly against the already-published product."
          : " Draft product created with inactive market prices. It is not published until you explicitly publish it."
      }`,
    );
  } catch (error) {
    if (error instanceof HubError) importError(source.id, error.message);
    throw error;
  }
}

export async function publishStagingAction(formData: FormData): Promise<void> {
  const auth = await requireImportRole("/admin/supplier-hub/imports");
  const client = createServiceClient();
  const source = await loadSourceForAction(client, formData);

  try {
    const result = await publishStagingSource({
      client,
      source,
      actorId: auth.user.id,
    });
    revalidatePath("/");
    revalidatePath("/shop");
    revalidatePath("/admin/modules/products");
    importNotice(
      source.id,
      `Published to the selected market: ${result.pricesActivated} approved market price(s) activated.`,
    );
  } catch (error) {
    if (error instanceof HubError) importError(source.id, error.message);
    throw error;
  }
}

export async function rejectStagingAction(formData: FormData): Promise<void> {
  const auth = await requireImportRole("/admin/supplier-hub/imports");
  const client = createServiceClient();
  const source = await loadSourceForAction(client, formData);

  try {
    if (source.staging_status === "published") {
      throw new HubError("Published imports cannot be rejected here. Archive the product from Products.");
    }
    const reason = formText(formData, "reason").slice(0, 500);
    const { error } = await client
      .from("supplier_product_sources")
      .update({ staging_status: "rejected", product_status: "archived" })
      .eq("id", source.id);
    if (error) throw new HubError(dbErrorMessage(error));
    if (source.imported_product_id) {
      await client
        .from("products")
        .update({ status: "archived" })
        .eq("id", source.imported_product_id)
        .neq("status", "active");
    }
    await writeAuditLog(client, {
      actorId: auth.user.id,
      action: "global_hub.import_rejected",
      entityType: "supplier_product_sources",
      entityId: source.id,
      afterState: { staging_status: "rejected", reason: reason || null },
    });
    importNotice(source.id, "Import rejected. No customer-facing product was published.");
  } catch (error) {
    if (error instanceof HubError) importError(source.id, error.message);
    throw error;
  }
}

export async function syncProviderAction(formData: FormData): Promise<void> {
  const auth = await requireImportRole();
  const providerKey = formText(formData, "providerKey");
  const client = createServiceClient();
  try {
    const result = await runSupplierSyncCheck({
      client,
      providerKey,
      actorId: auth.user.id,
    });
    revalidatePath("/admin/supplier-hub/discovery");
    redirect(`/admin/supplier-hub/discovery?notice=${encodeURIComponent(result.message)}`);
  } catch (error) {
    if (error instanceof HubError) {
      importsError(error.message);
    }
    throw error;
  }
}
