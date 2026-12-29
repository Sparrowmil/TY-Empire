import "server-only";

import type { CurrencyMeta } from "@/lib/currency";
import type { ProductType } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import {
  getMarketPricesForVariants,
  getUnavailableProductIdsInMarket,
  resolveVariantPrice,
} from "@/lib/server/services/market-pricing";
import { getMarketContext, type MarketContext } from "@/lib/server/services/markets";

export type CategorySummary = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image_url: string | null;
  sort_order: number;
};

export type ProductCardData = {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  short_description: string | null;
  product_type: ProductType;
  is_featured: boolean;
  category: { name: string; slug: string } | null;
  primaryImage: { url: string; alt_text: string } | null;
  price: {
    amountMinor: number;
    compareAtMinor: number | null;
    currency: CurrencyMeta;
  } | null;
  hasActiveVariants: boolean;
};

export type ProductListFilters = {
  categorySlug?: string;
  productType?: ProductType;
  query?: string;
  sort?: "newest" | "price_asc" | "price_desc" | "featured";
  limit?: number;
};

export async function getActiveCategories(): Promise<CategorySummary[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("categories")
      .select("id, name, slug, description, image_url, sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (error || !data) {
      return [];
    }
    return data;
  } catch {
    return [];
  }
}

export async function getActiveCategoryBySlug(
  slug: string,
): Promise<CategorySummary | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("categories")
      .select("id, name, slug, description, image_url, sort_order")
      .eq("slug", slug)
      .eq("is_active", true)
      .maybeSingle();

    if (error || !data) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export async function getPublicProducts(
  filters: ProductListFilters & { market?: MarketContext } = {},
): Promise<ProductCardData[]> {
  try {
    const supabase = await createClient();
    const market = filters.market ?? (await getMarketContext());

    let categoryId: string | null = null;
    if (filters.categorySlug) {
      const cat = await getActiveCategoryBySlug(filters.categorySlug);
      if (!cat) return [];
      categoryId = cat.id;
    }

    let query = supabase
      .from("products")
      .select(
        "id, category_id, name, slug, brand, short_description, product_type, is_featured, created_at",
      )
      .eq("status", "active");

    if (categoryId) {
      query = query.eq("category_id", categoryId);
    }

    if (filters.productType) {
      query = query.eq("product_type", filters.productType);
    }

    if (filters.query && filters.query.trim().length > 0) {
      const term = filters.query.trim().replace(/[%_]/g, "");
      query = query.or(`name.ilike.%${term}%,brand.ilike.%${term}%,description.ilike.%${term}%`);
    }

    if (filters.sort === "featured") {
      query = query.order("is_featured", { ascending: false }).order("created_at", { ascending: false });
    } else {
      query = query.order("created_at", { ascending: false });
    }

    if (filters.limit) {
      query = query.limit(filters.limit);
    }

    const { data: products, error } = await query;
    if (error || !products || products.length === 0) {
      return [];
    }

    const productIds = products.map((p) => p.id);
    const categoryIds = Array.from(new Set(products.map((p) => p.category_id)));

    const [categoriesRes, imagesRes, variantsRes] = await Promise.all([
      supabase.from("categories").select("id, name, slug").in("id", categoryIds),
      supabase
        .from("product_images")
        .select("product_id, url, alt_text, is_primary, sort_order")
        .in("product_id", productIds)
        .order("is_primary", { ascending: false })
        .order("sort_order", { ascending: true }),
      supabase
        .from("product_variants")
        .select("id, product_id, unit_price_kobo, compare_at_price_kobo")
        .in("product_id", productIds)
        .eq("is_active", true),
    ]);

    const variantRows = variantsRes.data ?? [];
    const [marketPrices, unavailableProductIds] = await Promise.all([
      getMarketPricesForVariants({
        marketId: market.market.id,
        currencyCode: market.currency.code,
        variantIds: variantRows.map((v) => v.id),
      }),
      getUnavailableProductIdsInMarket(market.market.id, productIds),
    ]);

    const categoryMap = new Map(
      (categoriesRes.data ?? []).map((c) => [c.id, { name: c.name, slug: c.slug }]),
    );

    const imageMap = new Map<string, { url: string; alt_text: string }>();
    for (const img of imagesRes.data ?? []) {
      if (!imageMap.has(img.product_id)) {
        imageMap.set(img.product_id, { url: img.url, alt_text: img.alt_text });
      }
    }

    const variantStats = new Map<
      string,
      { minPrice: bigint | null; compareAt: bigint | null; count: number }
    >();
    for (const v of variantRows) {
      const resolved = resolveVariantPrice({
        marketPrice: marketPrices.get(v.id),
        legacyVariantPrice: {
          unitPriceKobo: v.unit_price_kobo,
          compareAtPriceKobo: v.compare_at_price_kobo,
        },
        baseCurrencyCode: market.market.baseCurrencyCode,
        selectedCurrencyCode: market.currency.code,
      });
      const prev = variantStats.get(v.product_id) ?? {
        minPrice: null,
        compareAt: null,
        count: 0,
      };
      prev.count += 1;
      if (resolved && (prev.minPrice === null || resolved.amountMinor < prev.minPrice)) {
        prev.minPrice = resolved.amountMinor;
        prev.compareAt = resolved.compareAtMinor;
      }
      variantStats.set(v.product_id, prev);
    }

    const cards: ProductCardData[] = products
      .filter((p) => !unavailableProductIds.has(p.id))
      .map((p) => {
        const stats = variantStats.get(p.id);
        return {
          id: p.id,
          name: p.name,
          slug: p.slug,
          brand: p.brand,
          short_description: p.short_description,
          product_type: p.product_type,
          is_featured: p.is_featured,
          category: categoryMap.get(p.category_id) ?? null,
          primaryImage: imageMap.get(p.id) ?? null,
          price:
            stats && stats.minPrice !== null
              ? {
                  amountMinor: Number(stats.minPrice),
                  compareAtMinor:
                    stats.compareAt !== null ? Number(stats.compareAt) : null,
                  currency: market.currency,
                }
              : null,
          hasActiveVariants: (stats?.count ?? 0) > 0,
        };
      });

    if (filters.sort === "price_asc") {
      cards.sort((a, b) => (a.price?.amountMinor ?? Number.MAX_SAFE_INTEGER) - (b.price?.amountMinor ?? Number.MAX_SAFE_INTEGER));
    } else if (filters.sort === "price_desc") {
      cards.sort((a, b) => (b.price?.amountMinor ?? -1) - (a.price?.amountMinor ?? -1));
    }

    return cards;
  } catch {
    return [];
  }
}

