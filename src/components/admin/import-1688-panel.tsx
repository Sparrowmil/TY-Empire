"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type FormEvent } from "react";
import {
  commit1688Product,
  preview1688Offer,
  type PricingSnapshot,
} from "@/app/admin/import/actions";
import {
  AdminCard,
  AdminField,
  AdminNotice,
  adminButtonClass,
  adminGhostButtonClass,
  adminInputClass,
  adminLabelClass,
} from "@/components/admin/admin-ui";
import {
  MAX_1688_IMAGES,
  type TmapiPreview,
  type TmapiPreviewVariant,
} from "@/lib/1688";
import {
  calculateLandedNgn,
  formatNgnAmount,
  isPositiveDecimalString,
} from "@/lib/1688-pricing";

export type CategoryOption = {
  id: string;
  name: string;
};

type EditableVariant = TmapiPreviewVariant & {
  clientKey: string;
  sku: string;
};

type PreviewDraft = {
  offerId: string;
  sourceUrl: string;
  storeName: string;
  title: string;
  slug: string;
  description: string;
  categoryId: string;
  isPublished: boolean;
  warnings: string[];
  images: Array<{ url: string; selected: boolean }>;
  variants: EditableVariant[];
};

type CommitSuccess = {
  productId: string;
  slug: string;
  message: string;
  isPublished: boolean;
};

const inputClass = adminInputClass;
const labelClass = adminLabelClass;

function toDraft(
  preview: TmapiPreview,
  slugSuggestion: string,
  categories: CategoryOption[],
  currentCategoryId: string,
): PreviewDraft {
  return {
    offerId: preview.offerId,
    sourceUrl: preview.sourceUrl,
    storeName: preview.storeName,
    title: preview.title,
    slug: slugSuggestion,
    description: preview.description,
    categoryId: categories.some((category) => category.id === currentCategoryId)
      ? currentCategoryId
      : (categories[0]?.id ?? ""),
    isPublished: true,
    warnings: preview.warnings,
    images: preview.images.slice(0, MAX_1688_IMAGES).map((image) => ({
      url: image.url,
      selected: true,
    })),
    variants: preview.variants.map((variant, index) => ({
      ...variant,
      clientKey: `${variant.key}-${index}`,
      sku: "",
    })),
  };
}

function estimateForVariant(
  variant: EditableVariant,
  pricing: PricingSnapshot,
): { ngn: string | null; error: string | null } {
  try {
    const landed = calculateLandedNgn({
      costCny: variant.cost_cny,
      domesticCny: variant.domestic_cny,
      weightKg: variant.weight_kg,
      fxRateCnyToNgn: pricing.fxRateCnyToNgn,
      freightPerKgNgn: pricing.freightPerKgNgn,
      marginMultiplier: pricing.marginMultiplier,
    });
    if (!isPositiveDecimalString(landed.ngnRounded)) {
      return { ngn: null, error: "Calculated price must be greater than zero." };
    }
    return { ngn: formatNgnAmount(landed.ngnRounded), error: null };
  } catch (error) {
    return {
      ngn: null,
      error: error instanceof Error ? error.message : "Invalid pricing inputs.",
    };
  }
}

