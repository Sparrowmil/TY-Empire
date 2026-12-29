import { ShoppingBag } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import type { ProductCardData } from "@/lib/server/services/catalog";

export function ProductCard({ product }: { product: ProductCardData }) {
  const isImport = product.product_type === "import_on_demand";
  const price = product.price;
  const hasDiscount =
    price !== null &&
    price.compareAtMinor !== null &&
    price.compareAtMinor > price.amountMinor;

  return (
    <Link
      href={`/product/${product.slug}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-pure transition-all duration-200 hover:-translate-y-0.5 hover:border-champagne hover:shadow-[0_14px_36px_rgba(60,40,25,0.10)]"
    >
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-warm">
        {product.primaryImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.primaryImage.url}
            alt={product.primaryImage.alt_text || product.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#f8f1e7] to-[#eadbc7] p-6 text-center">
            <Image
              src="/brand/mark.png"
              alt=""
              width={167}
              height={153}
              className="h-14 w-auto opacity-90"
            />
            <span className="mt-3 text-[10px] tracking-[0.2em] text-stone uppercase">
              Image Coming Soon
            </span>
          </div>
        )}
        <div className="absolute top-3 left-3">
          <Badge variant={isImport ? "import" : "ready"}>
            {isImport ? "Import on Demand" : "Ready Stock"}
          </Badge>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <p className="text-[10px] font-semibold tracking-[0.16em] text-bronze uppercase">
          {product.brand || product.category?.name || "TY Curated"}
        </p>
        <h3 className="mt-1.5 font-serif text-xl leading-snug text-charcoal group-hover:text-bronze">
          {product.name}
        </h3>
        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          {price !== null ? (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-[15px] font-semibold text-charcoal">
                {formatMoney(BigInt(price.amountMinor), price.currency)}
              </span>
              {hasDiscount && price.compareAtMinor !== null ? (
                <span className="text-xs text-stone line-through">
                  {formatMoney(BigInt(price.compareAtMinor), price.currency)}
                </span>
              ) : null}
            </div>
          ) : (
            <span className="text-xs font-medium text-stone">
              Price on quotation
            </span>
          )}
          <span
            aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-champagne/35 text-espresso transition-colors group-hover:bg-goldlight"
          >
            <ShoppingBag className="h-4 w-4" strokeWidth={1.7} />
          </span>
        </div>
      </div>
    </Link>
  );
}
