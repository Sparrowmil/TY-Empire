import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AdminModuleHeader,
  AdminNotice,
  adminGhostButtonClass,
} from "@/components/admin/admin-ui";
import { Import1688Panel, type CategoryOption } from "@/components/admin/import-1688-panel";
import { AdminShell } from "@/components/layout/admin-shell";
import { isAdminUser } from "@/lib/supabase/admin-guard";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AdminImportPage() {
  await io();
  const user = await getAuthenticatedUser();
  if (!user) redirect("/admin/login?next=/admin/import");
  const isAdmin = isAdminUser(user);

  let categories: CategoryOption[] = [];
  let initialPricing = {
    fxRateCnyToNgn: "0",
    freightPerKgNgn: "0",
    marginMultiplier: "1",
  };

  if (isAdmin) {
    const supabase = await createClient();
    const [categoriesRes, pricingRes] = await Promise.all([
      supabase
        .from("categories")
        .select("id, name")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("pricing_settings")
        .select("fx_rate_cny_to_ngn, freight_per_kg_ngn, default_margin_multiplier")
        .eq("id", 1)
        .maybeSingle(),
    ]);
    categories = categoriesRes.data ?? [];
    if (pricingRes.data) {
      initialPricing = {
        fxRateCnyToNgn: String(pricingRes.data.fx_rate_cny_to_ngn),
        freightPerKgNgn: String(pricingRes.data.freight_per_kg_ngn),
        marginMultiplier: String(pricingRes.data.default_margin_multiplier),
      };
    }
  }

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl space-y-5">
        <AdminModuleHeader
          eyebrow="Sourcing & Importation"
          title="1688 Import Studio"
          description="Curate 1688 products for import-on-order: fetch supplier details through TMAPI, translate the storefront content, review NGN landed prices and import atomically into the local catalogue."
          actions={
            <Link href="/admin/settings" className={adminGhostButtonClass}>
              Pricing Settings
            </Link>
          }
        />

        {!isAdmin ? (
          <AdminNotice error="Administrator access is required. Sign in with an admin account to import 1688 products." />
        ) : (
          <Import1688Panel
            categories={categories}
            initialPricing={initialPricing}
            tmapiConfigured={Boolean(process.env.TMAPI_TOKEN)}
          />
        )}
      </div>
    </AdminShell>
  );
}
