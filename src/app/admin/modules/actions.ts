"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  MAX_CATALOG_CSV_BYTES,
  parseCatalogCsv,
  slugifyCatalogName,
} from "@/lib/catalog-csv";
import { nairaStringToKobo } from "@/lib/money";
import {
  AuthenticationError,
  AuthorizationError,
  requireUserRole,
} from "@/lib/server/auth";
import { createServiceClient } from "@/lib/supabase/admin";
import type {
  OrderStatus,
  ProductStatus,
  ProductType,
  QuotationStatus,
  ShipmentStatus,
  SourcingRequestStatus,
  UserRole,
} from "@/lib/supabase/database.types";

const CATALOG_ROLES: readonly UserRole[] = ["super_admin", "store_manager"];
const SOURCING_ROLES: readonly UserRole[] = ["super_admin", "sourcing_officer"];
const OPS_ROLES: readonly UserRole[] = ["super_admin", "store_manager", "sourcing_officer"];
const SUPER_ADMIN: readonly UserRole[] = ["super_admin"];

const PRODUCT_STATUSES: readonly ProductStatus[] = ["draft", "active", "archived"];
const PRODUCT_TYPES: readonly ProductType[] = ["ready_stock", "import_on_demand"];
const ORDER_STATUSES: readonly OrderStatus[] = [
  "pending_payment",
  "confirmed",
  "partially_paid",
  "processing",
  "partially_fulfilled",
  "shipped",
  "delivered",
  "completed",
  "cancelled",
  "refunded",
];
const SOURCING_STATUSES: readonly SourcingRequestStatus[] = [
  "submitted",
  "under_review",
  "researching",
  "quotation_ready",
  "awaiting_customer",
  "accepted",
  "rejected",
  "cancelled",
  "procurement",
  "in_transit",
  "delivered",
  "completed",
];
const QUOTATION_STATUSES: readonly QuotationStatus[] = [
  "draft",
  "sent",
  "accepted",
  "rejected",
  "expired",
  "superseded",
  "cancelled",
];
const SHIPMENT_STATUSES: readonly ShipmentStatus[] = [
  "preparing",
  "supplier_dispatched",
  "in_transit",
  "customs_processing",
  "arrived_nigeria",
  "out_for_delivery",
  "delivered",
  "delayed",
  "returned",
];

const uuidSchema = z.string().trim().uuid("Invalid identifier.");

