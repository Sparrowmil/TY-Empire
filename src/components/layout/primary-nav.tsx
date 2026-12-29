"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const primaryNav = [
  { href: "/", label: "Home" },
  { href: "/shop", label: "Shop" },
  { href: "/import-for-me", label: "Import for Me" },
  { href: "/shop?sort=newest", label: "New Arrivals" },
  { href: "/shop?sort=featured", label: "Featured" },
  { href: "/how-it-works", label: "How It Works" },
  { href: "/contact", label: "Contact" },
];

export function PrimaryNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Primary navigation" className="flex items-center gap-7">
      {primaryNav.map((item) => {
        const base = item.href.split("?")[0];
        const isActive =
          base === "/" ? pathname === "/" : pathname === base || pathname.startsWith(`${base}/`);
        const isQueryLink = item.href.includes("?");
        const active = isQueryLink ? false : isActive;

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`relative py-4 text-[13px] font-medium transition-colors hover:text-goldlight ${
              active ? "text-goldlight" : "text-pure/90"
            }`}
          >
            {item.label}
            {active ? (
              <span className="absolute right-0 -bottom-px left-0 h-0.5 bg-goldlight" />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
