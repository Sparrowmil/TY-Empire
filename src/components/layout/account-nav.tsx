"use client";

import {
  Bell,
  Home,
  MapPin,
  Plane,
  Settings,
  ShoppingBag,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type AccountNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  showDot?: boolean;
};

const navItems: AccountNavItem[] = [
  { href: "/account", label: "Account Overview", icon: Home },
  { href: "/account/orders", label: "My Orders", icon: ShoppingBag },
  { href: "/account/requests", label: "Import Requests", icon: Plane },
  { href: "/account/addresses", label: "My Addresses", icon: MapPin },
  { href: "/account/notifications", label: "Notifications", icon: Bell, showDot: true },
  { href: "/account/profile", label: "Profile Settings", icon: Settings },
];

export function AccountNav({ unreadCount }: { unreadCount: number }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Account navigation" className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-1">
      {navItems.map((item) => {
        const isActive =
          item.href === "/account"
            ? pathname === "/account"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] transition-colors ${
              isActive
                ? "bg-champagne/45 font-semibold text-espresso"
                : "text-charcoal/80 hover:bg-champagne/20 hover:text-charcoal"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.showDot && unreadCount > 0 ? (
              <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">
                {unreadCount}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
