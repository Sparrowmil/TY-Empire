import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AdminCard,
  AdminModuleHeader,
  AdminNotice,
  adminGhostButtonClass,
  formatDateTime,
} from "@/components/admin/admin-ui";
import { PricingSettingsForm } from "@/components/admin/pricing-settings-form";
import { AdminShell } from "@/components/layout/admin-shell";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { isAdminUser } from "@/lib/supabase/admin-guard";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AdminSettingsPage() {
  await io();
  const user = await getAuthenticatedUser();
  if (!user) redirect("/admin/login?next=/admin/settings");
  const isAdmin = isAdminUser(user);

  let initialPricing = {
    fxRateCnyToNgn: "0",
    freightPerKgNgn: "0",
    marginMultiplier: "1.00",
  };
  let updatedAt: string | null = null;
  let settingsFound = false;

  if (isAdmin) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("pricing_settings")
      .select(
        "fx_rate_cny_to_ngn, freight_per_kg_ngn, default_margin_multiplier, updated_at",
      )
      .eq("id", 1)
      .maybeSingle();
    if (data) {
      settingsFound = true;
      updatedAt = data.updated_at;
      initialPricing = {
        fxRateCnyToNgn: String(data.fx_rate_cny_to_ngn),
        freightPerKgNgn: String(data.freight_per_kg_ngn),
        marginMultiplier: String(data.default_margin_multiplier),
      };
    }
  }

  return (
    <AdminShell>
      <div className="mx-auto max-w-4xl space-y-5">
        <AdminModuleHeader
          eyebrow="System"
          title="Pricing Settings"
          description="Default FX rate, freight per kg and profit margin multiplier for 1688 import-on-order pricing."
          actions={
            <Link href="/admin/import" className={adminGhostButtonClass}>
              Open 1688 Import Studio
            </Link>
          }
        />

        {!isAdmin ? (
          <AdminNotice error="Administrator access is required. Sign in with an admin account to manage pricing settings." />
        ) : (
          <>
            {!settingsFound ? (
              <AdminNotice error="No pricing settings row exists yet. Saving the form will create the local singleton record." />
            ) : null}
            <PricingSettingsForm initialPricing={initialPricing} />
            <AdminCard title="Current stored values">
              <dl className="grid gap-3 text-xs text-pure/70 sm:grid-cols-3">
                <div>
                  <dt className="text-pure/45">FX rate (CNY → NGN)</dt>
                  <dd className="mt-1 font-semibold text-pure">
                    {initialPricing.fxRateCnyToNgn}
                  </dd>
                </div>
                <div>
                  <dt className="text-pure/45">Freight per kg (NGN)</dt>
                  <dd className="mt-1 font-semibold text-pure">
                    {initialPricing.freightPerKgNgn}
                  </dd>
                </div>
                <div>
                  <dt className="text-pure/45">Default margin multiplier</dt>
                  <dd className="mt-1 font-semibold text-pure">
                    {initialPricing.marginMultiplier}
                  </dd>
                </div>
              </dl>
              <p className="mt-4 text-[10px] text-pure/40">
                Last updated: {formatDateTime(updatedAt)}
              </p>
            </AdminCard>
          </>
        )}
      </div>
    </AdminShell>
  );
}