function formText(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function formChecked(formData: FormData, key: string): boolean {
  return formData.get(key) === "on" || formData.get(key) === "true";
}

function dbErrorMessage(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  if (error.code === "23505") return "A record with those unique values already exists.";
  if (error.code === "23503") return "A referenced record does not exist.";
  return error.message || fallback;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

type Fail = (message: string) => never;

function redirectWithError(basePath: string, message: string): never {
  redirect(`${basePath}?error=${encodeURIComponent(message)}`);
}

function parseKobo(raw: string, fieldLabel: string, fail: Fail): bigint {
  const cleaned = raw.trim();
  if (!cleaned) fail(fieldLabel + " is required.");
  try {
    const value = nairaStringToKobo(cleaned);
    if (value < BigInt(0)) fail(fieldLabel + " cannot be negative.");
    return value;
  } catch {
    fail(fieldLabel + " must be a valid Naira amount.");
  }
}

function parseOptionalKobo(raw: string, fieldLabel: string, fail: Fail): bigint {
  if (!raw.trim()) return BigInt(0);
  return parseKobo(raw, fieldLabel, fail);
}

function finish(moduleSlug: string, message: string, id?: string): never {
  revalidatePath("/", "layout");
  revalidatePath(`/admin/modules/${moduleSlug}`);
  if (id) revalidatePath(`/admin/modules/${moduleSlug}/${id}`);
  if (moduleSlug === "products") {
    revalidatePath("/shop");
    revalidatePath("/");
  }
  if (moduleSlug === "categories") revalidatePath("/shop");
  const base = `/admin/modules/${moduleSlug}${id ? `/${id}` : ""}`;
  redirect(`${base}?notice=${encodeURIComponent(message)}`);
}

async function requireAdminRole(
  roles: readonly UserRole[],
  moduleSlug: string,
  id?: string,
): Promise<{ userId: string; role: UserRole; basePath: string }> {
  const basePath = `/admin/modules/${moduleSlug}${id ? `/${id}` : ""}`;
  try {
    const { user, role } = await requireUserRole(roles);
    return { userId: user.id, role, basePath };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      redirect(`/admin/login?next=${encodeURIComponent(basePath)}`);
    }
    if (error instanceof AuthorizationError) {
      redirectWithError(basePath, "Your role is not permitted to perform that action.");
    }
    throw error;
  }
}

function parseUuid(raw: string, base: string, label = "record"): string {
  const parsed = uuidSchema.safeParse(raw);
  if (!parsed.success) redirect(`${base}?error=${encodeURIComponent(`Invalid ${label}.`)}`);
  return parsed.data;
}

function parseDateTimeLocal(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

const categorySchema = z.object({
  name: z.string().trim().min(2, "Category name is too short.").max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must use lowercase letters, numbers and hyphens."),
  description: z.string().trim().max(500).optional(),
  imageUrl: z.string().trim().max(500).optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999),
});

export async function createCategoryAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(CATALOG_ROLES, "categories");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const name = formText(formData, "name");
  const parsed = categorySchema.safeParse({
    name,
    slug: formText(formData, "slug") || slugify(name),
    description: formText(formData, "description") || undefined,
    imageUrl: formText(formData, "imageUrl") || undefined,
    sortOrder: formText(formData, "sortOrder") || "0",
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Check category details.");

  const service = createServiceClient();
  const { error } = await service.from("categories").insert({
    name: parsed.data.name,
    slug: parsed.data.slug,
    description: parsed.data.description || null,
    image_url: parsed.data.imageUrl || null,
    sort_order: parsed.data.sortOrder,
    is_active: formData.get("isActive") !== "" ? formChecked(formData, "isActive") : true,
  });
  if (error) fail(dbErrorMessage(error, "Could not create category."));
  finish("categories", `Category "${parsed.data.name}" created.`);
}

export async function updateCategoryAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(CATALOG_ROLES, "categories");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const categoryId = parseUuid(formText(formData, "categoryId"), `${basePath}`, "category");
  const name = formText(formData, "name");
  const parsed = categorySchema.safeParse({
    name,
    slug: formText(formData, "slug") || slugify(name),
    description: formText(formData, "description") || undefined,
    imageUrl: formText(formData, "imageUrl") || undefined,
    sortOrder: formText(formData, "sortOrder") || "0",
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Check category details.");

  const service = createServiceClient();
  const { error } = await service
    .from("categories")
    .update({
      name: parsed.data.name,
      slug: parsed.data.slug,
      description: parsed.data.description || null,
      image_url: parsed.data.imageUrl || null,
      sort_order: parsed.data.sortOrder,
      is_active: formChecked(formData, "isActive"),
    })
    .eq("id", categoryId);
  if (error) fail(dbErrorMessage(error, "Could not update category."));
  finish("categories", "Category updated.");
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

function normalizeImageUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith("/") || /^https?:\/\//i.test(value)) return value;
  return null;
}

export async function createProductAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(CATALOG_ROLES, "products");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const name = formText(formData, "name");
  const priceKobo = parseKobo(formText(formData, "priceNaira"), "Price", fail);
  if (priceKobo <= BigInt(0)) fail("Price must be greater than zero.");
  const compareRaw = formText(formData, "compareAtNaira");
  const compareKobo = compareRaw ? parseKobo(compareRaw, "Compare-at price", fail) : BigInt(0);

  const categoryId = parseUuid(formText(formData, "categoryId"), basePath, "category");
  const productType = formText(formData, "productType") as ProductType;
  const status = (formText(formData, "status") || "draft") as ProductStatus;
  if (!PRODUCT_TYPES.includes(productType)) fail("Choose a valid product type.");
  if (!PRODUCT_STATUSES.includes(status)) fail("Choose a valid status.");

  const slug = slugify(formText(formData, "slug") || name);
  if (!slug) fail("Enter a valid product name or slug.");

  const stockRaw = formText(formData, "stockQuantity");
  let stockQuantity = 0;
  if (stockRaw) {
    if (!/^\d+$/.test(stockRaw)) fail("Opening stock must be a whole number.");
    stockQuantity = Number(stockRaw);
    if (!Number.isSafeInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 1_000_000) {
      fail("Opening stock is out of range.");
    }
  }

  const service = createServiceClient();
  const { data: product, error } = await service
    .from("products")
    .insert({
      category_id: categoryId,
      name,
      slug,
      brand: formText(formData, "brand") || null,
      sku: formText(formData, "sku") || null,
      short_description: formText(formData, "shortDescription") || null,
      description: formText(formData, "description") || null,
      product_type: productType,
      status,
      currency_code: "NGN",
      is_featured: formChecked(formData, "isFeatured"),
      estimated_lead_days_min: productType === "import_on_demand" ? 10 : null,
      estimated_lead_days_max: productType === "import_on_demand" ? 21 : null,
    })
    .select("id")
    .single();
  if (error || !product) fail(dbErrorMessage(error, "Could not create product."));

  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const rawSku = formText(formData, "sku").toUpperCase();
  const variantSku = rawSku || `TY-${slug.toUpperCase().replace(/-/g, "").slice(0, 12)}-${suffix}`;
  if (!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(variantSku)) {
    await service.from("products").delete().eq("id", product.id);
    fail("SKU must use uppercase letters, numbers, dots, underscores or hyphens.");
  }
  if (compareKobo > BigInt(0) && compareKobo < priceKobo) {
    await service.from("products").delete().eq("id", product.id);
    fail("Compare-at price cannot be lower than the selling price.");
  }
  const { data: variant, error: variantError } = await service
    .from("product_variants")
    .insert({
      product_id: product.id,
      sku: variantSku,
      name: formText(formData, "variantName") || "Default",
      unit_price_kobo: Number(priceKobo),
      compare_at_price_kobo: compareKobo > BigInt(0) ? Number(compareKobo) : null,
      is_active: true,
    })
    .select("id")
    .single();
  if (variantError || !variant) {
    await service.from("products").delete().eq("id", product.id);
    fail(dbErrorMessage(variantError, "Could not create product variant."));
  }

  const imageUrl = normalizeImageUrl(formText(formData, "imageUrl"));
  if (imageUrl) {
    await service.from("product_images").insert({
      product_id: product.id,
      url: imageUrl,
      alt_text: formText(formData, "imageAlt") || name,
      is_primary: true,
      sort_order: 0,
    });
  }

  if (stockQuantity > 0) {
    const { error: stockError } = await service.from("inventory_movements").insert({
      variant_id: variant.id,
      movement_type: "receipt",
      quantity_delta: stockQuantity,
      reserved_delta: 0,
      reference_type: "product_creation",
      reference_id: product.id,
      note: "Opening stock recorded when product was created.",
      created_by: auth.userId,
    });
    if (stockError) {
      await service.from("products").delete().eq("id", product.id);
      fail(dbErrorMessage(stockError, "Could not record opening stock."));
    }
  }

  finish("products", `Product "${name}" created.`, product.id);
}

export async function importProductsCsvAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(CATALOG_ROLES, "products");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }

  const file = formData.get("csvFile");
  if (!(file instanceof File) || file.size === 0) fail("Choose a CSV file to import.");
  if (!/\.csv$/i.test(file.name)) fail("Upload a .csv file (use the template for the expected columns).");
  if (file.size > MAX_CATALOG_CSV_BYTES) {
    fail(`CSV files must be ${Math.floor(MAX_CATALOG_CSV_BYTES / 1024)} KB or smaller.`);
  }

  const parsed = parseCatalogCsv(await file.text());
  if (parsed.errors.length > 0) {
    const preview = parsed.errors.slice(0, 3).join(" ");
    const remaining = parsed.errors.length - 3;
    fail(`CSV check failed: ${preview}${remaining > 0 ? ` (+${remaining} more issue(s))` : ""}`);
  }

  const service = createServiceClient();
  const [{ data: categories, error: categoriesError }, { data: products }, { data: variants }] =
    await Promise.all([
      service.from("categories").select("id, name, slug"),
      service.from("products").select("slug"),
      service.from("product_variants").select("sku"),
    ]);
  if (categoriesError) fail(dbErrorMessage(categoriesError, "Could not load categories."));

  const categoryMap = new Map<string, string>();
  for (const category of categories ?? []) {
    categoryMap.set(category.slug.toLowerCase(), category.id);
    categoryMap.set(category.name.toLowerCase(), category.id);
    categoryMap.set(slugifyCatalogName(category.name), category.id);
  }

  const missingCategoryErrors: string[] = [];
  for (const row of parsed.rows) {
    const categoryKey = row.category.toLowerCase();
    if (!categoryMap.has(categoryKey) && !categoryMap.has(slugifyCatalogName(row.category))) {
      missingCategoryErrors.push(`Row ${row.rowNumber}: category "${row.category}" was not found.`);
    }
  }
  if (missingCategoryErrors.length > 0) {
    fail(
      `${missingCategoryErrors.slice(0, 2).join(" ")}${missingCategoryErrors.length > 2 ? ` (+${missingCategoryErrors.length - 2} more)` : ""}`,
    );
  }

  const existingSlugs = new Set((products ?? []).map((product) => product.slug));
  const existingSkus = new Set((variants ?? []).map((variant) => variant.sku.toUpperCase()));
  let imported = 0;
  let skipped = 0;
  const rowFailures: string[] = [];

  for (const row of parsed.rows) {
    if (existingSlugs.has(row.slug) || (row.sku && existingSkus.has(row.sku))) {
      skipped += 1;
      continue;
    }
    const categoryId =
      categoryMap.get(row.category.toLowerCase()) ?? categoryMap.get(slugifyCatalogName(row.category));
    if (!categoryId) {
      rowFailures.push(`Row ${row.rowNumber}: category "${row.category}" was not found.`);
      continue;
    }

    let variantSku = row.sku;
    if (!variantSku) {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
        const generated = `TY-${row.slug.toUpperCase().replace(/-/g, "").slice(0, 12)}-${suffix}`;
        if (!existingSkus.has(generated)) {
          variantSku = generated;
          break;
        }
      }
      if (!variantSku) {
        rowFailures.push(`Row ${row.rowNumber}: could not allocate a unique SKU.`);
        continue;
      }
    }

    const { data: product, error: productError } = await service
      .from("products")
      .insert({
        category_id: categoryId,
        name: row.name,
        slug: row.slug,
        brand: row.brand,
        sku: row.sku,
        short_description: row.shortDescription,
        description: row.description,
        product_type: row.productType,
        status: row.status,
        currency_code: "NGN",
        is_featured: row.isFeatured,
        estimated_lead_days_min: row.productType === "import_on_demand" ? 10 : null,
        estimated_lead_days_max: row.productType === "import_on_demand" ? 21 : null,
      })
      .select("id")
      .single();
    if (productError || !product) {
      rowFailures.push(
        `Row ${row.rowNumber} (${row.name}): ${dbErrorMessage(productError, "Could not create product.")}`,
      );
      continue;
    }

    const cleanup = async () => {
      await service.from("products").delete().eq("id", product.id);
    };

    const { data: variant, error: variantError } = await service
      .from("product_variants")
      .insert({
        product_id: product.id,
        sku: variantSku,
        name: row.variantName,
        unit_price_kobo: row.priceKobo,
        compare_at_price_kobo: row.compareAtKobo,
        weight_grams: row.weightGrams,
        is_active: true,
      })
      .select("id")
      .single();
    if (variantError || !variant) {
      await cleanup();
      rowFailures.push(
        `Row ${row.rowNumber} (${row.name}): ${dbErrorMessage(variantError, "Could not create variant.")}`,
      );
      continue;
    }

    if (row.imageUrl) {
      const { error: imageError } = await service.from("product_images").insert({
        product_id: product.id,
        url: row.imageUrl,
        alt_text: row.imageAlt,
        is_primary: true,
        sort_order: 0,
      });
      if (imageError) {
        await cleanup();
        rowFailures.push(
          `Row ${row.rowNumber} (${row.name}): ${dbErrorMessage(imageError, "Could not add image.")}`,
        );
        continue;
      }
    }

    if (row.stockQuantity > 0) {
      const { error: stockError } = await service.from("inventory_movements").insert({
        variant_id: variant.id,
        movement_type: "receipt",
        quantity_delta: row.stockQuantity,
        reserved_delta: 0,
        reference_type: "csv_import",
        reference_id: product.id,
        note: "Opening stock recorded from CSV product import.",
        created_by: auth.userId,
      });
      if (stockError) {
        await cleanup();
        rowFailures.push(
          `Row ${row.rowNumber} (${row.name}): ${dbErrorMessage(stockError, "Could not record opening stock.")}`,
        );
        continue;
      }
    }

    existingSlugs.add(row.slug);
    existingSkus.add(variantSku);
    imported += 1;
  }

  if (imported === 0 && rowFailures.length > 0) {
    fail(
      `CSV import failed. ${rowFailures.slice(0, 2).join(" ")}${rowFailures.length > 2 ? ` (+${rowFailures.length - 2} more)` : ""}`,
    );
  }

  const details = [
    `${imported} product(s) imported`,
    skipped > 0 ? `${skipped} duplicate(s) skipped` : "",
    rowFailures.length > 0
      ? `${rowFailures.length} row(s) failed (${rowFailures.slice(0, 2).join(" ")}${rowFailures.length > 2 ? " …" : ""})`
      : "",
  ]
    .filter(Boolean)
    .join(". ");
  finish("products", `${details}.`);
}

