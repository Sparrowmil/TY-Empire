"use client";

import {
  BarChart3,
  Building2,
  ClipboardList,
  FileText,
  Globe2,
  LayoutDashboard,
  LayoutGrid,
  type LucideIcon,
  Megaphone,
  Menu,
  Package,
  Plane,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
  Warehouse,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  badgeKey?: string;
  sub?: boolean;
};

type NavGroup = {
  label?: string;
  items: NavItem[];
};

const navGroups: NavGroup[] = [
  {
    items: [{ href: "/admin", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    label: "Commerce",
    items: [
      { href: "/admin/modules/orders", label: "Orders", icon: ShoppingBag, badgeKey: "orders" },
      { href: "/admin/modules/products", label: "Products", icon: Package },
      { href: "/admin/modules/categories", label: "Categories", icon: LayoutGrid },
      { href: "/admin/modules/inventory", label: "Inventory", icon: Warehouse },
      { href: "/admin/modules/customers", label: "Customers", icon: Users },
    ],
  },
  {
    label: "Sourcing & Importation",
    items: [
      { href: "/admin/modules/import-requests", label: "Import Requests", icon: Plane, badgeKey: "sourcing_requests" },
      { href: "/admin/modules/quotations", label: "Quotations", icon: FileText, badgeKey: "quotations" },
      { href: "/admin/modules/procurement", label: "Procurement", icon: ClipboardList },
      { href: "/admin/modules/suppliers", label: "Suppliers", icon: Building2, badgeKey: "suppliersCount" },
      { href: "/admin/markets", label: "Markets", icon: Globe2 },
      { href: "/admin/supplier-hub", label: "Global Supplier Hub", icon: Globe2 },
      { href: "/admin/supplier-hub/discovery", label: "Product Discovery", icon: Globe2, sub: true },
      { href: "/admin/supplier-hub/imports", label: "Import Staging", icon: Package, sub: true },
      { href: "/admin/modules/1688-sourcing", label: "1688 Sourcing", icon: Plane, sub: true },
      { href: "/admin/import", label: "1688 Import Studio", icon: Package, sub: true },
      { href: "/admin/modules/alibaba-sourcing", label: "Alibaba Sourcing", icon: Plane, sub: true },
      { href: "/admin/modules/product-import-centre", label: "Product Import Centre", icon: Package, sub: true },
    ],
  },
  {
    label: "Fulfilment & Logistics",
    items: [
      { href: "/admin/modules/shipments", label: "Shipments", icon: Truck, badgeKey: "shipments" },
      { href: "/admin/modules/warehouses", label: "Warehouses", icon: Warehouse },
      { href: "/admin/modules/delivery-returns", label: "Delivery & Returns", icon: Truck },
    ],
  },
  {
    label: "Marketing & Growth",
    items: [
      { href: "/admin/modules/promotions", label: "Promotions", icon: Megaphone },
      { href: "/admin/modules/campaigns", label: "Advertising & Campaigns", icon: Megaphone },
      { href: "/admin/modules/analytics", label: "Analytics & Reports", icon: BarChart3 },
    ],
  },
  {
    label: "Finance",
    items: [
      { href: "/admin/modules/finance", label: "Finance", icon: Wallet },
      { href: "/admin/finance/exchange-rates", label: "Exchange Rates & Pricing", icon: Globe2, sub: true },
      { href: "/admin/modules/refunds", label: "Refunds", icon: Wallet, badgeKey: "refunds" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/admin/modules/settings", label: "Settings", icon: Settings },
      { href: "/admin/settings", label: "Pricing Settings", icon: Settings, sub: true },
      { href: "/admin/modules/audit-logs", label: "Audit Logs", icon: ShieldCheck },
    ],
  },
];

function NavList({
  badges,
  onNavigate,
}: {
  badges: Record<string, number>;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <div className="flex-1 overflow-y-auto px-3 pb-6">
      {navGroups.map((group, groupIndex) => (
        <div key={group.label ?? `group-${groupIndex}`} className="mt-5 first:mt-2">
          {group.label ? (
            <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.16em] text-pure/40 uppercase">
              {group.label}
            </p>
          ) : null}
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const isActive =
                item.href === "/admin"
                  ? pathname === "/admin"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              const count = item.badgeKey ? badges[item.badgeKey] ?? 0 : 0;
              const Icon = item.icon;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={`group flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] transition-colors ${
                    item.sub ? "py-1.5 pl-9 text-[12px]" : ""
                  } ${
                    isActive
                      ? "bg-goldlight font-semibold text-onyx"
                      : "text-pure/75 hover:bg-white/[0.06] hover:text-pure"
                  }`}
                >
                  <Icon
                    className={`shrink-0 ${item.sub ? "h-3.5 w-3.5" : "h-4 w-4"}`}
                    strokeWidth={1.7}
                  />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {count > 0 ? (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        isActive ? "bg-onyx text-pure" : "bg-red-500/90 text-white"
                      }`}
                    >
                      {count}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function SidebarBrand() {
  return (
    <Link href="/admin" className="flex items-center gap-2.5 px-5 py-5">
      <Image
        src="/brand/mark.png"
        alt=""
        width={167}
        height={153}
        className="h-10 w-auto"
      />
      <span className="flex flex-col leading-none">
        <span className="font-serif text-[15px] leading-[1.1] font-bold tracking-[0.06em] text-champagne uppercase">
          TY Cosmetics &amp;
        </span>
        <span className="font-serif text-[15px] leading-[1.1] font-bold tracking-[0.06em] text-champagne uppercase">
          Beauty Empire Ltd.
        </span>
        <span className="mt-1 text-[8px] tracking-[0.08em] text-pure/45">
          Your World of Beauty, Fashion &amp; Lifestyle.
        </span>
      </span>
    </Link>
  );
}

export function AdminSidebar({ badges }: { badges: Record<string, number> }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-50 hidden w-[252px] flex-col border-r border-white/[0.07] bg-[#151210] lg:flex">
      <div className="border-b border-white/[0.07]">
        <SidebarBrand />
      </div>
      <NavList badges={badges} />
    </aside>
  );
}

export function AdminMobileNav({ badges }: { badges: Record<string, number> }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-label="Open admin navigation"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-pure hover:bg-white/[0.08]"
      >
        <Menu className="h-5 w-5" />
      </button>

      {open ? (
        <div className="fixed inset-0 z-[90] flex flex-col bg-[#151210] text-pure">
          <div className="flex items-center justify-between border-b border-white/[0.07] pr-4">
            <SidebarBrand />
            <button
              type="button"
              aria-label="Close admin navigation"
              onClick={() => setOpen(false)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 text-pure hover:bg-white/[0.08]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <NavList badges={badges} onNavigate={() => setOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}
