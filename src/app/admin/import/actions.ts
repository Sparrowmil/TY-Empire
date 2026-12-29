"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import {
  canonical1688OfferUrl,
  extract1688OfferId,
  MAX_1688_IMAGES,
  MAX_1688_VARIANTS,
  normalizeTmapiItemDetail,
  slugify1688Title,
  TmapiNormalizeError,
  type TmapiPreview,
} from "@/lib/1688";
import {
  calculateLandedNgn,
  isNonNegativeDecimalString,
  isPositiveDecimalString,
  MARGIN_PATTERN,
  MONEY_2DP_PATTERN,
  PricingInputError,
  WEIGHT_PATTERN,
} from "@/lib/1688-pricing";
import {
  AuthenticationError,
  AuthorizationError,
} from "@/lib/server/auth";
import { requireAdmin } from "@/lib/supabase/admin-guard";
import {
  downloadApprovedProductImages,
  ImageImportError,
  PRODUCT_MEDIA_BUCKET,
} from "@/lib/server/services/1688-media";
import {
  fetchTmapi1688ItemDetail,
  TmapiConfigError,
  TmapiError,
} from "@/lib/server/services/tmapi";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

export type PricingSnapshot = {
  fxRateCnyToNgn: string;
  freightPerKgNgn: string;
  marginMultiplier: string;
};

export type Preview1688Result =
  | {
      ok: true;
      preview: TmapiPreview;
      slugSuggestion: string;
      pricing: PricingSnapshot;
    }
  | { ok: false; error: string };

export type Preview1688State =
  | { status: "idle" }
  | {
      status: "success";
      preview: TmapiPreview;
      slugSuggestion: string;
      pricing: PricingSnapshot;
    }
  | { status: "error"; message: string };

export type Commit1688Result =
  | {
      ok: true;
      productId: string;
      slug: string;
      notice: string;
    }
  | { ok: false; error: string };

export type Commit1688State =
  | { status: "idle" }
  | { status: "success"; productId: string; slug: string; message: string }
  | { status: "error"; message: string };

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof AuthenticationError) {
    return "Your session has expired. Sign in again as an administrator.";
  }
  if (error instanceof AuthorizationError) {
    return error.message;
  }
  if (
    error instanceof TmapiError ||
    error instanceof TmapiConfigError ||
    error instanceof TmapiNormalizeError ||
    error instanceof ImageImportError ||
    error instanceof PricingInputError
  ) {
    return error.message;
  }
  return fallback;
}

async function loadPricingSnapshot(): Promise<PricingSnapshot> {
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("pricing_settings")
      .select("fx_rate_cny_to_ngn, freight_per_kg_ngn, default_margin_multiplier")
      .eq("id", 1)
      .maybeSingle();
    return {
      fxRateCnyToNgn: data ? String(data.fx_rate_cny_to_ngn) : "0",
      freightPerKgNgn: data ? String(data.freight_per_kg_ngn) : "0",
      marginMultiplier: data ? String(data.default_margin_multiplier) : "1",
    };
  } catch {
    return { fxRateCnyToNgn: "0", freightPerKgNgn: "0", marginMultiplier: "1" };
  }
}

export async function preview1688Offer(offerUrl: string): Promise<Preview1688Result> {
  try {
    await requireAdmin();
  } catch (error) {
    return { ok: false, error: errorMessage(error, "Administrator access is required.") };
  }

  const offerId = extract1688OfferId(offerUrl);
  if (!offerId) {
    return {
      ok: false,
      error:
        "Enter a valid 1688 product URL, for example https://detail.1688.com/offer/123456789012.html.",
    };
  }

  try {
    const rawPayload = await fetchTmapi1688ItemDetail(offerId);
    const preview = normalizeTmapiItemDetail(rawPayload, {
      offerId,
      sourceUrl: canonical1688OfferUrl(offerId),
    });
    const pricing = await loadPricingSnapshot();
    return {
      ok: true,
      preview,
      slugSuggestion: slugify1688Title(preview.title, offerId),
      pricing,
    };
  } catch (error) {
    return {
      ok: false,
      error: errorMessage(
        error,
        "We could not fetch this 1688 offer right now. Please try again.",
      ),
    };
  }
}

export async function preview1688OfferAction(
  _prev: Preview1688State,
  formData: FormData,
): Promise<Preview1688State> {
  const offerUrl = String(formData.get("offerUrl") ?? "");
  const result = await preview1688Offer(offerUrl);
  if (!result.ok) {
    return { status: "error", message: result.error };
  }
  return {
    status: "success",
    preview: result.preview,
    slugSuggestion: result.slugSuggestion,
    pricing: result.pricing,
  };
}

