import { SiteShell } from "@/components/site-shell";
import { ProductCard } from "@/components/storefront/product-card";
import { EmptyState } from "@/components/ui/empty-state";
import { getPublicProducts } from "@/lib/server/services/catalog";

export const instant = false;

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const query = q.trim();
  const products = query ? await getPublicProducts({ query }) : [];

  return (
    <SiteShell>
      <div className="mb-10">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
          Search
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
          Search the Catalogue
        </h1>
        <form method="GET" action="/search" className="mt-6 flex max-w-xl gap-3">
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Search beauty, fragrance, fashion, brands..."
            className="flex-1 border border-line bg-pure px-4 py-3 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
          <button
            type="submit"
            className="border border-charcoal bg-charcoal px-6 py-3 text-xs font-semibold tracking-[0.14em] text-pure uppercase hover:bg-charcoal/90"
          >
            Search
          </button>
        </form>
      </div>

      {!query ? (
        <p className="text-sm text-stone">
          Enter a product name, category, or brand to search active listings.
        </p>
      ) : products.length === 0 ? (
        <EmptyState
          eyebrow="No Results"
          title={`No products found for "${query}"`}
          description="Try another keyword or ask TY Empire to source this item internationally through our Import-for-Me service."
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
    </SiteShell>
  );
}