export async function updateProductAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(CATALOG_ROLES, "products");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const productId = parseUuid(formText(formData, "productId"), basePath, "product");
  const status = formText(formData, "status") as ProductStatus;
  if (!PRODUCT_STATUSES.includes(status)) fail("Choose a valid status.");
  const productType = formText(formData, "productType") as ProductType;
  if (!PRODUCT_TYPES.includes(productType)) fail("Choose a valid product type.");

  const nextName = formText(formData, "name");
  const nextSlug = slugify(formText(formData, "slug") || nextName);
  if (nextName.length < 2) fail("Product name is required.");
  if (!nextSlug) fail("Enter a valid product slug.");
  const service = createServiceClient();
  const { error } = await service
    .from("products")
    .update({
      name: nextName,
      slug: nextSlug,
      brand: formText(formData, "brand") || null,
      category_id: parseUuid(formText(formData, "categoryId"), basePath, "category"),
      product_type: productType,
      status,
      is_featured: formChecked(formData, "isFeatured"),
      short_description: formText(formData, "shortDescription") || null,
      description: formText(formData, "description") || null,
      estimated_lead_days_min: formText(formData, "leadDaysMin") ? Number(formText(formData, "leadDaysMin")) : null,
      estimated_lead_days_max: formText(formData, "leadDaysMax") ? Number(formText(formData, "leadDaysMax")) : null,
    })
    .eq("id", productId);
  if (error) fail(dbErrorMessage(error, "Could not update product."));
  finish("products", "Product updated.", productId);
}