const moneyField = (label: string) =>
  z
    .string()
    .trim()
    .regex(MONEY_2DP_PATTERN, `${label} must be a number with up to 2 decimal places.`)
    .refine((value) => isNonNegativeDecimalString(value, MONEY_2DP_PATTERN), `${label} cannot be negative.`);

const variantSchema = z.object({
  label: z.string().trim().min(1, "Every variant needs an English label.").max(120),
  sku_chinese_label: z
    .string()
    .trim()
    .min(1, "Every variant needs the original Chinese SKU label.")
    .max(200),
  sku_id_1688: z.string().trim().max(80).optional().default(""),
  sku: z
    .string()
    .trim()
    .max(64)
    .refine(
      (value) => value === "" || /^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(value),
      "SKU must use uppercase letters, digits, dots, dashes or underscores.",
    )
    .optional()
    .default(""),
  cost_cny: moneyField("Supplier cost (CNY)"),
  domestic_cny: moneyField("Domestic China shipping (CNY)"),
  weight_kg: z
    .string()
    .trim()
    .regex(WEIGHT_PATTERN, "Weight must be in kg with up to 3 decimal places.")
    .refine((value) => isNonNegativeDecimalString(value, WEIGHT_PATTERN), "Weight cannot be negative."),
  moq: z.coerce.number().int().min(1, "MOQ must be at least 1.").max(999999),
  in_stock: z.boolean(),
});

const commit1688Schema = z
  .object({
    offerId: z.string().trim().regex(/^\d{6,18}$/, "Invalid 1688 offer ID."),
    sourceUrl: z.string().trim().max(500).optional().default(""),
    storeName: z.string().trim().max(160).optional().default(""),
    title: z.string().trim().min(2, "Product title is required.").max(200),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase letters, numbers and single dashes.")
      .max(80, "Slug must be 80 characters or fewer."),
    description: z.string().trim().max(4000).optional().default(""),
    categoryId: z.string().trim().uuid("Select a product category."),
    isPublished: z.boolean(),
    imageUrls: z.array(z.string().trim().url("Invalid image URL.")).max(MAX_1688_IMAGES),
    variants: z.array(variantSchema).min(1, "At least one variant is required.").max(MAX_1688_VARIANTS),
    fxRateCnyToNgn: z
      .string()
      .trim()
      .regex(MONEY_2DP_PATTERN, "FX rate must be a number with up to 2 decimal places.")
      .refine((value) => isPositiveDecimalString(value, MONEY_2DP_PATTERN), "FX rate must be greater than zero."),
    freightPerKgNgn: moneyField("Freight per kg (NGN)"),
    marginMultiplier: z
      .string()
      .trim()
      .regex(MARGIN_PATTERN, "Margin multiplier must have up to 2 decimal places.")
      .refine((value) => isPositiveDecimalString(value, MARGIN_PATTERN), "Margin multiplier must be greater than zero."),
  })
  .superRefine((value, ctx) => {
    value.variants.forEach((variant, index) => {
      try {
        const landed = calculateLandedNgn({
          costCny: variant.cost_cny,
          domesticCny: variant.domestic_cny,
          weightKg: variant.weight_kg,
          fxRateCnyToNgn: value.fxRateCnyToNgn,
          freightPerKgNgn: value.freightPerKgNgn,
          marginMultiplier: value.marginMultiplier,
        });
        if (!isPositiveDecimalString(landed.ngnRounded)) {
          ctx.addIssue({
            code: "custom",
            path: ["variants", index, "cost_cny"],
            message: `Variant ${index + 1} calculated NGN price must be greater than zero.`,
          });
        }
      } catch (error) {
        ctx.addIssue({
          code: "custom",
          path: ["variants", index],
          message: error instanceof Error ? error.message : "Invalid variant pricing.",
        });
      }
    });
  });

export type Commit1688Payload = z.input<typeof commit1688Schema>;

function mapDbError(error: { code?: string; message?: string } | null): string {
  if (!error) return "The database rejected the import.";
  if (error.code === "23505") {
    if (/slug/i.test(error.message ?? "")) {
      return "A product with this slug already exists. Choose a different slug.";
    }
    return "A product with one of these unique values already exists.";
  }
  if (error.code === "23503") {
    return "The selected category no longer exists. Refresh the page and try again.";
  }
  return error.message || "The database rejected the import.";
}

