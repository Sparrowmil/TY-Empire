"use client";

import { Menu, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";

const links = [
  { href: "/", label: "Home" },
  { href: "/shop", label: "Shop All" },
  { href: "/shop/cosmetics", label: "Cosmetics" },
  { href: "/shop/skincare", label: "Skincare" },
  { href: "/shop/fragrances", label: "Fragrances" },
  { href: "/shop/fashion", label: "Fashion" },
  { href: "/import-for-me", label: "Import for Me" },
  { href: "/how-it-works", label: "How It Works" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
  { href: "/account", label: "My Account" },
  { href: "/account/orders", label: "My Orders" },
  { href: "/cart", label: "Cart" },
];

export function MobileNav({ marketSlot }: { marketSlot?: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-pure transition-colors hover:bg-white/10 hover:text-goldlight"
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      {open ? (
        <div className="fixed inset-0 z-[80] overflow-y-auto bg-onyx text-pure lg:hidden">
          <div className="flex h-[76px] items-center justify-between border-b border-pure/10 px-5">
            <Link
              href="/"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5"
              aria-label="TY Cosmetics & Beauty Empire — Home"
            >
              <Image
                src="/brand/mark.png"
                alt=""
                width={167}
                height={153}
                className="h-11 w-auto"
              />
              <span className="flex flex-col leading-none">
                <span className="font-serif text-base font-bold tracking-[0.08em] text-champagne uppercase">
                  TY Empire
                </span>
                <span className="mt-1 text-[8px] tracking-[0.14em] text-pure/60 uppercase">
                  Beauty, Fashion &amp; Lifestyle
                </span>
              </span>
            </Link>
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setOpen(false)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-pure hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="px-5 py-4">
            <form action="/search" onSubmit={() => setOpen(false)} className="flex h-11 items-center gap-2 rounded-full bg-warm px-4 text-charcoal">
              <input
                type="search"
                name="q"
                placeholder="Search cosmetics, fashion, skincare..."
                className="w-full bg-transparent text-sm text-charcoal placeholder:text-stone focus:outline-none"
              />
            </form>
          </div>

          <nav aria-label="Mobile navigation" className="grid gap-0.5 px-5 pb-8">
            {links.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="border-b border-pure/10 py-3.5 text-sm font-medium text-pure/90 transition-colors hover:text-goldlight"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          {marketSlot ? (
            <div className="mx-5 mb-10 rounded-2xl border border-pure/10 bg-white/[0.04] p-4">
              <p className="mb-3 text-[10px] font-semibold tracking-[0.16em] text-goldlight uppercase">
                Market &amp; Currency
              </p>
              {marketSlot}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