export async function saveVariantAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(CATALOG_ROLES, "products");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const productId = parseUuid(formText(formData, "productId"), basePath, "product");
  const variantIdRaw = formText(formData, "variantId");
  const priceKobo = parseKobo(formText(formData, "priceNaira"), "Price", fail);
  if (priceKobo <= BigInt(0)) fail("Variant price must be greater than zero.");
  const compareRaw = formText(formData, "compareAtNaira");
  const compareKobo = compareRaw ? parseKobo(compareRaw, "Compare-at price", fail) : BigInt(0);
  const name = formText(formData, "name");
  const sku = formText(formData, "sku").toUpperCase();
  if (!name) fail("Variant name is required.");
  if (!sku) fail("Variant SKU is required.");
  if (!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(sku)) {
    fail("SKU must use uppercase letters, numbers, dots, underscores or hyphens.");
  }
  if (compareKobo > BigInt(0) && compareKobo < priceKobo) {
    fail("Compare-at price cannot be lower than the selling price.");
  }
  const weightRaw = formText(formData, "weightGrams");
  const weightGrams = weightRaw ? Number(weightRaw) : null;
  if (weightGrams !== null && (!Number.isInteger(weightGrams) || weightGrams < 0)) {
    fail("Weight must be a whole number of grams.");
  }

  const service = createServiceClient();
  if (variantIdRaw) {
    const variantId = parseUuid(variantIdRaw, basePath, "variant");
    const { error } = await service
      .from("product_variants")
      .update({
        name,
        sku,
        unit_price_kobo: Number(priceKobo),
        compare_at_price_kobo: compareKobo > BigInt(0) ? Number(compareKobo) : null,
        weight_grams: weightGrams,
        is_active: formChecked(formData, "isActive"),
      })
      .eq("id", variantId)
      .eq("product_id", productId);
    if (error) fail(dbErrorMessage(error, "Could not update variant."));
    finish("products", "Variant updated.", productId);
    return;
  }

  const { error } = await service.from("product_variants").insert({
    product_id: productId,
    sku,
    name,
    unit_price_kobo: Number(priceKobo),
    compare_at_price_kobo: compareKobo > BigInt(0) ? Number(compareKobo) : null,
    weight_grams: weightGrams,
    is_active: true,
  });
  if (error) fail(dbErrorMessage(error, "Could not add variant."));
  finish("products", "Variant added.", productId);
}

export async function saveProductImageAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(CATALOG_ROLES, "products");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const productId = parseUuid(formText(formData, "productId"), basePath, "product");
  const url = normalizeImageUrl(formText(formData, "url"));
  if (!url) fail("Image URL must start with https:// or /.");
  const isPrimary = formChecked(formData, "isPrimary");
  const service = createServiceClient();
  if (isPrimary) {
    await service.from("product_images").update({ is_primary: false }).eq("product_id", productId);
  }
  const { error } = await service.from("product_images").insert({
    product_id: productId,
    url,
    alt_text: formText(formData, "altText"),
    is_primary: isPrimary,
    sort_order: 0,
  });
  if (error) fail(dbErrorMessage(error, "Could not add image."));
  finish("products", "Product image added.", productId);
}

export async function deleteProductImageAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(CATALOG_ROLES, "products");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const productId = parseUuid(formText(formData, "productId"), basePath, "product");
  const imageId = parseUuid(formText(formData, "imageId"), basePath, "image");
  const service = createServiceClient();
  const { error } = await service
    .from("product_images")
    .delete()
    .eq("id", imageId)
    .eq("product_id", productId);
  if (error) fail(dbErrorMessage(error, "Could not remove image."));
  finish("products", "Product image removed.", productId);
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

const INVENTORY_MOVEMENT_TYPES = ["receipt", "adjustment", "damage", "return"] as const;

export async function adjustInventoryAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(CATALOG_ROLES, "inventory");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const variantId = parseUuid(formText(formData, "variantId"), basePath, "variant");
  const movementTypeRaw = formText(formData, "movementType");
  if (!INVENTORY_MOVEMENT_TYPES.includes(movementTypeRaw as (typeof INVENTORY_MOVEMENT_TYPES)[number])) {
    fail("Choose a valid movement type.");
  }
  const movementType = movementTypeRaw as (typeof INVENTORY_MOVEMENT_TYPES)[number];
  const deltaRaw = formText(formData, "quantityDelta");
  if (!/^-?\d+$/.test(deltaRaw)) fail("Enter a whole-number quantity change.");
  const delta = Number(deltaRaw);
  if (!Number.isSafeInteger(delta) || delta === 0) fail("Quantity change cannot be zero.");
  if (movementType === "receipt" && delta < 0) fail("Stock receipts must be positive.");
  if (movementType === "damage" && delta > 0) fail("Damage quantities must be negative.");

  const service = createServiceClient();
  const { data: inventory } = await service
    .from("inventory")
    .select("quantity_on_hand, reserved_quantity")
    .eq("variant_id", variantId)
    .maybeSingle();
  if (!inventory) fail("Inventory record not found for this variant.");
  const nextOnHand = inventory.quantity_on_hand + delta;
  if (nextOnHand < 0 || nextOnHand < inventory.reserved_quantity) {
    fail("Stock change would drop on-hand stock below zero or below reserved units.");
  }

  const { error } = await service.from("inventory_movements").insert({
    variant_id: variantId,
    movement_type: movementType,
    quantity_delta: delta,
    reserved_delta: 0,
    reference_type: "admin_adjustment",
    reference_id: variantId,
    note: formText(formData, "note") || null,
    created_by: auth.userId,
  });
  if (error) fail(dbErrorMessage(error, "Could not record inventory movement."));
  finish("inventory", `Recorded ${movementType} of ${delta > 0 ? "+" : ""}${delta} units.`);
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export async function updateOrderStatusAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(CATALOG_ROLES, "orders");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const orderId = parseUuid(formText(formData, "orderId"), basePath, "order");
  const status = formText(formData, "status") as OrderStatus;
  if (!ORDER_STATUSES.includes(status)) fail("Choose a valid order status.");
  const note = formText(formData, "note").slice(0, 500);
  const visible = formChecked(formData, "customerVisible");

  const service = createServiceClient();
  const { data: order } = await service
    .from("orders")
    .select("id, order_number, customer_id, status, payment_status")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) fail("Order not found.");

  const { error } = await service
    .from("orders")
    .update({ status })
    .eq("id", orderId);
  if (error) fail(dbErrorMessage(error, "Could not update order."));

  const description = `Order status updated to ${status.replaceAll("_", " ")}${note ? ` — ${note}` : ""}.`;
  await service.from("order_events").insert({
    order_id: orderId,
    event_type: "status_updated",
    description,
    is_customer_visible: visible,
    created_by: auth.userId,
  });

  if (visible) {
    await service.from("notifications").insert({
      user_id: order.customer_id,
      channel: "in_app",
      type: "order_status",
      title: `Order ${order.order_number} updated`,
      body: description,
      metadata: { order_id: orderId, status },
      idempotency_key: `order-status:${orderId}:${status}:${Date.now()}`,
    });
  }
  finish("orders", `Order ${order.order_number} status updated.`, orderId);
}