export async function commit1688Product(payload: unknown): Promise<Commit1688Result> {
  let adminUserId: string;
  try {
    const admin = await requireAdmin();
    adminUserId = admin.id;
  } catch (error) {
    return { ok: false, error: errorMessage(error, "Administrator access is required.") };
  }

  const parsed = commit1688Schema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please review the product details before importing.",
    };
  }
  const input = parsed.data;

  const supabase = await createClient();
  const productId = randomUUID();

  const service = createServiceClient();
  const { data: category } = await service
    .from("categories")
    .select("id")
    .eq("id", input.categoryId)
    .maybeSingle();
  if (!category) {
    return { ok: false, error: "The selected category no longer exists. Refresh and try again." };
  }
  const { data: existingSlug } = await service
    .from("products")
    .select("id")
    .eq("slug", input.slug)
    .maybeSingle();
  if (existingSlug) {
    return { ok: false, error: "A product with this slug already exists. Choose a different slug." };
  }

  let images;
  try {
    images = await downloadApprovedProductImages(input.imageUrls);
  } catch (error) {
    return {
      ok: false,
      error: errorMessage(error, "We could not download the selected product images."),
    };
  }

  const uploadedPaths: string[] = [];
  try {
    for (let index = 0; index < images.length; index += 1) {
      const image = images[index];
      const path = `${productId}/${String(index + 1).padStart(2, "0")}.${image.extension}`;
      const { error: uploadError } = await supabase.storage
        .from(PRODUCT_MEDIA_BUCKET)
        .upload(path, Buffer.from(image.bytes), {
          contentType: image.mimeType,
          upsert: false,
        });
      if (uploadError) {
        throw new ImageImportError(
          `We could not store a product image: ${uploadError.message}`,
        );
      }
      uploadedPaths.push(path);
    }

    const sourceUrlCandidate = input.sourceUrl.trim();
    const sourceUrl =
      extract1688OfferId(sourceUrlCandidate) === input.offerId
        ? sourceUrlCandidate
        : canonical1688OfferUrl(input.offerId);

    const { data: importedId, error: rpcError } = await supabase.rpc("import_1688_product", {
      p_product_id: productId,
      p_slug: input.slug,
      p_title: input.title,
      p_description: input.description || null,
      p_category_id: input.categoryId,
      p_image_paths: uploadedPaths,
      p_is_published: input.isPublished,
      p_offer_id: input.offerId,
      p_source_url: sourceUrl,
      p_store_name: input.storeName || null,
      p_fx_rate: input.fxRateCnyToNgn,
      p_freight_per_kg_ngn: input.freightPerKgNgn,
      p_margin_multiplier: input.marginMultiplier,
      p_variants: input.variants.map((variant) => ({
        label: variant.label,
        sku: variant.sku || undefined,
        sku_id_1688: variant.sku_id_1688 || undefined,
        sku_chinese_label: variant.sku_chinese_label,
        cost_cny: variant.cost_cny,
        domestic_cny: variant.domestic_cny,
        weight_kg: variant.weight_kg,
        moq: variant.moq,
        in_stock: variant.in_stock,
      })) as unknown as Json,
    });

    if (rpcError || !importedId) {
      throw new Error(mapDbError(rpcError));
    }

    await service.from("audit_logs").insert({
      actor_id: adminUserId,
      action: "catalog.1688_product_imported",
      entity_type: "products",
      entity_id: productId,
      after_state: {
        slug: input.slug,
        offer_id: input.offerId,
        variant_count: input.variants.length,
        image_count: uploadedPaths.length,
        is_published: input.isPublished,
      },
    });

    revalidateTag("products", { expire: 0 });
    revalidatePath("/shop");
    revalidatePath("/admin/import");
    revalidatePath("/admin/modules/products");
    revalidatePath(`/product/${input.slug}`);

    return {
      ok: true,
      productId,
      slug: input.slug,
      notice: `${input.title} imported (${input.variants.length} variant${
        input.variants.length === 1 ? "" : "s"
      }) as ${input.isPublished ? "published" : "draft"}.`,
    };
  } catch (error) {
    if (uploadedPaths.length > 0) {
      const { error: removeError } = await supabase.storage
        .from(PRODUCT_MEDIA_BUCKET)
        .remove(uploadedPaths);
      if (removeError) {
        console.error("Failed to clean up product-media objects after failed import:", removeError.message);
      }
    }
    if (error instanceof ImageImportError) {
      return { ok: false, error: error.message };
    }
    if (error instanceof Error) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "We could not import this 1688 product. Please try again." };
  }
}

export async function commit1688ProductAction(
  _prev: Commit1688State,
  formData: FormData,
): Promise<Commit1688State> {
  const raw = formData.get("payload");
  if (typeof raw !== "string" || !raw.trim()) {
    return { status: "error", message: "The import payload is missing. Preview the offer again." };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { status: "error", message: "The import payload was malformed. Preview the offer again." };
  }
  const result = await commit1688Product(payload);
  if (!result.ok) {
    return { status: "error", message: result.error };
  }
  return {
    status: "success",
    productId: result.productId,
    slug: result.slug,
    message: result.notice,
  };
}
