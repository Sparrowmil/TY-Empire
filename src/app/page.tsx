import {
  ArrowRight,
  ChevronRight,
  Droplets,
  Flower2,
  Footprints,
  Glasses,
  Headphones,
  Heart,
  Home as HomeIcon,
  Package,
  PackageCheck,
  Plane,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  Sparkles,
  Truck,
  Wind,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Suspense, type ComponentType } from "react";
import { SiteShell } from "@/components/site-shell";
import { ProductCard } from "@/components/storefront/product-card";
import { EmptyState } from "@/components/ui/empty-state";
import { BRAND, CATALOGUE_CATEGORIES } from "@/lib/constants";
import { getActiveCategories, getPublicProducts } from "@/lib/server/services/catalog";

const categoryIcons: Record<string, ComponentType<{ className?: string; strokeWidth?: number }>> = {
  cosmetics: Sparkles,
  skincare: Droplets,
  haircare: Wind,
  fragrances: Flower2,
  fashion: Shirt,
  clothing: Shirt,
  footwear: Footprints,
  bags: ShoppingBag,
  accessories: Glasses,
  lifestyle: Heart,
  "home-and-living": HomeIcon,
  "general-merchandise": Package,
};

const trustItems = [
  { label: "Worldwide Sourcing", icon: Truck },
  { label: "Secure Payments", icon: ShieldCheck },
  { label: "Reliable Delivery", icon: PackageCheck },
  { label: "Dedicated Support", icon: Headphones },
];