// ---------------------------------------------------------------------------
// Sourcing requests, quotations and supplier directory
// ---------------------------------------------------------------------------

export async function updateSourcingRequestAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(SOURCING_ROLES, "import-requests");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const requestId = parseUuid(formText(formData, "requestId"), basePath, "request");
  const status = formText(formData, "status") as SourcingRequestStatus;
  if (!SOURCING_STATUSES.includes(status)) fail("Choose a valid request status.");
  const note = formText(formData, "note").slice(0, 1000);
  const visible = formChecked(formData, "customerVisible");
  const assignment = formText(formData, "assignment");

  const service = createServiceClient();
  const { data: request } = await service
    .from("sourcing_requests")
    .select("id, request_number, customer_id, status, assigned_to")
    .eq("id", requestId)
    .maybeSingle();
  if (!request) fail("Sourcing request not found.");
  if (request.status === status && !note) fail("Change status or add a note before saving.");

  const update: { status: SourcingRequestStatus; assigned_to?: string | null } = { status };
  if (assignment === "me") update.assigned_to = auth.userId;
  if (assignment === "unassign") update.assigned_to = null;

  const { error } = await service
    .from("sourcing_requests")
    .update(update)
    .eq("id", requestId);
  if (error) fail(dbErrorMessage(error, "Could not update sourcing request."));

  await service.from("sourcing_request_events").insert({
    sourcing_request_id: requestId,
    from_status: request.status,
    to_status: status,
    note: note || null,
    is_customer_visible: visible,
    created_by: auth.userId,
  });

  if (visible) {
    await service.from("notifications").insert({
      user_id: request.customer_id,
      channel: "in_app",
      type: "sourcing_status",
      title: `Sourcing request ${request.request_number} updated`,
      body: note || `Your request is now ${status.replaceAll("_", " ")}.`,
      metadata: { sourcing_request_id: requestId, status },
      idempotency_key: `sourcing-status:${requestId}:${status}:${Date.now()}`,
    });
  }
  finish("import-requests", `Request ${request.request_number} updated.`, requestId);
}

