import { ClipboardList, Search, User } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Suspense, type ComponentType, type ReactNode } from "react";
import { CartLink, CartLinkFallback } from "@/components/layout/cart-link";
import {
  CategoriesMenu,
  CategoriesMenuFallback,
} from "@/components/layout/categories-menu";
import { MobileNav } from "@/components/layout/mobile-nav";
import {
  MarketSwitcher,
  MarketSwitcherFallback,
} from "@/components/layout/market-switcher";
import { PrimaryNav } from "@/components/layout/primary-nav";
import { NewsletterForm } from "@/components/storefront/newsletter-form";
import { BRAND } from "@/lib/constants";

type SiteShellProps = {
  children: ReactNode;
  /** Set true on homepage for edge-to-edge editorial sections. */
  fullBleed?: boolean;
};

function HeaderIconLink({
  href,
  label,
  icon: Icon,
}: {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="inline-flex flex-col items-center gap-0.5 text-pure/85 transition-colors hover:text-goldlight"
    >
      <Icon className="h-[21px] w-[21px]" strokeWidth={1.7} />
      <span className="hidden text-[10px] font-medium sm:block">{label}</span>
    </Link>
  );
}

export function SiteShell({ children, fullBleed = false }: SiteShellProps) {
  const marketSlot = (
    <Suspense fallback={<MarketSwitcherFallback />}>
      <MarketSwitcher />
    </Suspense>
  );

  return (
    <div className="flex min-h-screen flex-col bg-warm text-charcoal">
      <header className="sticky top-0 z-50 bg-onyx text-pure shadow-[0_2px_24px_rgba(0,0,0,0.28)]">
        <div className="mx-auto flex min-h-[76px] w-full max-w-[1400px] items-center gap-3 px-4 sm:px-6 lg:gap-6">
          <MobileNav marketSlot={marketSlot} />

          <Link
            href="/"
            aria-label={`${BRAND.name} — Home`}
            className="flex shrink-0 items-center gap-2.5 leading-none"
          >
            <Image
              src="/brand/mark.png"
              alt=""
              width={167}
              height={153}
              priority
              className="h-11 w-auto sm:h-12"
            />
            <span className="hidden flex-col lg:flex">
              <span className="font-serif text-[19px] leading-[1.08] font-bold tracking-[0.07em] text-champagne uppercase">
                TY Cosmetics &amp;
              </span>
              <span className="font-serif text-[19px] leading-[1.08] font-bold tracking-[0.07em] text-champagne uppercase">
                Beauty Empire Ltd.
              </span>
              <span className="mt-1 text-[8px] tracking-[0.06em] text-pure/65">
                Your World of Beauty, Fashion &amp; Lifestyle.
              </span>
            </span>
          </Link>

          <form
            action="/search"
            role="search"
            className="mx-auto hidden min-w-0 flex-1 md:flex md:max-w-[530px]"
          >
            <div className="flex h-11 w-full items-center gap-2.5 rounded-full bg-warm px-4 text-charcoal shadow-inner">
              <Search className="h-4 w-4 shrink-0 text-stone" strokeWidth={1.8} />
              <input
                type="search"
                name="q"
                aria-label="Search products"
                placeholder="Search for cosmetics, fashion, skincare, haircare and more..."
                className="w-full min-w-0 bg-transparent text-sm text-charcoal placeholder:text-stone/90 focus:outline-none"
              />
            </div>
          </form>

          <div className="ml-auto flex items-center gap-3 sm:gap-5">
            <div className="hidden md:block">{marketSlot}</div>
            <div className="flex items-center gap-3 sm:gap-5">
              <HeaderIconLink href="/account" label="Account" icon={User} />
              <HeaderIconLink href="/account/orders" label="Orders" icon={ClipboardList} />
              <Suspense fallback={<CartLinkFallback />}>
                <CartLink />
              </Suspense>
            </div>
          </div>
        </div>

        {/* Mobile search */}
        <div className="border-t border-pure/10 px-4 py-2.5 md:hidden">
          <form
            action="/search"
            role="search"
            className="flex h-10 w-full items-center gap-2 rounded-full bg-warm px-4 text-charcoal"
          >
            <Search className="h-4 w-4 shrink-0 text-stone" strokeWidth={1.8} />
            <input
              type="search"
              name="q"
              aria-label="Search products"
              placeholder="Search cosmetics, fashion, skincare..."
              className="w-full min-w-0 bg-transparent text-sm text-charcoal placeholder:text-stone/90 focus:outline-none"
            />
          </form>
        </div>

        {/* Secondary navigation */}
        <div className="hidden border-t border-pure/10 bg-[#171311] lg:block">
          <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center gap-8 px-6">
            <Suspense fallback={<CategoriesMenuFallback />}>
              <CategoriesMenu />
            </Suspense>
            <PrimaryNav />
          </div>
        </div>
      </header>

      {/* Main */}
      <main
        className={
          fullBleed
            ? "flex-1"
            : "mx-auto w-full max-w-[1400px] flex-1 px-5 py-10 sm:px-6 sm:py-14"
        }
      >
        {children}
      </main>

      {/* Editorial Footer */}
      <footer className="bg-onyx text-pure">
        <div className="mx-auto grid w-full max-w-[1400px] gap-12 px-5 py-16 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Image
              src="/brand/logo-gold.png"
              alt={BRAND.legalName}
              width={673}
              height={504}
              className="h-auto w-56"
            />
            <p className="mt-4 text-xs tracking-[0.16em] text-champagne uppercase">
              {BRAND.tagline}
            </p>
            <p className="mt-5 max-w-sm text-sm leading-6 text-pure/70">
              Subscribe for new ready-stock arrivals, curated seasonal edits, and
              international sourcing dispatches.
            </p>
            <div className="mt-5">
              <NewsletterForm />
            </div>
          </div>

          <div>
            <h2 className="text-[11px] font-semibold tracking-[0.18em] text-champagne uppercase">
              Shop
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-pure/75">
              <li><Link href="/shop" className="hover:text-champagne">All Products</Link></li>
              <li><Link href="/shop/cosmetics" className="hover:text-champagne">Cosmetics</Link></li>
              <li><Link href="/shop/skincare" className="hover:text-champagne">Skincare</Link></li>
              <li><Link href="/shop/fragrances" className="hover:text-champagne">Fragrances</Link></li>
              <li><Link href="/shop/fashion" className="hover:text-champagne">Fashion &amp; Bags</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="text-[11px] font-semibold tracking-[0.18em] text-champagne uppercase">
              Services
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-pure/75">
              <li><Link href="/import-for-me" className="hover:text-champagne">Import for Me</Link></li>
              <li><Link href="/how-it-works" className="hover:text-champagne">How It Works</Link></li>
              <li><Link href="/account/requests" className="hover:text-champagne">Track Sourcing</Link></li>
              <li><Link href="/account/orders" className="hover:text-champagne">Track Orders</Link></li>
              <li><Link href="/contact" className="hover:text-champagne">Contact Concierge</Link></li>
              <li>
                <a href={BRAND.whatsappUrl} target="_blank" rel="noreferrer" className="hover:text-champagne">
                  WhatsApp {BRAND.phone}
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-[11px] font-semibold tracking-[0.18em] text-champagne uppercase">
              Company &amp; Policies
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-pure/75">
              <li><Link href="/about" className="hover:text-champagne">About TY Empire</Link></li>
              <li><Link href="/policies/shipping" className="hover:text-champagne">Shipping &amp; Delivery</Link></li>
              <li><Link href="/policies/returns" className="hover:text-champagne">Returns &amp; Refunds</Link></li>
              <li><Link href="/policies/privacy" className="hover:text-champagne">Privacy Policy</Link></li>
              <li><Link href="/policies/terms" className="hover:text-champagne">Terms of Service</Link></li>
              <li><Link href="/admin/login" className="hover:text-champagne">Staff Sign In</Link></li>
            </ul>
          </div>
        </div>

        <div className="border-t border-pure/10">
          <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-2 px-5 py-6 text-xs text-pure/55 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>© 2026 {BRAND.legalName} All rights reserved.</p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Lagos, Nigeria</span>
              <span aria-hidden>·</span>
              <a href={`mailto:${BRAND.email}`} className="hover:text-champagne">{BRAND.email}</a>
              <span aria-hidden>·</span>
              <a href={`tel:${BRAND.phoneE164}`} className="hover:text-champagne">{BRAND.phone}</a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