export async function getProductDetailBySlug(
  slug: string,
  marketOverride?: MarketContext,
) {
  try {
    const supabase = await createClient();
    const market = marketOverride ?? (await getMarketContext());
    const { data: product, error } = await supabase
      .from("products")
      .select("*")
      .eq("slug", slug)
      .eq("status", "active")
      .maybeSingle();

    if (error || !product) {
      return null;
    }

    const [categoryRes, imagesRes, variantsRes] = await Promise.all([
      supabase
        .from("categories")
        .select("id, name, slug")
        .eq("id", product.category_id)
        .maybeSingle(),
      supabase
        .from("product_images")
        .select("id, url, alt_text, is_primary, sort_order, variant_id")
        .eq("product_id", product.id)
        .order("is_primary", { ascending: false })
        .order("sort_order", { ascending: true }),
      supabase
        .from("product_variants")
        .select("id, sku, name, attributes, unit_price_kobo, compare_at_price_kobo, sort_order")
        .eq("product_id", product.id)
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
    ]);

    const variantRows = variantsRes.data ?? [];
    const [marketPrices, unavailableProductIds] = await Promise.all([
      getMarketPricesForVariants({
        marketId: market.market.id,
        currencyCode: market.currency.code,
        variantIds: variantRows.map((v) => v.id),
      }),
      getUnavailableProductIdsInMarket(market.market.id, [product.id]),
    ]);

    const variants = variantRows.map((v) => {
      const resolved = resolveVariantPrice({
        marketPrice: marketPrices.get(v.id),
        legacyVariantPrice: {
          unitPriceKobo: v.unit_price_kobo,
          compareAtPriceKobo: v.compare_at_price_kobo,
        },
        baseCurrencyCode: market.market.baseCurrencyCode,
        selectedCurrencyCode: market.currency.code,
      });
      return {
        ...v,
        price: resolved
          ? {
              amountMinor: Number(resolved.amountMinor),
              compareAtMinor:
                resolved.compareAtMinor !== null
                  ? Number(resolved.compareAtMinor)
                  : null,
            }
          : null,
      };
    });

    return {
      product,
      category: categoryRes.data ?? null,
      images: imagesRes.data ?? [],
      variants,
      currency: market.currency,
      market: { code: market.market.code, name: market.market.name },
      isAvailableInMarket: !unavailableProductIds.has(product.id),
    };
  } catch {
    return null;
  }
}
