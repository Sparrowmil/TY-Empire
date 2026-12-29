"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import {
  CURRENCY_COOKIE_NAME,
  MARKET_COOKIE_NAME,
  getActiveMarkets,
} from "@/lib/server/services/markets";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export type SetMarketPreferenceResult = {
  ok: boolean;
  message?: string;
};

export async function setMarketPreference(input: {
  marketCode: string;
  currencyCode?: string;
}): Promise<SetMarketPreferenceResult> {
  const markets = await getActiveMarkets();
  const market = markets.find((item) => item.code === input.marketCode);
  if (!market) {
    return { ok: false, message: "That market is not currently available." };
  }

  const currency =
    market.currencies.find((item) => item.code === input.currencyCode) ??
    market.currencies.find((item) => item.code === market.baseCurrencyCode) ??
    market.currencies[0];

  const cookieStore = await cookies();
  const options = {
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
    sameSite: "lax" as const,
  };
  cookieStore.set(MARKET_COOKIE_NAME, market.code, options);
  if (currency) {
    cookieStore.set(CURRENCY_COOKIE_NAME, currency.code, options);
  }

  try {
    const user = await getAuthenticatedUser();
    if (user) {
      const supabase = await createClient();
      await supabase
        .from("customer_profiles")
        .upsert({ id: user.id, preferred_market_id: market.id });
    }
  } catch {
    // Guest or unavailable profile persistence must not block browsing.
  }

  revalidatePath("/", "layout");
  return { ok: true };
}
