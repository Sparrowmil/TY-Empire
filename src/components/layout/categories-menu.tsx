import { ChevronDown, LayoutGrid } from "lucide-react";
import { io } from "next/cache";
import Link from "next/link";
import { CATALOGUE_CATEGORIES } from "@/lib/constants";
import { getActiveCategories } from "@/lib/server/services/catalog";

export function CategoriesMenuFallback() {
  return (
    <span className="inline-flex h-10 items-center gap-2 rounded-full bg-goldlight px-4 text-xs font-semibold text-onyx">
      <LayoutGrid className="h-4 w-4" />
      All Categories
    </span>
  );
}

export async function CategoriesMenu() {
  await io();
  const dbCategories = await getActiveCategories();
  const categories =
    dbCategories.length > 0
      ? dbCategories.map((c) => ({ name: c.name, slug: c.slug }))
      : CATALOGUE_CATEGORIES.map((c) => ({ name: c.name, slug: c.slug }));

  return (
    <details className="group relative">
      <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-2 rounded-full bg-goldlight px-4 text-xs font-semibold text-onyx transition-colors hover:bg-champagne [&::-webkit-details-marker]:hidden">
        <LayoutGrid className="h-4 w-4" />
        All Categories
        <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="absolute top-full left-0 z-50 mt-3 w-[min(88vw,580px)] rounded-2xl border border-line bg-warm p-3 shadow-2xl">
        <div className="grid grid-cols-2 gap-1">
          {categories.map((category) => (
            <Link
              key={category.slug}
              href={`/shop/${category.slug}`}
              className="rounded-lg px-3 py-2 text-xs font-medium text-charcoal transition-colors hover:bg-champagne/25 hover:text-bronze"
            >
              {category.name}
            </Link>
          ))}
        </div>
        <Link
          href="/shop"
          className="mt-2 block rounded-lg border-t border-line px-3 pt-3 pb-1 text-[11px] font-semibold tracking-[0.14em] text-bronze uppercase hover:text-charcoal"
        >
          View All Products
        </Link>
      </div>
    </details>
  );
}