async function FeaturedProductsSection() {
  const featured = await getPublicProducts({ sort: "featured", limit: 4 });
  const products =
    featured.length > 0 ? featured : await getPublicProducts({ sort: "newest", limit: 4 });

  if (products.length === 0) {
    return (
      <div className="rounded-3xl border border-line bg-pure p-4 sm:p-6">
        <EmptyState
          eyebrow="Catalogue Preparing"
          title="New arrivals are being curated"
          description="Products appear here automatically as soon as they are published in the TY Empire catalogue. Looking for a specific item today? Submit an Import-for-Me request."
          actionLabel="Request an Import"
          actionHref="/import-for-me"
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}

async function CategoryStrip() {
  const dbCategories = await getActiveCategories();
  const categories =
    dbCategories.length > 0
      ? dbCategories.map((c) => ({ name: c.name, slug: c.slug }))
      : CATALOGUE_CATEGORIES.map((c) => ({ name: c.name, slug: c.slug }));

  return (
    <div className="flex snap-x gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:grid sm:grid-cols-5 sm:overflow-visible lg:grid-cols-10">
      {categories.slice(0, 10).map((cat) => {
        const Icon = categoryIcons[cat.slug] ?? Sparkles;
        return (
          <Link
            key={cat.slug}
            href={`/shop/${cat.slug}`}
            className="group flex min-w-[100px] snap-start flex-col items-center justify-center gap-1.5 rounded-2xl bg-[#fbf6ef] px-2.5 py-3 text-center transition-all hover:-translate-y-0.5 hover:bg-champagne/25 sm:min-w-0"
          >
            <span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-champagne/70 to-[#f0dfc8] text-espresso shadow-sm transition-transform group-hover:scale-105">
              <Icon className="h-5 w-5" strokeWidth={1.6} />
            </span>
            <span className="flex items-center gap-0.5 text-[11px] font-semibold text-charcoal">
              {cat.name}
              <ChevronRight className="h-3 w-3 text-stone transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function CategoryStripFallback() {
  return (
    <div className="flex gap-2.5 overflow-hidden">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="h-[82px] min-w-[100px] flex-1 animate-pulse rounded-2xl bg-[#fbf6ef]" />
      ))}
    </div>
  );
}

export default function Home() {
  return (
    <SiteShell fullBleed>
      {/* Hero */}
      <section className="relative bg-onyx text-pure">
        <div className="relative overflow-hidden">
          <Image
            src="/images/hero-beauty.jpg"
            alt="Elegant beauty editorial featuring cosmetics, fragrance and a quilted handbag"
            fill
            priority
            sizes="100vw"
            className="object-cover object-[68%_center] sm:object-[62%_center]"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-onyx via-onyx/85 to-onyx/15 sm:via-onyx/70 sm:to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-onyx/70 via-transparent to-onyx/25 md:hidden" />

          <div className="relative mx-auto flex min-h-[540px] w-full max-w-[1400px] items-center px-5 pt-12 pb-28 sm:min-h-[590px] sm:px-6 sm:pt-16 sm:pb-32">
            <div className="max-w-[610px]">
              <h1 className="font-serif text-[46px] leading-[1.04] font-medium tracking-tight text-pure sm:text-6xl xl:text-[70px]">
                Your World of
                <span className="block text-goldlight italic">Beauty, Fashion &amp;</span>
                <span className="block text-goldlight italic">Lifestyle.</span>
              </h1>
              <p className="mt-5 max-w-[430px] text-sm leading-6 text-pure/85 sm:text-[15px] sm:leading-7">
                Premium cosmetics, skincare, haircare, fashion, accessories and more —
                local and international.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  href="/shop"
                  className="inline-flex items-center gap-2 rounded-full bg-goldlight px-7 py-3.5 text-sm font-semibold text-onyx shadow-lg shadow-black/20 transition-colors hover:bg-champagne"
                >
                  Shop Now
                  <ChevronRight className="h-4 w-4" strokeWidth={2.2} />
                </Link>
                <Link
                  href="/import-for-me"
                  className="inline-flex items-center gap-2 rounded-full border border-pure/50 px-7 py-3.5 text-sm font-semibold text-pure transition-colors hover:border-goldlight hover:text-goldlight"
                >
                  Import for Me
                  <Plane className="h-4 w-4" strokeWidth={1.8} />
                </Link>
              </div>

              <div className="mt-10 grid max-w-[520px] grid-cols-2 gap-x-4 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-7">
                {trustItems.map((item) => (
                  <div key={item.label} className="flex items-center gap-2.5">
                    <item.icon className="h-5 w-5 shrink-0 text-goldlight" strokeWidth={1.6} />
                    <span className="text-[11px] leading-tight font-medium text-pure/90">
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="absolute top-10 right-8 hidden max-w-[230px] text-right xl:block">
              <p className="font-serif text-2xl leading-snug text-pure drop-shadow-md">
                Shop Locally
                <br />
                or Import from
                <br />
                Global Stores
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <span className="rounded-lg bg-white px-2.5 py-1 text-sm font-bold text-[#e55a00] shadow-md">
                  1688
                </span>
                <span className="rounded-lg bg-white px-2.5 py-1 text-sm font-semibold text-[#e55a00] shadow-md">
                  Alibaba.com
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Category strip overlapping hero */}
      <div className="relative z-10 -mt-14 px-4 sm:px-6">
        <div className="mx-auto max-w-[1320px] rounded-[26px] border border-white/60 bg-warm/95 p-3 shadow-[0_18px_50px_rgba(24,15,10,0.18)] backdrop-blur-sm sm:p-4">
          <Suspense fallback={<CategoryStripFallback />}>
            <CategoryStrip />
          </Suspense>
        </div>
      </div>

      {/* Featured Products */}
      <section className="mx-auto w-full max-w-[1400px] px-5 py-16 sm:px-6 sm:py-20">
        <div className="mb-9 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
              The Edit
            </p>
            <h2 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-[42px]">
              Featured Arrivals
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-stone">
              Curated ready-stock pieces in your local currency, plus select
              international finds available through our sourcing concierge.
            </p>
          </div>
          <Link
            href="/shop"
            className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.16em] text-charcoal uppercase hover:text-bronze"
          >
            Browse Full Shop
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <Suspense
          fallback={
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="aspect-[4/6] animate-pulse rounded-2xl border border-line bg-pure" />
              ))}
            </div>
          }
        >
          <FeaturedProductsSection />
        </Suspense>
      </section>

      {/* Import-for-Me Editorial Callout */}
      <section className="mx-auto w-full max-w-[1400px] px-5 pb-16 sm:px-6 sm:pb-24">
        <div className="relative overflow-hidden rounded-[28px] bg-espresso p-8 text-pure sm:p-12 lg:grid lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-16 h-72 w-72 rounded-full bg-champagne/20 blur-3xl"
          />
          <div className="relative">
            <p className="text-[11px] font-semibold tracking-[0.22em] text-goldlight uppercase">
              Import-on-Demand Concierge
            </p>
            <h2 className="mt-3 font-serif text-4xl leading-tight font-medium text-pure sm:text-5xl">
              Can&apos;t find it locally? <span className="text-goldlight italic">We source it for you.</span>
            </h2>
            <p className="mt-4 max-w-xl text-sm leading-7 text-pure/75">
              From international beauty launches to designer fashion and lifestyle
              finds, TY Empire manages supplier verification, landed-cost pricing,
              international shipping, customs clearance, and local delivery.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link
                href="/import-for-me"
                className="inline-flex items-center gap-2 rounded-full bg-goldlight px-6 py-3 text-xs font-semibold tracking-[0.14em] text-onyx uppercase transition-colors hover:bg-champagne"
              >
                Start a Sourcing Request
              </Link>
              <Link
                href="/how-it-works"
                className="inline-flex items-center gap-2 rounded-full border border-pure/35 px-6 py-3 text-xs font-semibold tracking-[0.14em] text-pure uppercase transition-colors hover:border-goldlight hover:text-goldlight"
              >
                How It Works
              </Link>
            </div>
          </div>

          <div className="relative mt-10 grid gap-5 border-t border-pure/15 pt-8 lg:mt-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-12">
            {[
              { step: "01", title: "Submit Request", desc: "Share a product link, photo, or description with quantity and preferred variant." },
              { step: "02", title: "Receive Quotation", desc: "We review suppliers and issue a transparent local-currency quotation with estimated delivery." },
              { step: "03", title: "Approve & Pay", desc: "Accept your quote online and pay securely through a verified payment provider." },
              { step: "04", title: "Track to Nigeria", desc: "Follow procurement, transit, customs, arrival in Nigeria, and doorstep delivery." },
            ].map((item) => (
              <div key={item.step} className="flex gap-4">
                <span className="font-serif text-2xl leading-none text-goldlight">{item.step}</span>
                <div>
                  <h3 className="text-xs font-semibold tracking-[0.14em] text-pure uppercase">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-pure/65">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Value Pillars */}
      <section className="border-t border-line bg-pure">
        <div className="mx-auto grid w-full max-w-[1400px] gap-8 px-5 py-14 sm:grid-cols-3 sm:px-6">
          <div className="space-y-3">
            <PackageCheck className="h-6 w-6 text-bronze" strokeWidth={1.5} />
            <h3 className="font-serif text-2xl text-charcoal">Centralized Retail</h3>
            <p className="text-sm leading-6 text-stone">
              Every order is fulfilled and backed directly by {BRAND.legalName} —
              never an unvetted third-party marketplace.
            </p>
          </div>
          <div className="space-y-3">
            <Truck className="h-6 w-6 text-bronze" strokeWidth={1.5} />
            <h3 className="font-serif text-2xl text-charcoal">Local Currency Pricing</h3>
            <p className="text-sm leading-6 text-stone">
              All quotations and retail prices are calculated server-side in integer
              minor units with clear shipping and delivery breakdowns.
            </p>
          </div>
          <div className="space-y-3">
            <ShieldCheck className="h-6 w-6 text-bronze" strokeWidth={1.5} />
            <h3 className="font-serif text-2xl text-charcoal">Verified Payments</h3>
            <p className="text-sm leading-6 text-stone">
              Checkout payments are processed and verified server-side through
              signed webhooks and full order audit trails.
            </p>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
