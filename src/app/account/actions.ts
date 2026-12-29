"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { addressSchema, profileSchema } from "@/lib/validation/schemas";
import { requireAuthenticatedUser, getAuthenticatedUser } from "@/lib/server/auth";
import { initializePaystackTransaction } from "@/lib/server/services/paystack";
import {
  CURRENCY_COOKIE_NAME,
  MARKET_COOKIE_NAME,
  getActiveMarkets,
} from "@/lib/server/services/markets";
import { cookies } from "next/headers";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

function back(path: string, key: "notice" | "error", message: string): never {
  revalidatePath(path);
  revalidatePath("/account");
  redirect(`${path}?${key}=${encodeURIComponent(message)}`);
}

function formText(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function saveAddressAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser();
  const parsed = addressSchema.safeParse({
    label: formText(formData, "label") || undefined,
    recipientName: formText(formData, "recipientName"),
    phone: formText(formData, "phone"),
    streetLine1: formText(formData, "streetLine1"),
    streetLine2: formText(formData, "streetLine2") || undefined,
    landmark: formText(formData, "landmark") || undefined,
    city: formText(formData, "city"),
    lga: formText(formData, "lga") || undefined,
    state: formText(formData, "state"),
    postalCode: formText(formData, "postalCode") || undefined,
    isDefault: formData.get("isDefault") === "on",
  });

  if (!parsed.success) {
    back("/account/addresses", "error", parsed.error.issues[0]?.message ?? "Check the address details.");
  }

  const supabase = await createClient();
  const addressId = formText(formData, "addressId");
  const { count } = await supabase
    .from("addresses")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  const shouldSetDefault = parsed.data.isDefault || (count ?? 0) === 0;

  if (shouldSetDefault) {
    const { error: clearError } = await supabase
      .from("addresses")
      .update({ is_default: false })
      .eq("user_id", user.id);
    if (clearError) back("/account/addresses", "error", clearError.message);
  }

  const row = {
    label: parsed.data.label || null,
    recipient_name: parsed.data.recipientName,
    phone: parsed.data.phone,
    street_line_1: parsed.data.streetLine1,
    street_line_2: parsed.data.streetLine2 || null,
    landmark: parsed.data.landmark || null,
    city: parsed.data.city,
    lga: parsed.data.lga || null,
    state: parsed.data.state,
    postal_code: parsed.data.postalCode || null,
    country_code: "NG",
    is_default: shouldSetDefault,
  };

  if (addressId) {
    const { data, error } = await supabase
      .from("addresses")
      .update(row)
      .eq("id", addressId)
      .eq("user_id", user.id)
      .select("id");
    if (error || !data || data.length === 0) {
      back("/account/addresses", "error", error?.message ?? "Address not found.");
    }
    back("/account/addresses", "notice", "Delivery address updated.");
  }

  const { error } = await supabase.from("addresses").insert({
    ...row,
    user_id: user.id,
  });
  if (error) back("/account/addresses", "error", error.message);
  back("/account/addresses", "notice", "Delivery address saved.");
}

export async function deleteAddressAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser();
  const addressId = formText(formData, "addressId");
  if (!addressId) back("/account/addresses", "error", "Invalid address.");

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("addresses")
    .select("id, is_default")
    .eq("id", addressId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!existing) back("/account/addresses", "error", "Address not found.");

  const { error } = await supabase
    .from("addresses")
    .delete()
    .eq("id", addressId)
    .eq("user_id", user.id);
  if (error) back("/account/addresses", "error", error.message);

  if (existing.is_default) {
    const { data: next } = await supabase
      .from("addresses")
      .select("id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (next) {
      await supabase.from("addresses").update({ is_default: true }).eq("id", next.id);
    }
  }
  back("/account/addresses", "notice", "Delivery address removed.");
}

export async function setDefaultAddressAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser();
  const addressId = formText(formData, "addressId");
  if (!addressId) back("/account/addresses", "error", "Invalid address.");

  const supabase = await createClient();
  const { error: clearError } = await supabase
    .from("addresses")
    .update({ is_default: false })
    .eq("user_id", user.id);
  if (clearError) back("/account/addresses", "error", clearError.message);

  const { data, error } = await supabase
    .from("addresses")
    .update({ is_default: true })
    .eq("id", addressId)
    .eq("user_id", user.id)
    .select("id");
  if (error || !data || data.length === 0) {
    back("/account/addresses", "error", error?.message ?? "Address not found.");
  }
  back("/account/addresses", "notice", "Default delivery address updated.");
}

