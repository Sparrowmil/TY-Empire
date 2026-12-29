"use client";

import { useActionState } from "react";
import {
  updatePricingSettingsAction,
  type PricingSettingsState,
} from "@/app/admin/settings/actions";
import {
  AdminCard,
  AdminField,
  AdminNotice,
  adminButtonClass,
  adminInputClass,
} from "@/components/admin/admin-ui";
import type { PricingSnapshot } from "@/app/admin/import/actions";

const initialState: PricingSettingsState = { status: "idle" };

export function PricingSettingsForm({
  initialPricing,
}: {
  initialPricing: PricingSnapshot;
}) {
  const [state, formAction, pending] = useActionState(
    updatePricingSettingsAction,
    initialState,
  );

  return (
    <AdminCard
      title="Default 1688 landed-cost pricing"
      description="These defaults prefill the 1688 Import Studio. Saving recalculates NGN prices for every mapped variant on published 1688 products; existing orders keep their original prices."
    >
      <form action={formAction} className="space-y-4">
        <AdminNotice
          notice={state.status === "success" ? state.message : undefined}
          error={state.status === "error" ? state.message : undefined}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <AdminField
            label="CNY → NGN exchange rate"
            hint="Naira per 1 CNY. Must be greater than zero."
          >
            <input
              name="fxRateCnyToNgn"
              inputMode="decimal"
              defaultValue={initialPricing.fxRateCnyToNgn}
              className={adminInputClass}
              required
            />
          </AdminField>
          <AdminField label="Freight per kg (NGN)" hint="Non-negative naira per kg.">
            <input
              name="freightPerKgNgn"
              inputMode="decimal"
              defaultValue={initialPricing.freightPerKgNgn}
              className={adminInputClass}
              required
            />
          </AdminField>
          <AdminField
            label="Profit margin multiplier"
            hint="Example: 1.35 applies a 35% markup on landed cost."
          >
            <input
              name="defaultMarginMultiplier"
              inputMode="decimal"
              defaultValue={initialPricing.marginMultiplier}
              className={adminInputClass}
              required
            />
          </AdminField>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-black/20 px-4 py-3 text-[11px] leading-5 text-pure/55">
          Landed NGN = ((supplier cost CNY + domestic China shipping CNY) × FX rate) +
          (weight kg × freight per kg) × profit margin multiplier, rounded to the nearest ₦100.
          Customer prices are stored as integer kobo; supplier costs and margins never appear
          on the storefront.
        </div>
        <button type="submit" disabled={pending} className={adminButtonClass}>
          {pending ? "Saving & recalculating..." : "Save pricing settings"}
        </button>
      </form>
    </AdminCard>
  );
}
