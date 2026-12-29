import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { SiteShell } from "@/components/site-shell";
import { ProductCard } from "@/components/storefront/product-card";
import { EmptyState } from "@/components/ui/empty-state";
import { CATALOGUE_CATEGORIES } from "@/lib/constants";
import { getActiveCategories, getPublicProducts } from "@/lib/server/services/catalog";
import type { ProductType } from "@/lib/supabase/database.types";

export const instant = false;

type ShopPageProps = {
  searchParams: Promise<{
    q?: string;
    type?: string;
    sort?: string;
    category?: string;
  }>;
};

async function ShopContent({ searchParams }: ShopPageProps) {
  await io();
  const params = await searchParams;
  const productType: ProductType | undefined =
    params.type === "ready_stock" || params.type === "import_on_demand"
      ? params.type
      : undefined;
  const sort =
    params.sort === "price_asc" ||
    params.sort === "price_desc" ||
    params.sort === "featured"
      ? params.sort
      : "newest";

  const [dbCategories, products] = await Promise.all([
    getActiveCategories(),
    getPublicProducts({
      categorySlug: params.category,
      productType,
      query: params.q,
      sort,
    }),
  ]);

  const categories = dbCategories.length > 0 ? dbCategories : CATALOGUE_CATEGORIES;

  return (
    <div className="space-y-8">
      {/* Category Navigation Pills */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-6">
        <Link
          href="/shop"
          className={`border px-4 py-2 text-[11px] font-semibold tracking-[0.14em] uppercase transition-colors ${
            !params.category
              ? "border-charcoal bg-charcoal text-pure"
              : "border-line bg-pure text-charcoal hover:border-bronze"
          }`}
        >
          All
        </Link>
        {categories.map((cat) => (
          <Link
            key={cat.slug}
            href={`/shop/${cat.slug}`}
            className={`border px-4 py-2 text-[11px] font-semibold tracking-[0.14em] uppercase transition-colors ${
              params.category === cat.slug
                ? "border-charcoal bg-charcoal text-pure"
                : "border-line bg-pure text-charcoal hover:border-bronze"
            }`}
          >
            {cat.name}
          </Link>
        ))}
      </div>

      {/* Filters & Sort */}
      <form method="GET" action="/shop" className="grid gap-3 sm:grid-cols-[1fr_180px_180px_auto]">
        <input
          type="search"
          name="q"
          defaultValue={params.q ?? ""}
          placeholder="Search products, brands..."
          className="border border-line bg-pure px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
        />
        <select
          name="type"
          defaultValue={productType ?? ""}
          className="border border-line bg-pure px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
        >
          <option value="">All availability</option>
          <option value="ready_stock">Ready Stock</option>
          <option value="import_on_demand">Import on Demand</option>
        </select>
        <select
          name="sort"
          defaultValue={sort}
          className="border border-line bg-pure px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
        >
          <option value="newest">Newest</option>
          <option value="featured">Featured</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
        </select>
        <button
          type="submit"
          className="border border-charcoal bg-charcoal px-6 py-2.5 text-xs font-semibold tracking-[0.14em] text-pure uppercase hover:bg-charcoal/90"
        >
          Apply
        </button>
      </form>

      {products.length === 0 ? (
        <EmptyState
          eyebrow="No Products Yet"
          title="No matching items in the catalogue"
          description="Our team updates ready-stock inventory regularly. If you are looking for a specific item right now, submit an Import-for-Me request for a custom quotation."
          actionLabel="Import for Me"
          actionHref="/import-for-me"
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ShopPage(props: ShopPageProps) {
  return (
    <SiteShell>
      <div className="mb-10">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
          Catalogue
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
          Shop TY Empire
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-stone">
          Browse verified ready-stock items available in Nigeria and curated
          import-on-demand releases. All prices are displayed in Nigerian Naira (₦).
        </p>
      </div>

      <Suspense
        fallback={
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="aspect-[4/6] animate-pulse border border-line bg-pure" />
            ))}
          </div>
        }
      >
        <ShopContent searchParams={props.searchParams} />
      </Suspense>
    </SiteShell>
  );
}