export async function updateProfileAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser();
  const parsed = profileSchema.safeParse({
    firstName: formText(formData, "firstName"),
    lastName: formText(formData, "lastName"),
    phone: formText(formData, "phone"),
    marketingConsent: formData.get("marketingConsent") === "on",
  });
  if (!parsed.success) {
    back("/account/profile", "error", parsed.error.issues[0]?.message ?? "Check your profile details.");
  }

  const preferredMarketInput = formText(formData, "preferredMarketId");
  let preferredMarket: { id: string; code: string; baseCurrencyCode: string; currencyCodes: string[] } | null = null;
  if (preferredMarketInput) {
    const markets = await getActiveMarkets();
    const match = markets.find((market) => market.id === preferredMarketInput);
    if (!match) {
      back("/account/profile", "error", "Select an available market preference.");
    }
    preferredMarket = {
      id: match.id,
      code: match.code,
      baseCurrencyCode: match.baseCurrencyCode,
      currencyCodes: match.currencies.map((item) => item.code),
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("customer_profiles").upsert({
    id: user.id,
    first_name: parsed.data.firstName,
    last_name: parsed.data.lastName,
    full_name: `${parsed.data.firstName} ${parsed.data.lastName}`.trim(),
    phone: parsed.data.phone || null,
    marketing_consent: parsed.data.marketingConsent,
    ...(preferredMarket
      ? { preferred_market_id: preferredMarket.id }
      : { preferred_market_id: null }),
  });
  if (error) back("/account/profile", "error", error.message);

  if (preferredMarket) {
    const cookieStore = await cookies();
    const options = { path: "/", maxAge: 60 * 60 * 24 * 180, sameSite: "lax" as const };
    cookieStore.set(MARKET_COOKIE_NAME, preferredMarket.code, options);
    const existingCurrency = cookieStore.get(CURRENCY_COOKIE_NAME)?.value;
    const nextCurrency = existingCurrency && preferredMarket.currencyCodes.includes(existingCurrency)
      ? existingCurrency
      : preferredMarket.baseCurrencyCode;
    cookieStore.set(CURRENCY_COOKIE_NAME, nextCurrency, options);
    revalidatePath("/", "layout");
  }
  back("/account/profile", "notice", preferredMarket ? "Profile and market preference updated." : "Profile updated.");
}

export async function markNotificationReadAction(formData: FormData): Promise<void> {
  const user = await requireAuthenticatedUser();
  const notificationId = formText(formData, "notificationId");
  if (!notificationId) back("/account/notifications", "error", "Invalid notification.");

  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("id", notificationId)
    .eq("user_id", user.id);
  if (error) back("/account/notifications", "error", error.message);
  back("/account/notifications", "notice", "Notification marked as read.");
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const user = await requireAuthenticatedUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .eq("is_read", false);
  if (error) back("/account/notifications", "error", error.message);
  back("/account/notifications", "notice", "All notifications marked as read.");
}

export async function acceptQuotationAction(formData: FormData): Promise<void> {
  await requireAuthenticatedUser();
  const quotationId = formText(formData, "quotationId");
  if (!quotationId) back("/account/requests", "error", "Invalid quotation.");

  const supabase = await createClient();
  const { data: quotation, error } = await supabase.rpc("accept_quotation_atomic", {
    p_quotation_id: quotationId,
  });
  if (error) back("/account/requests", "error", error.message);
  if (!quotation || quotation.status === "expired") {
    revalidatePath("/account/requests");
    back("/account/requests", "error", "This quotation has expired. Request an updated quotation to continue.");
  }
  revalidatePath("/account/orders");
  back("/account/requests", "notice", "Quotation accepted. Our team will confirm payment and procurement steps with you.");
}

export async function rejectQuotationAction(formData: FormData): Promise<void> {
  await requireAuthenticatedUser();
  const quotationId = formText(formData, "quotationId");
  if (!quotationId) back("/account/requests", "error", "Invalid quotation.");
  const reason = formText(formData, "reason").slice(0, 500) || null;

  const supabase = await createClient();
  const { error } = await supabase.rpc("reject_quotation_atomic", {
    p_quotation_id: quotationId,
    p_reason: reason,
  });
  if (error) back("/account/requests", "error", error.message);
  back("/account/requests", "notice", "Quotation declined.");
}

export async function startOrderPaymentAction(formData: FormData): Promise<void> {
  const user = await getAuthenticatedUser();
  const orderId = formText(formData, "orderId");
  if (!user) redirect(`/login?next=/account/orders${orderId ? `/${orderId}` : ""}`);
  if (!orderId) redirect("/account/orders?error=Invalid%20order.");

  const supabase = await createClient();
  const { data: order } = await supabase
    .from("orders")
    .select("id, order_number, total_kobo, currency_code, payment_status, status")
    .eq("id", orderId)
    .eq("customer_id", user.id)
    .maybeSingle();
  if (!order) redirect("/account/orders?error=Order%20not%20found.");
  if (order.payment_status === "paid" || order.payment_status === "refunded") {
    redirect(`/account/orders/${order.id}?notice=${encodeURIComponent("This order is already settled.")}`);
  }

  const { data: payment } = await supabase
    .from("payments")
    .select("id, payment_reference, provider, amount_kobo, currency_code, status")
    .eq("order_id", order.id)
    .eq("customer_id", user.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!payment) {
    redirect(`/account/orders/${order.id}?error=${encodeURIComponent("No pending payment is available for this order. Please contact the concierge.")}`);
  }
  if (payment.provider !== "paystack") {
    redirect(`/account/orders/${order.id}?error=${encodeURIComponent("This payment is confirmed manually by our finance team. Please contact the concierge with your payment reference.")}`);
  }
  if (!process.env.PAYSTACK_SECRET_KEY) {
    redirect(`/account/orders/${order.id}?error=${encodeURIComponent("Online card payment is not yet enabled on this deployment. Your order remains pending payment; contact our concierge to complete payment.")}`);
  }

  const headerStore = await headers();
  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ??
    `${headerStore.get("x-forwarded-proto") ?? "http"}://${headerStore.get("host") ?? "localhost:3000"}`;

  try {
    const initialized = await initializePaystackTransaction({
      email: user.email ?? "",
      amountMinor: BigInt(payment.amount_kobo),
      currency: payment.currency_code,
      reference: payment.payment_reference,
      callbackUrl: `${origin}/checkout/verify`,
      metadata: {
        order_id: order.id,
        order_number: order.order_number,
      },
    });

    const service = createServiceClient();
    await service
      .from("payments")
      .update({ authorization_url: initialized.authorizationUrl })
      .eq("id", payment.id);

    redirect(initialized.authorizationUrl);
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    redirect(`/account/orders/${order.id}?error=${encodeURIComponent("Payment could not be initialized. Your order remains pending payment; please try again or contact the concierge.")}`);
  }
}