export async function createQuotationAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(SOURCING_ROLES, "import-requests");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const requestId = parseUuid(formText(formData, "requestId"), basePath, "request");

  const service = createServiceClient();
  const { data: request } = await service
    .from("sourcing_requests")
    .select("id, request_number, customer_id, product_name, preferred_variant, quantity, status")
    .eq("id", requestId)
    .maybeSingle();
  if (!request) fail("Sourcing request not found.");

  const quantityRaw = formText(formData, "quantity");
  const quantity = Number(quantityRaw || request.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
    fail("Quotation quantity must be a positive whole number.");
  }
  const unitPriceKobo = parseKobo(formText(formData, "unitPriceNaira"), "Unit price", fail);
  if (unitPriceKobo <= BigInt(0)) fail("Unit price must be greater than zero.");
  const subtotalKobo = unitPriceKobo * BigInt(quantity);
  const shippingKobo = parseOptionalKobo(formText(formData, "shippingNaira"), "Shipping", fail);
  const insuranceKobo = parseOptionalKobo(formText(formData, "insuranceNaira"), "Insurance", fail);
  const dutiesKobo = parseOptionalKobo(formText(formData, "dutiesNaira"), "Duties & taxes", fail);
  const handlingKobo = parseOptionalKobo(formText(formData, "handlingNaira"), "Handling fee", fail);
  const serviceKobo = parseOptionalKobo(formText(formData, "serviceNaira"), "Service charge", fail);
  const localDeliveryKobo = parseOptionalKobo(formText(formData, "localDeliveryNaira"), "Local delivery", fail);
  const totalKobo =
    subtotalKobo + shippingKobo + insuranceKobo + dutiesKobo + handlingKobo + serviceKobo + localDeliveryKobo;
  if (totalKobo <= BigInt(0) || totalKobo > BigInt(Number.MAX_SAFE_INTEGER)) {
    fail("Quotation total is out of range.");
  }

  const depositPercentRaw = formText(formData, "depositPercent") || "100";
  const depositPercent = Number(depositPercentRaw);
  if (!Number.isFinite(depositPercent) || depositPercent < 0 || depositPercent > 100) {
    fail("Deposit percentage must be between 0 and 100.");
  }
  const depositBasisPoints = Math.round(depositPercent * 100);
  const depositRequiredKobo = (totalKobo * BigInt(depositBasisPoints) + BigInt(5000)) / BigInt(10000);

  const validUntil = parseDateTimeLocal(formText(formData, "validUntil"));
  if (!validUntil) fail("Enter a valid quotation expiry date and time.");
  if (new Date(validUntil).getTime() <= Date.now()) {
    fail("Quotation expiry must be in the future.");
  }

  const minDaysRaw = formText(formData, "estimatedMinDays");
  const maxDaysRaw = formText(formData, "estimatedMaxDays");
  const estimatedMinDays = minDaysRaw ? Number(minDaysRaw) : null;
  const estimatedMaxDays = maxDaysRaw ? Number(maxDaysRaw) : null;
  if (
    (estimatedMinDays !== null && (!Number.isInteger(estimatedMinDays) || estimatedMinDays < 0)) ||
    (estimatedMaxDays !== null && (!Number.isInteger(estimatedMaxDays) || estimatedMaxDays < 0)) ||
    (estimatedMinDays !== null && estimatedMaxDays !== null && estimatedMaxDays < estimatedMinDays)
  ) {
    fail("Estimated delivery days are invalid.");
  }

  const { data: existing } = await service
    .from("quotations")
    .select("version")
    .eq("sourcing_request_id", requestId)
    .order("version", { ascending: false })
    .limit(1);
  const nextVersion = (existing?.[0]?.version ?? 0) + 1;

  const sendNow = formChecked(formData, "sendNow");
  const { data: quotation, error } = await service
    .from("quotations")
    .insert({
      sourcing_request_id: requestId,
      customer_id: request.customer_id,
      version: nextVersion,
      status: sendNow ? "sent" : "draft",
      currency_code: "NGN",
      subtotal_kobo: Number(subtotalKobo),
      shipping_kobo: Number(shippingKobo),
      insurance_kobo: Number(insuranceKobo),
      duties_taxes_kobo: Number(dutiesKobo),
      handling_fee_kobo: Number(handlingKobo),
      service_charge_kobo: Number(serviceKobo),
      local_delivery_kobo: Number(localDeliveryKobo),
      total_kobo: Number(totalKobo),
      deposit_basis_points: depositBasisPoints,
      deposit_required_kobo: Number(depositRequiredKobo),
      estimated_delivery_min_days: estimatedMinDays,
      estimated_delivery_max_days: estimatedMaxDays,
      valid_until: validUntil,
      customer_notes: formText(formData, "customerNotes") || null,
      sent_at: sendNow ? new Date().toISOString() : null,
      created_by: auth.userId,
    })
    .select("id, quotation_number")
    .single();
  if (error || !quotation) fail(dbErrorMessage(error, "Could not create quotation."));

  const { error: itemError } = await service.from("quotation_items").insert({
    quotation_id: quotation.id,
    description: formText(formData, "itemDescription") || request.product_name,
    variant_notes: formText(formData, "variantNotes") || request.preferred_variant || null,
    quantity,
    unit_price_kobo: Number(unitPriceKobo),
    line_total_kobo: Number(subtotalKobo),
    sort_order: 0,
  });
  if (itemError) {
    await service.from("quotations").delete().eq("id", quotation.id);
    fail(dbErrorMessage(itemError, "Could not add quotation item."));
  }

  const internalCostRaw = formText(formData, "internalSupplierCostNaira");
  if (internalCostRaw) {
    const internalCost = parseKobo(internalCostRaw, "Internal supplier cost", fail);
    await service.from("quotation_internal_costs").insert({
      quotation_id: quotation.id,
      supplier_reference: formText(formData, "supplierReference") || null,
      foreign_currency_code: "NGN",
      supplier_cost_minor: Number(internalCost),
      exchange_rate_to_ngn: 1,
      supplier_cost_ngn_kobo: Number(internalCost),
      internal_notes: formText(formData, "internalNotes") || null,
    });
  }

  const nextRequestStatus = sendNow ? "awaiting_customer" : "quotation_ready";
  await service.from("sourcing_requests").update({ status: nextRequestStatus }).eq("id", requestId);
  await service.from("sourcing_request_events").insert({
    sourcing_request_id: requestId,
    from_status: request.status,
    to_status: nextRequestStatus,
    note: sendNow
      ? `Quotation ${quotation.quotation_number} sent to customer.`
      : `Quotation ${quotation.quotation_number} prepared as draft.`,
    is_customer_visible: sendNow,
    created_by: auth.userId,
  });
  if (sendNow) {
    await service.from("notifications").insert({
      user_id: request.customer_id,
      channel: "in_app",
      type: "quotation_sent",
      title: `Quotation ready for ${request.product_name}`,
      body: `Review quotation ${quotation.quotation_number} and accept or decline it from your account.`,
      metadata: { quotation_id: quotation.id, sourcing_request_id: requestId },
      idempotency_key: `quotation-sent:${quotation.id}`,
    });
  }

  finish(
    "import-requests",
    sendNow ? `Quotation ${quotation.quotation_number} created and sent.` : `Draft quotation ${quotation.quotation_number} created.`,
    requestId,
  );
}

export async function sendQuotationAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(SOURCING_ROLES, "quotations");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const quotationId = parseUuid(formText(formData, "quotationId"), basePath, "quotation");

  const service = createServiceClient();
  const { data: quotation } = await service
    .from("quotations")
    .select("id, quotation_number, sourcing_request_id, customer_id, status, valid_until")
    .eq("id", quotationId)
    .maybeSingle();
  if (!quotation) fail("Quotation not found.");
  if (quotation.status !== "draft") fail("Only draft quotations can be sent.");
  if (new Date(quotation.valid_until).getTime() <= Date.now()) {
    fail("This quotation has expired. Create a new version with a future expiry.");
  }

  const { data: request } = await service
    .from("sourcing_requests")
    .select("id, status, product_name")
    .eq("id", quotation.sourcing_request_id)
    .maybeSingle();

  const { error } = await service
    .from("quotations")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", quotationId);
  if (error) fail(dbErrorMessage(error, "Could not send quotation."));

  if (request) {
    await service.from("sourcing_requests").update({ status: "awaiting_customer" }).eq("id", request.id);
    await service.from("sourcing_request_events").insert({
      sourcing_request_id: request.id,
      from_status: request.status,
      to_status: "awaiting_customer",
      note: `Quotation ${quotation.quotation_number} sent to customer.`,
      is_customer_visible: true,
      created_by: auth.userId,
    });
    await service.from("notifications").insert({
      user_id: quotation.customer_id,
      channel: "in_app",
      type: "quotation_sent",
      title: `Quotation ready for ${request.product_name}`,
      body: `Review quotation ${quotation.quotation_number} and accept or decline it from your account.`,
      metadata: { quotation_id: quotation.id, sourcing_request_id: request.id },
      idempotency_key: `quotation-sent:${quotation.id}`,
    });
  }
  finish("quotations", `Quotation ${quotation.quotation_number} sent to customer.`, quotationId);
}