export function Import1688Panel({
  categories,
  initialPricing,
  tmapiConfigured,
}: {
  categories: CategoryOption[];
  initialPricing: PricingSnapshot;
  tmapiConfigured: boolean;
}) {
  const [offerUrl, setOfferUrl] = useState("");
  const [pricing, setPricing] = useState<PricingSnapshot>(initialPricing);
  const pricingTouched = useRef(false);
  const [draft, setDraft] = useState<PreviewDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewPending, startPreview] = useTransition();
  const [commitPending, startCommit] = useTransition();
  const [success, setSuccess] = useState<CommitSuccess | null>(null);

  function updatePricing(field: keyof PricingSnapshot, value: string) {
    pricingTouched.current = true;
    setPricing((prev) => ({ ...prev, [field]: value }));
  }

  function updateDraft<K extends keyof PreviewDraft>(field: K, value: PreviewDraft[K]) {
    setDraft((prev) => (prev ? { ...prev, [field]: value } : prev));
  }

  function updateVariant(index: number, patch: Partial<EditableVariant>) {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        variants: prev.variants.map((variant, variantIndex) =>
          variantIndex === index ? { ...variant, ...patch } : variant,
        ),
      };
    });
  }

  function removeVariant(index: number) {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        variants: prev.variants.filter((_, variantIndex) => variantIndex !== index),
      };
    });
  }

  function toggleImage(index: number) {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        images: prev.images.map((image, imageIndex) =>
          imageIndex === index ? { ...image, selected: !image.selected } : image,
        ),
      };
    });
  }

  function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    startPreview(async () => {
      const result = await preview1688Offer(offerUrl);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (!pricingTouched.current) {
        setPricing(result.pricing);
      }
      setDraft(
        toDraft(
          result.preview,
          result.slugSuggestion,
          categories,
          draft?.categoryId ?? "",
        ),
      );
    });
  }

  function handleCommit() {
    if (!draft) return;
    setError(null);
    setSuccess(null);

    const selectedImages = draft.images
      .filter((image) => image.selected)
      .map((image) => image.url);

    startCommit(async () => {
      const result = await commit1688Product({
        offerId: draft.offerId,
        sourceUrl: draft.sourceUrl,
        storeName: draft.storeName,
        title: draft.title,
        slug: draft.slug,
        description: draft.description,
        categoryId: draft.categoryId,
        isPublished: draft.isPublished,
        imageUrls: selectedImages,
        variants: draft.variants.map((variant) => ({
          label: variant.label,
          sku_chinese_label: variant.sku_chinese_label,
          sku_id_1688: variant.sku_id_1688,
          sku: variant.sku,
          cost_cny: variant.cost_cny,
          domestic_cny: variant.domestic_cny,
          weight_kg: variant.weight_kg,
          moq: variant.moq,
          in_stock: variant.in_stock,
        })),
        fxRateCnyToNgn: pricing.fxRateCnyToNgn,
        freightPerKgNgn: pricing.freightPerKgNgn,
        marginMultiplier: pricing.marginMultiplier,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSuccess({
        productId: result.productId,
        slug: result.slug,
        message: result.notice,
        isPublished: draft.isPublished,
      });
      setDraft(null);
    });
  }

  return (
    <div className="space-y-5">
      {!tmapiConfigured ? (
        <AdminNotice error="TMAPI_TOKEN is not configured on this server, so live 1688 previews will fail until it is set. No token value is ever shown in the browser." />
      ) : null}
      <AdminNotice notice={success?.message} error={error ?? undefined} />

      {success ? (
        <AdminCard title="Import complete">
          <div className="flex flex-wrap gap-2">
            {success.isPublished ? (
              <Link href={`/product/${success.slug}`} className={adminButtonClass} target="_blank">
                View storefront page
              </Link>
            ) : null}
            <Link
              href={`/admin/modules/products/${success.productId}`}
              className={adminGhostButtonClass}
            >
              Open admin product record
            </Link>
          </div>
        </AdminCard>
      ) : null}

      <AdminCard
        title="1. Fetch 1688 offer"
        description="Paste a 1688.com product URL. Supplier cost, Chinese SKU labels and weights are fetched server-side through TMAPI and are never exposed to customers."
      >
        <form onSubmit={handlePreview} className="space-y-4">
          <AdminField
            label="1688 product URL or offer ID"
            hint="Example: https://detail.1688.com/offer/123456789012.html"
          >
            <input
              name="offerUrl"
              value={offerUrl}
              onChange={(event) => setOfferUrl(event.target.value)}
              className={inputClass}
              placeholder="https://detail.1688.com/offer/..."
              autoComplete="off"
            />
          </AdminField>
          <div className="grid gap-4 sm:grid-cols-3">
            <AdminField label="FX rate (CNY → NGN)" hint="Naira per 1 CNY">
              <input
                inputMode="decimal"
                value={pricing.fxRateCnyToNgn}
                onChange={(event) => updatePricing("fxRateCnyToNgn", event.target.value)}
                className={inputClass}
              />
            </AdminField>
            <AdminField label="Freight per kg (NGN)">
              <input
                inputMode="decimal"
                value={pricing.freightPerKgNgn}
                onChange={(event) => updatePricing("freightPerKgNgn", event.target.value)}
                className={inputClass}
              />
            </AdminField>
            <AdminField label="Profit margin multiplier">
              <input
                inputMode="decimal"
                value={pricing.marginMultiplier}
                onChange={(event) => updatePricing("marginMultiplier", event.target.value)}
                className={inputClass}
              />
            </AdminField>
          </div>
          <p className="text-[10px] leading-4 text-pure/45">
            These pricing values apply to this import only. Update defaults in Pricing Settings to
            reuse them and recalculate published 1688 prices.
          </p>
          <button
            type="submit"
            disabled={previewPending || !offerUrl.trim()}
            className={adminButtonClass}
          >
            {previewPending ? "Fetching 1688 offer..." : "Fetch 1688 product"}
          </button>
        </form>
      </AdminCard>

      {draft ? (
        <>
          <AdminCard
            title="2. Review & translate storefront content"
            description="Chinese supplier data stays in the admin-only sourcing map. Translate the English title and variant labels before publishing."
          >
            <div className="space-y-4">
              {draft.warnings.length > 0 ? (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3">
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-amber-200 uppercase">
                    Preview warnings
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-100/90">
                    {draft.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2 text-[11px] text-pure/55">
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1">
                  Offer ID: {draft.offerId}
                </span>
                <span className="truncate rounded-full border border-white/10 bg-white/[0.04] px-3 py-1">
                  {draft.sourceUrl}
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <AdminField label="English product title">
                  <input
                    value={draft.title}
                    onChange={(event) => updateDraft("title", event.target.value)}
                    className={inputClass}
                    maxLength={200}
                  />
                </AdminField>
                <AdminField label="URL slug" hint="Lowercase letters, numbers and single dashes.">
                  <input
                    value={draft.slug}
                    onChange={(event) => updateDraft("slug", event.target.value)}
                    className={inputClass}
                    maxLength={80}
                  />
                </AdminField>
                <AdminField label="Category">
                  <select
                    value={draft.categoryId}
                    onChange={(event) => updateDraft("categoryId", event.target.value)}
                    className={inputClass}
                  >
                    {categories.length === 0 ? (
                      <option value="">No active categories</option>
                    ) : null}
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </AdminField>
                <AdminField label="Supplier store name (internal only)">
                  <input
                    value={draft.storeName}
                    onChange={(event) => updateDraft("storeName", event.target.value)}
                    className={inputClass}
                    maxLength={160}
                  />
                </AdminField>
              </div>

              <AdminField label="English description">
                <textarea
                  rows={4}
                  value={draft.description}
                  onChange={(event) => updateDraft("description", event.target.value)}
                  className={inputClass}
                  maxLength={4000}
                />
              </AdminField>

              <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-pure/80">
                <input
                  type="checkbox"
                  checked={draft.isPublished}
                  onChange={(event) => updateDraft("isPublished", event.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-goldlight"
                />
                <span>
                  Publish to the storefront immediately
                  <span className="mt-0.5 block text-[10px] text-pure/45">
                    Unchecked imports are saved as drafts and are not visible to customers.
                  </span>
                </span>
              </label>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className={labelClass}>
                    Product images ({draft.images.filter((image) => image.selected).length} of{" "}
                    {draft.images.length} selected)
                  </span>
                  {draft.images.length > 0 ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="text-[10px] font-semibold text-goldlight hover:underline"
                        onClick={() =>
                          updateDraft(
                            "images",
                            draft.images.map((image) => ({ ...image, selected: true })),
                          )
                        }
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        className="text-[10px] font-semibold text-pure/50 hover:underline"
                        onClick={() =>
                          updateDraft(
                            "images",
                            draft.images.map((image) => ({ ...image, selected: false })),
                          )
                        }
                      >
                        Clear
                      </button>
                    </div>
                  ) : null}
                </div>
                {draft.images.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-xs text-pure/50">
                    No product images were returned. The import can still proceed without
                    photos, or you can add them later.
                  </p>
                ) : (
                  <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {draft.images.map((image, index) => (
                      <label
                        key={image.url}
                        className={`block cursor-pointer overflow-hidden rounded-xl border ${
                          image.selected
                            ? "border-goldlight/70 bg-goldlight/[0.06]"
                            : "border-white/10 bg-white/[0.02] opacity-60"
                        }`}
                      >
                        <div className="aspect-square w-full overflow-hidden bg-black/30">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={image.url}
                            alt={`1688 product image ${index + 1}`}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        </div>
                        <span className="flex items-center gap-2 px-2 py-2 text-[10px] text-pure/70">
                          <input
                            type="checkbox"
                            checked={image.selected}
                            onChange={() => toggleImage(index)}
                            className="h-3.5 w-3.5 accent-goldlight"
                          />
                          Image {index + 1}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </AdminCard>

          <AdminCard
            title={`3. Variants & NGN pricing (${draft.variants.length})`}
            description="Customer-facing prices are calculated in integer kobo from cost, domestic shipping, weight, FX, freight and margin. Chinese labels are kept for manual supplier ordering only."
          >
            <div className="space-y-4">
              {draft.variants.length === 0 ? (
                <p className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs text-red-200">
                  At least one variant is required. Fetch the offer again to restore variants.
                </p>
              ) : null}

              {draft.variants.map((variant, index) => {
                const estimate = estimateForVariant(variant, pricing);
                return (
                  <div
                    key={variant.clientKey}
                    className="rounded-2xl border border-white/[0.08] bg-black/20 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-pure">
                          Variant {index + 1}
                          {variant.sku_id_1688 ? (
                            <span className="ml-2 text-[10px] font-normal text-pure/45">
                              1688 SKU ID: {variant.sku_id_1688}
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-1 break-words text-[11px] text-pure/55">
                          Supplier Chinese label:{" "}
                          <span className="text-champagne">{variant.sku_chinese_label}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeVariant(index)}
                        disabled={draft.variants.length <= 1}
                        className="rounded-full border border-white/15 px-3 py-1 text-[10px] text-pure/60 transition-colors hover:border-red-400/50 hover:text-red-300 disabled:opacity-40"
                      >
                        Remove
                      </button>
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <AdminField label="English variant label">
                        <input
                          value={variant.label}
                          onChange={(event) =>
                            updateVariant(index, { label: event.target.value })
                          }
                          className={inputClass}
                          maxLength={120}
                        />
                      </AdminField>
                      <AdminField label="SKU (optional)" hint="Blank auto-generates 1688-...">
                        <input
                          value={variant.sku}
                          onChange={(event) => updateVariant(index, { sku: event.target.value })}
                          className={inputClass}
                          maxLength={64}
                          placeholder="Auto"
                        />
                      </AdminField>
                      <AdminField label="Supplier cost (CNY)">
                        <input
                          inputMode="decimal"
                          value={variant.cost_cny}
                          onChange={(event) =>
                            updateVariant(index, { cost_cny: event.target.value })
                          }
                          className={inputClass}
                        />
                      </AdminField>
                      <AdminField label="Domestic China shipping (CNY)">
                        <input
                          inputMode="decimal"
                          value={variant.domestic_cny}
                          onChange={(event) =>
                            updateVariant(index, { domestic_cny: event.target.value })
                          }
                          className={inputClass}
                        />
                      </AdminField>
                      <AdminField label="Weight (kg)">
                        <input
                          inputMode="decimal"
                          value={variant.weight_kg}
                          onChange={(event) =>
                            updateVariant(index, { weight_kg: event.target.value })
                          }
                          className={inputClass}
                        />
                      </AdminField>
                      <AdminField label="MOQ">
                        <input
                          type="number"
                          min={1}
                          value={variant.moq}
                          onChange={(event) =>
                            updateVariant(index, {
                              moq: Math.max(1, Number(event.target.value) || 1),
                            })
                          }
                          className={inputClass}
                        />
                      </AdminField>
                      <label className="flex items-end gap-2 pb-2 text-xs text-pure/75">
                        <input
                          type="checkbox"
                          checked={variant.in_stock}
                          onChange={(event) =>
                            updateVariant(index, { in_stock: event.target.checked })
                          }
                          className="h-4 w-4 accent-goldlight"
                        />
                        Available to order
                      </label>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                      <span className="text-[10px] tracking-[0.12em] text-pure/45 uppercase">
                        Customer NGN price (rounded to nearest ₦100)
                      </span>
                      {estimate.error ? (
                        <span className="text-xs font-semibold text-red-300">
                          {estimate.error}
                        </span>
                      ) : (
                        <span className="text-sm font-semibold text-goldlight">
                          {estimate.ngn}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
                <p className="max-w-xl text-[10px] leading-4 text-pure/45">
                  Committing downloads the selected images server-side into the private local
                  product-media bucket, then atomically inserts the product, variants and
                  1688 sourcing map. Failures clean up any uploaded files.
                </p>
                <button
                  type="button"
                  onClick={handleCommit}
                  disabled={
                    commitPending ||
                    draft.variants.length === 0 ||
                    !draft.categoryId ||
                    draft.title.trim().length < 2 ||
                    !draft.slug.trim()
                  }
                  className={adminButtonClass}
                >
                  {commitPending
                    ? "Importing product..."
                    : draft.isPublished
                      ? "Import & publish product"
                      : "Import as draft"}
                </button>
              </div>
            </div>
          </AdminCard>
        </>
      ) : null}
    </div>
  );
}
