import { Globe2, LogOut, Search } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { logout } from "@/app/account/actions";
import { AdminMobileNav, AdminSidebar } from "@/components/layout/admin-nav";
import { STAFF_ROLES } from "@/lib/constants";
import {
  AuthorizationError,
  getAuthenticatedUser,
  requireUserRole,
} from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/lib/supabase/database.types";

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "TY";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export async function AdminShell({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/admin/login?next=/admin");
  }

  let role: UserRole;
  try {
    const auth = await requireUserRole(STAFF_ROLES);
    role = auth.role;
  } catch (err) {
    if (err instanceof AuthorizationError) {
      redirect("/admin/login?error=not_authorized");
    }
    throw err;
  }

  const supabase = await createClient();
  const [
    profileRes,
    marketRes,
    ordersRes,
    sourcingRes,
    quotationsRes,
    suppliersRes,
    shipmentsRes,
    refundsRes,
  ] = await Promise.all([
    supabase
      .from("customer_profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("markets")
      .select("name, base_currency_code")
      .eq("is_default", true)
      .limit(1)
      .maybeSingle(),
    supabase.from("orders").select("id", { count: "exact", head: true }),
    supabase.from("sourcing_requests").select("id", { count: "exact", head: true }),
    supabase.from("quotations").select("id", { count: "exact", head: true }),
    supabase.from("suppliers").select("id", { count: "exact", head: true }),
    supabase.from("shipments").select("id", { count: "exact", head: true }),
    supabase.from("refunds").select("id", { count: "exact", head: true }),
  ]);

  const displayName =
    profileRes.data?.full_name?.trim() ||
    user.email?.split("@")[0] ||
    "TY Staff";
  const roleLabel = role.replaceAll("_", " ");
  const marketLabel = marketRes.data
    ? `${marketRes.data.name} (${marketRes.data.base_currency_code})`
    : "Nigeria (NGN)";

  const badges: Record<string, number> = {
    orders: ordersRes.count ?? 0,
    sourcing_requests: sourcingRes.count ?? 0,
    quotations: quotationsRes.count ?? 0,
    suppliersCount: suppliersRes.count ?? 0,
    shipments: shipmentsRes.count ?? 0,
    refunds: refundsRes.count ?? 0,
  };

  return (
    <div className="min-h-screen bg-[#0f0d0c] text-pure">
      <AdminSidebar badges={badges} />

      <div className="lg:pl-[252px]">
        <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#12100e]/95 backdrop-blur">
          <div className="flex h-[72px] items-center gap-3 px-4 sm:px-6">
            <AdminMobileNav badges={badges} />

            <form
              action="/admin/search"
              role="search"
              className="hidden h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.04] px-4 text-pure md:flex md:max-w-[520px]"
            >
              <Search className="h-4 w-4 shrink-0 text-pure/45" strokeWidth={1.8} />
              <input
                type="search"
                name="q"
                aria-label="Search admin records"
                placeholder="Search orders, products, customers, suppliers..."
                className="w-full min-w-0 bg-transparent text-sm text-pure placeholder:text-pure/40 focus:outline-none"
              />
            </form>

            <div className="ml-auto flex items-center gap-3 sm:gap-4">
              <Link
                href="/admin/markets"
                className="hidden h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 text-xs text-pure/85 transition-colors hover:border-champagne/50 hover:text-goldlight xl:inline-flex"
              >
                <Globe2 className="h-4 w-4 text-goldlight" strokeWidth={1.7} />
                Market: {marketLabel}
              </Link>

              <Link
                href="/"
                aria-label="View storefront"
                title="View storefront"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-pure/70 transition-colors hover:bg-white/[0.06] hover:text-goldlight"
              >
                <Globe2 className="h-[18px] w-[18px]" strokeWidth={1.7} />
              </Link>

              <div className="hidden h-8 w-px bg-white/10 sm:block" />

              <div className="flex items-center gap-2.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-goldlight to-champagne text-xs font-bold text-onyx">
                  {initialsFor(displayName)}
                </span>
                <div className="hidden leading-tight sm:block">
                  <p className="max-w-[150px] truncate text-sm font-semibold text-pure">
                    {displayName}
                  </p>
                  <p className="text-[11px] text-pure/50 capitalize">{roleLabel}</p>
                </div>
              </div>

              <form action={logout}>
                <button
                  type="submit"
                  aria-label="Sign out"
                  title="Sign out"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full text-pure/60 transition-colors hover:bg-white/[0.06] hover:text-red-300"
                >
                  <LogOut className="h-[18px] w-[18px]" strokeWidth={1.7} />
                </button>
              </form>
            </div>
          </div>
        </header>

        <main className="p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