export async function updateQuotationStatusAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(SOURCING_ROLES, "quotations");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const quotationId = parseUuid(formText(formData, "quotationId"), basePath, "quotation");
  const status = formText(formData, "status") as QuotationStatus;
  if (!QUOTATION_STATUSES.includes(status)) fail("Choose a valid quotation status.");
  if (status === "accepted" || status === "rejected" || status === "expired") {
    fail("Customer decisions and expiry are recorded by the platform only.");
  }
  const service = createServiceClient();
  const { error } = await service.from("quotations").update({ status }).eq("id", quotationId);
  if (error) fail(dbErrorMessage(error, "Could not update quotation."));
  finish("quotations", "Quotation status updated.", quotationId);
}

export async function createSupplierAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(SOURCING_ROLES, "suppliers");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const name = formText(formData, "name");
  const countryCode = formText(formData, "countryCode").toUpperCase();
  if (name.length < 2) fail("Supplier name is required.");
  if (!/^[A-Z]{2}$/.test(countryCode)) fail("Use a 2-letter country code, e.g. US or CN.");
  const currencyCode = (formText(formData, "currencyCode") || "USD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currencyCode)) fail("Use a 3-letter currency code.");
  const leadRaw = formText(formData, "leadTimeDays");
  const leadTimeDays = leadRaw ? Number(leadRaw) : null;
  if (leadTimeDays !== null && (!Number.isInteger(leadTimeDays) || leadTimeDays < 0)) {
    fail("Lead time must be a whole number of days.");
  }
  const website = formText(formData, "websiteUrl");
  if (website && !/^https?:\/\//i.test(website)) fail("Website must start with https://");

  const service = createServiceClient();
  const { error } = await service.from("suppliers").insert({
    name,
    country_code: countryCode,
    contact_name: formText(formData, "contactName") || null,
    email: formText(formData, "email") || null,
    phone: formText(formData, "phone") || null,
    website_url: website || null,
    marketplace: formText(formData, "marketplace") || null,
    currency_code: currencyCode,
    lead_time_days: leadTimeDays,
    internal_notes: formText(formData, "internalNotes") || null,
    is_active: true,
  });
  if (error) fail(dbErrorMessage(error, "Could not create supplier."));
  finish("suppliers", `Supplier "${name}" added.`);
}

export async function createWarehouseAction(formData: FormData): Promise<void> {
  const { basePath } = await requireAdminRole(CATALOG_ROLES, "warehouses");
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const code = formText(formData, "code").toLowerCase();
  const name = formText(formData, "name");
  if (!/^[a-z0-9-]{2,20}$/.test(code)) fail("Warehouse code must be 2–20 lowercase letters, numbers or hyphens.");
  if (name.length < 2) fail("Warehouse name is required.");
  const marketId = parseUuid(formText(formData, "marketId"), basePath, "market");
  const countryCode = formText(formData, "countryCode").toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) fail("Use a 2-letter country code.");

  const service = createServiceClient();
  const { error } = await service.from("warehouses").insert({
    code,
    name,
    market_id: marketId,
    country_code: countryCode,
    city: formText(formData, "city"),
    address_line: formText(formData, "addressLine") || null,
    is_active: true,
  });
  if (error) fail(dbErrorMessage(error, "Could not create warehouse."));
  finish("warehouses", `Warehouse "${name}" added.`);
}

// ---------------------------------------------------------------------------
// Shipments
// ---------------------------------------------------------------------------

export async function createShipmentAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(OPS_ROLES, "shipments");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const orderIdRaw = formText(formData, "orderId");
  const requestIdRaw = formText(formData, "sourcingRequestId");
  const orderId = orderIdRaw ? uuidSchema.safeParse(orderIdRaw) : null;
  const requestId = requestIdRaw ? uuidSchema.safeParse(requestIdRaw) : null;
  if ((orderIdRaw && !orderId?.success) || (requestIdRaw && !requestId?.success)) {
    fail("Invalid order or sourcing request reference.");
  }
  if (!orderId && !requestId) fail("Link the shipment to an order or sourcing request.");

  const status = (formText(formData, "status") || "preparing") as ShipmentStatus;
  if (!SHIPMENT_STATUSES.includes(status)) fail("Choose a valid shipment status.");

  const service = createServiceClient();
  const { data: market } = await service
    .from("markets")
    .select("id")
    .eq("is_default", true)
    .maybeSingle();

  let customerId: string | null = null;
  let orderNumber: string | null = null;
  if (orderId?.success) {
    const { data: order } = await service
      .from("orders")
      .select("id, order_number, customer_id")
      .eq("id", orderId.data)
      .maybeSingle();
    if (!order) fail("Order not found.");
    customerId = order.customer_id;
    orderNumber = order.order_number;
  } else if (requestId?.success) {
    const { data: request } = await service
      .from("sourcing_requests")
      .select("id, customer_id")
      .eq("id", requestId.data)
      .maybeSingle();
    if (!request) fail("Sourcing request not found.");
    customerId = request.customer_id;
  }

  const { data: shipment, error } = await service
    .from("shipments")
    .insert({
      order_id: orderId?.success ? orderId.data : null,
      sourcing_request_id: requestId?.success ? requestId.data : null,
      carrier: formText(formData, "carrier") || null,
      shipping_method: formText(formData, "shippingMethod") || null,
      tracking_number: formText(formData, "trackingNumber") || null,
      origin_country: formText(formData, "originCountry") || null,
      destination_city: formText(formData, "destinationCity") || null,
      destination_country_code: (formText(formData, "destinationCountryCode") || "NG").toUpperCase(),
      status,
      estimated_arrival_at: parseDateTimeLocal(formText(formData, "estimatedArrivalAt")),
      internal_notes: formText(formData, "internalNotes") || null,
      market_id: market?.id ?? null,
    })
    .select("id, shipment_number")
    .single();
  if (error || !shipment) fail(dbErrorMessage(error, "Could not create shipment."));

  await service.from("shipment_events").insert({
    shipment_id: shipment.id,
    status,
    location: formText(formData, "originCountry") || null,
    description: "Shipment record created and being prepared for dispatch.",
    is_customer_visible: true,
    created_by: auth.userId,
  });

  if (orderId?.success && orderNumber) {
    await service.from("order_events").insert({
      order_id: orderId.data,
      event_type: "shipment_created",
      description: `Shipment ${shipment.shipment_number} created.`,
      is_customer_visible: true,
      created_by: auth.userId,
    });
  }
  if (customerId) {
    await service.from("notifications").insert({
      user_id: customerId,
      channel: "in_app",
      type: "shipment_created",
      title: `Shipment ${shipment.shipment_number} created`,
      body: "A shipment has been created for your order and will update as it moves.",
      metadata: { shipment_id: shipment.id },
      idempotency_key: `shipment-created:${shipment.id}`,
    });
  }
  finish("shipments", `Shipment ${shipment.shipment_number} created.`, shipment.id);
}

