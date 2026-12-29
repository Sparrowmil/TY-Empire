import { MessageCircle } from "lucide-react";
import { io } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProductCard } from "@/components/storefront/product-card";
import { ProductPurchasePanel } from "@/components/storefront/product-purchase-panel";
import { BRAND, whatsappLink } from "@/lib/constants";
import { getProductDetailBySlug, getPublicProducts } from "@/lib/server/services/catalog";

export const instant = false;

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  await io();
  const detail = await getProductDetailBySlug(slug);

  if (!detail) {
    notFound();
  }

  const { product, category, images, variants } = detail;
  const related = (
    await getPublicProducts({ categorySlug: category?.slug, limit: 5 })
  )
    .filter((item) => item.id !== product.id)
    .slice(0, 4);
  const inquiryLink = whatsappLink(
    `Hello TY Empire, I would like to enquire about ${product.name}${product.brand ? ` by ${product.brand}` : ""}.`,
  );

  return (
    <SiteShell>
      <nav aria-label="Breadcrumb" className="mb-8 text-xs text-stone">
        <Link href="/" className="hover:text-charcoal">Home</Link>
        <span className="mx-2">/</span>
        <Link href="/shop" className="hover:text-charcoal">Shop</Link>
        {category ? (
          <>
            <span className="mx-2">/</span>
            <Link href={`/shop/${category.slug}`} className="hover:text-charcoal">
              {category.name}
            </Link>
          </>
        ) : null}
        <span className="mx-2">/</span>
        <span className="text-charcoal">{product.name}</span>
      </nav>

      <div className="grid gap-12 lg:grid-cols-2">
        {/* Gallery */}
        <div className="space-y-4">
          <div className="aspect-[4/5] w-full overflow-hidden border border-line bg-pure">
            {images[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={images[0].url}
                alt={images[0].alt_text || product.name}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-ivory">
                <Image
                  src="/brand/mark.png"
                  alt=""
                  width={167}
                  height={153}
                  className="h-20 w-auto opacity-90"
                />
                <span className="mt-4 text-[11px] tracking-[0.2em] text-stone uppercase">
                  Photography Pending
                </span>
              </div>
            )}
          </div>
          {images.length > 1 ? (
            <div className="grid grid-cols-4 gap-3">
              {images.slice(1).map((img) => (
                <div key={img.id} className="aspect-square overflow-hidden border border-line bg-pure">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={img.alt_text || product.name}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Details */}
        <div className="space-y-7">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.2em] text-bronze uppercase">
              {product.brand || category?.name || "TY Empire"}
            </p>
            <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
              {product.name}
            </h1>
            {product.short_description ? (
              <p className="mt-3 text-sm leading-6 text-stone">
                {product.short_description}
              </p>
            ) : null}
          </div>

          <ProductPurchasePanel
            productType={product.product_type}
            variants={variants.map((variant) => ({
              id: variant.id,
              sku: variant.sku,
              name: variant.name,
              priceMinor: variant.price?.amountMinor ?? null,
              compareAtMinor: variant.price?.compareAtMinor ?? null,
            }))}
            currency={detail.currency}
            marketName={detail.market.name}
            isAvailableInMarket={detail.isAvailableInMarket}
            leadDaysMin={product.estimated_lead_days_min}
            leadDaysMax={product.estimated_lead_days_max}
          />

          <a
            href={inquiryLink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#1f7a54]/30 bg-[#1f7a54]/[0.06] px-6 py-3 text-xs font-semibold tracking-[0.12em] text-[#176042] uppercase transition-colors hover:bg-[#1f7a54]/[0.12]"
          >
            <MessageCircle className="h-4 w-4" strokeWidth={1.8} />
            Ask about this product on WhatsApp · {BRAND.phone}
          </a>

          {product.description ? (
            <div className="border-t border-line pt-6">
              <h2 className="text-[11px] font-semibold tracking-[0.18em] text-charcoal uppercase">
                Product Details
              </h2>
              <p className="mt-3 whitespace-pre-line text-sm leading-7 text-stone">
                {product.description}
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {related.length > 0 ? (
        <section className="mt-20 border-t border-line pt-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.2em] text-bronze uppercase">
                You may also like
              </p>
              <h2 className="mt-2 font-serif text-3xl text-charcoal">
                More from {category?.name ?? "TY Empire"}
              </h2>
            </div>
            {category ? (
              <Link href={`/shop/${category.slug}`} className="text-xs font-semibold tracking-[0.12em] text-bronze uppercase hover:text-charcoal">
                View category
              </Link>
            ) : null}
          </div>
          <div className="mt-7 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      ) : null}
    </SiteShell>
  );
}
