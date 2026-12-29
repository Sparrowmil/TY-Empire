"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import {
  isNonNegativeDecimalString,
  isPositiveDecimalString,
  MARGIN_PATTERN,
  MONEY_2DP_PATTERN,
} from "@/lib/1688-pricing";
import { AuthenticationError, AuthorizationError } from "@/lib/server/auth";
import { requireAdmin } from "@/lib/supabase/admin-guard";
import { createClient } from "@/lib/supabase/server";

export type PricingSettingsState =
  | { status: "idle" }
  | { status: "success"; message: string; recalculated: number }
  | { status: "error"; message: string };

const pricingSettingsSchema = z.object({
  fxRateCnyToNgn: z
    .string()
    .trim()
    .regex(MONEY_2DP_PATTERN, "CNY to NGN exchange rate must be a number with up to 2 decimal places.")
    .refine(
      (value) => isPositiveDecimalString(value, MONEY_2DP_PATTERN),
      "CNY to NGN exchange rate must be greater than zero.",
    ),
  freightPerKgNgn: z
    .string()
    .trim()
    .regex(MONEY_2DP_PATTERN, "Freight per kg must be a number with up to 2 decimal places.")
    .refine(
      (value) => isNonNegativeDecimalString(value, MONEY_2DP_PATTERN),
      "Freight per kg cannot be negative.",
    ),
  defaultMarginMultiplier: z
    .string()
    .trim()
    .regex(MARGIN_PATTERN, "Default margin multiplier must have up to 2 decimal places.")
    .refine(
      (value) => isPositiveDecimalString(value, MARGIN_PATTERN),
      "Default margin multiplier must be greater than zero.",
    ),
});

export async function updatePricingSettingsAction(
  _prev: PricingSettingsState,
  formData: FormData,
): Promise<PricingSettingsState> {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return { status: "error", message: "Your session has expired. Sign in again as an administrator." };
    }
    if (error instanceof AuthorizationError) {
      return { status: "error", message: error.message };
    }
    throw error;
  }

  const parsed = pricingSettingsSchema.safeParse({
    fxRateCnyToNgn: formData.get("fxRateCnyToNgn"),
    freightPerKgNgn: formData.get("freightPerKgNgn"),
    defaultMarginMultiplier: formData.get("defaultMarginMultiplier"),
  });
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Please review the pricing settings.",
    };
  }

  const supabase = await createClient();
  const { error: saveError } = await supabase.from("pricing_settings").upsert(
    {
      id: 1,
      fx_rate_cny_to_ngn: parsed.data.fxRateCnyToNgn,
      freight_per_kg_ngn: parsed.data.freightPerKgNgn,
      default_margin_multiplier: parsed.data.defaultMarginMultiplier,
    },
    { onConflict: "id" },
  );
  if (saveError) {
    return { status: "error", message: saveError.message || "Pricing settings could not be saved." };
  }

  const { data: recalculated, error: recalcError } = await supabase.rpc(
    "recalculate_all_ngn_prices",
  );
  if (recalcError) {
    revalidatePath("/admin/import");
    revalidatePath("/admin/settings");
    return {
      status: "error",
      message: `Pricing settings were saved, but published NGN prices could not be recalculated: ${recalcError.message}`,
    };
  }

  revalidateTag("products", { expire: 0 });
  revalidatePath("/shop");
  revalidatePath("/admin/import");
  revalidatePath("/admin/settings");
  revalidatePath("/admin/modules/products");

  const count = typeof recalculated === "number" ? recalculated : 0;
  return {
    status: "success",
    recalculated: count,
    message: `Pricing settings saved. Recalculated ${count} published 1688 variant price${
      count === 1 ? "" : "s"
    }.`,
  };
}