export async function updateShipmentAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(OPS_ROLES, "shipments");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const shipmentId = parseUuid(formText(formData, "shipmentId"), basePath, "shipment");
  const status = formText(formData, "status") as ShipmentStatus;
  if (!SHIPMENT_STATUSES.includes(status)) fail("Choose a valid shipment status.");
  const description = formText(formData, "description");
  if (description.length < 3) fail("Add a customer-facing tracking update.");
  const location = formText(formData, "location") || null;
  const visible = formChecked(formData, "customerVisible");

  const service = createServiceClient();
  const { data: shipment } = await service
    .from("shipments")
    .select("id, shipment_number, order_id, sourcing_request_id, status, dispatched_at, actual_arrival_at, delivered_at")
    .eq("id", shipmentId)
    .maybeSingle();
  if (!shipment) fail("Shipment not found.");

  const now = new Date().toISOString();
  const update: {
    status: ShipmentStatus;
    dispatched_at?: string;
    actual_arrival_at?: string;
    delivered_at?: string;
  } = { status };
  if (
    ["supplier_dispatched", "in_transit", "customs_processing", "arrived_nigeria", "out_for_delivery", "delivered"].includes(status) &&
    !shipment.dispatched_at
  ) {
    update.dispatched_at = now;
  }
  if (
    ["arrived_nigeria", "out_for_delivery", "delivered"].includes(status) &&
    !shipment.actual_arrival_at
  ) {
    update.actual_arrival_at = now;
  }
  if (status === "delivered" && !shipment.delivered_at) update.delivered_at = now;

  const { error } = await service.from("shipments").update(update).eq("id", shipmentId);
  if (error) fail(dbErrorMessage(error, "Could not update shipment."));

  await service.from("shipment_events").insert({
    shipment_id: shipmentId,
    status,
    location,
    description,
    is_customer_visible: visible,
    created_by: auth.userId,
  });

  let customerId: string | null = null;
  let orderNumber: string | null = null;
  if (shipment.order_id) {
    const { data: order } = await service
      .from("orders")
      .select("id, order_number, customer_id, status")
      .eq("id", shipment.order_id)
      .maybeSingle();
    if (order) {
      customerId = order.customer_id;
      orderNumber = order.order_number;
      const nextOrderStatus =
        status === "delivered"
          ? "delivered"
          : ["supplier_dispatched", "in_transit", "customs_processing", "arrived_nigeria", "out_for_delivery"].includes(status)
            ? "shipped"
            : null;
      if (nextOrderStatus && order.status !== nextOrderStatus) {
        await service.from("orders").update({ status: nextOrderStatus }).eq("id", order.id);
      }
      if (visible) {
        await service.from("order_events").insert({
          order_id: order.id,
          event_type: "shipment_update",
          description: `${shipment.shipment_number}: ${description}`,
          is_customer_visible: true,
          created_by: auth.userId,
        });
      }
    }
  } else if (shipment.sourcing_request_id) {
    const { data: request } = await service
      .from("sourcing_requests")
      .select("id, customer_id, status")
      .eq("id", shipment.sourcing_request_id)
      .maybeSingle();
    if (request) {
      customerId = request.customer_id;
      const nextRequestStatus =
        status === "delivered" ? "delivered" : ["in_transit", "customs_processing", "arrived_nigeria", "out_for_delivery"].includes(status) ? "in_transit" : null;
      if (nextRequestStatus && request.status !== nextRequestStatus) {
        await service.from("sourcing_requests").update({ status: nextRequestStatus }).eq("id", request.id);
        await service.from("sourcing_request_events").insert({
          sourcing_request_id: request.id,
          from_status: request.status,
          to_status: nextRequestStatus,
          note: `${shipment.shipment_number}: ${description}`,
          is_customer_visible: visible,
          created_by: auth.userId,
        });
      }
    }
  }

  if (customerId && visible) {
    await service.from("notifications").insert({
      user_id: customerId,
      channel: "in_app",
      type: "shipment_update",
      title: `Shipment ${shipment.shipment_number} update${orderNumber ? ` · Order ${orderNumber}` : ""}`,
      body: description,
      metadata: { shipment_id: shipmentId, status },
      idempotency_key: `shipment-event:${shipmentId}:${Date.now()}`,
    });
  }
  finish("shipments", `Shipment ${shipment.shipment_number} updated.`, shipmentId);
}

// ---------------------------------------------------------------------------
// Business settings
// ---------------------------------------------------------------------------

const contactSchema = z.object({
  email: z.string().trim().email("Enter a valid contact email."),
  phone: z.string().trim().min(7, "Enter a valid phone number.").max(40),
  whatsapp: z.string().trim().min(7, "Enter a valid WhatsApp number.").max(40),
  address: z.string().trim().min(2, "Enter a business address.").max(160),
  hours: z.string().trim().min(2, "Enter service hours.").max(160),
});

export async function updateBusinessContactAction(formData: FormData): Promise<void> {
  const auth = await requireAdminRole(SUPER_ADMIN, "settings");
  const basePath = auth.basePath;
  function fail(message: string): never {
    return redirectWithError(basePath, message);
  }
  const parsed = contactSchema.safeParse({
    email: formText(formData, "email"),
    phone: formText(formData, "phone"),
    whatsapp: formText(formData, "whatsapp"),
    address: formText(formData, "address"),
    hours: formText(formData, "hours"),
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Check contact details.");

  const service = createServiceClient();
  const { error } = await service.from("business_settings").upsert({
    key: "business.contact",
    value: parsed.data,
    description: "Customer service contact details.",
    is_public: true,
    updated_by: auth.userId,
    updated_at: new Date().toISOString(),
  });
  if (error) fail(dbErrorMessage(error, "Could not save contact settings."));
  revalidatePath("/contact");
  finish("settings", "Business contact settings updated.");
}
