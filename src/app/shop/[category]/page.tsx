import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProductCard } from "@/components/storefront/product-card";
import { EmptyState } from "@/components/ui/empty-state";
import { CATALOGUE_CATEGORIES } from "@/lib/constants";
import {
  getActiveCategoryBySlug,
  getPublicProducts,
} from "@/lib/server/services/catalog";

export const instant = false;

type CategoryPageProps = {
  params: Promise<{ category: string }>;
};

export default async function CategoryPage({ params }: CategoryPageProps) {
  const { category: slug } = await params;
  const dbCategory = await getActiveCategoryBySlug(slug);
  const fallbackCategory = CATALOGUE_CATEGORIES.find((c) => c.slug === slug);

  if (!dbCategory && !fallbackCategory) {
    notFound();
  }

  const category = dbCategory ?? {
    name: fallbackCategory!.name,
    slug: fallbackCategory!.slug,
    description: fallbackCategory!.description,
  };

  const products = await getPublicProducts({ categorySlug: slug });

  return (
    <SiteShell>
      <nav aria-label="Breadcrumb" className="mb-6 text-xs text-stone">
        <Link href="/" className="hover:text-charcoal">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/shop" className="hover:text-charcoal">Shop</Link>
        <span className="mx-2">/</span>
        <span className="text-charcoal">{category.name}</span>
      </nav>

      <div className="mb-10 border-b border-line pb-8">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
          Department
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
          {category.name}
        </h1>
        {category.description ? (
          <p className="mt-3 max-w-2xl text-sm leading-6 text-stone">
            {category.description}
          </p>
        ) : null}
      </div>

      {products.length === 0 ? (
        <EmptyState
          eyebrow={category.name}
          title={`No ${category.name.toLowerCase()} items published yet`}
          description="We are adding verified stock to this department. Need a specific product from abroad? Send us the link or photo through Import for Me."
          actionLabel="Request an Import"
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
