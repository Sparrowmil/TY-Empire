"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { resolveVariantPricesForMarket } from "@/lib/server/services/market-pricing";
import { getMarketContext } from "@/lib/server/services/markets";
import { getMarketPaymentOptions } from "@/lib/server/services/payment-adapters";
import { generatePaymentReference, initializePaystackTransaction } from "@/lib/server/services/paystack";
import { getShippingOptionsForMarket } from "@/lib/server/services/shipping";
import { calculateMarketTax } from "@/lib/server/services/tax";
import type { PaymentProvider, ProductType } from "@/lib/supabase/database.types";

function checkoutError(message: string): never {
  redirect(`/checkout?error=${encodeURIComponent(message)}`);
}

export async function placeOrderAction(formData: FormData): Promise<void> {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/checkout");
  if (!user.email) checkoutError("Your account needs an email address before checkout.");

  const addressId = String(formData.get("addressId") ?? "").trim();
  const shippingMethodId = String(formData.get("shippingMethodId") ?? "").trim();
  const paymentKey = String(formData.get("paymentOption") ?? "").trim();
  const notes = String(formData.get("customerNotes") ?? "").trim().slice(0, 1000) || null;

  if (!addressId) checkoutError("Select a delivery address before placing your order.");
  if (!shippingMethodId) checkoutError("Select a delivery option before placing your order.");
  if (!paymentKey) checkoutError("Select a payment method before placing your order.");

  const supabase = await createClient();
  const context = await getMarketContext();
  const currency = context.currency;

  const [{ data: address }, cartRes] = await Promise.all([
    supabase
      .from("addresses")
      .select("id, recipient_name, phone, street_line_1, street_line_2, landmark, city, lga, state, postal_code, country_code")
      .eq("id", addressId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("carts")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle(),
  ]);

  if (!address) checkoutError("Selected delivery address was not found.");
  if (!cartRes.data) checkoutError("Your cart is empty.");

  const { data: cartItems } = await supabase
    .from("cart_items")
    .select("id, variant_id, quantity")
    .eq("cart_id", cartRes.data.id);
  if (!cartItems || cartItems.length === 0) checkoutError("Your cart is empty.");

  const { data: variants } = await supabase
    .from("product_variants")
    .select("id, product_id, name, sku, unit_price_kobo, compare_at_price_kobo, is_active")
    .in("id", cartItems.map((item) => item.variant_id));
  const variantMap = new Map((variants ?? []).map((variant) => [variant.id, variant]));

  const productIds = Array.from(
    new Set((variants ?? []).map((variant) => variant.product_id)),
  );
  const { data: products } = await supabase
    .from("products")
    .select("id, name, product_type, status")
    .in("id", productIds)
    .eq("status", "active");
  const productMap = new Map((products ?? []).map((product) => [product.id, product]));

  const { prices, unavailableProductIds } = await resolveVariantPricesForMarket({
    market: context,
    variants: (variants ?? []).map((variant) => ({
      id: variant.id,
      productId: variant.product_id,
      unitPriceKobo: variant.unit_price_kobo,
      compareAtPriceKobo: variant.compare_at_price_kobo,
    })),
  });

  const orderItems: Array<{
    product_id: string;
    variant_id: string;
    product_name: string;
    variant_name: string;
    sku: string | null;
    unit_price_kobo: number;
    quantity: number;
    line_total_kobo: number;
    product_type: ProductType;
  }> = [];
  const types = new Set<ProductType>();
  let subtotalMinor = BigInt(0);

  for (const item of cartItems) {
    const variant = variantMap.get(item.variant_id);
    const product = variant ? productMap.get(variant.product_id) : undefined;
    const price = variant ? prices.get(variant.id) : undefined;
    if (!variant || !product || !variant.is_active || !price || unavailableProductIds.has(product.id)) {
      checkoutError("One or more cart items are unavailable or unpriced. Review your cart and try again.");
    }
    if (item.quantity <= 0 || item.quantity > 99) {
      checkoutError("One or more cart item quantities are invalid.");
    }
    const lineTotal = price.amountMinor * BigInt(item.quantity);
    subtotalMinor += lineTotal;
    types.add(product.product_type);
    orderItems.push({
      product_id: product.id,
      variant_id: variant.id,
      product_name: product.name,
      variant_name: variant.name,
      sku: variant.sku,
      unit_price_kobo: Number(price.amountMinor),
      quantity: item.quantity,
      line_total_kobo: Number(lineTotal),
      product_type: product.product_type,
    });
  }

  if (subtotalMinor <= BigInt(0)) checkoutError("Order total must be greater than zero.");

  const orderType =
    types.size > 1
      ? "hybrid"
      : types.has("import_on_demand")
        ? "import_on_demand"
        : "ready_stock";

  const [shippingOptions, paymentOptions] = await Promise.all([
    getShippingOptionsForMarket({
      marketId: context.market.id,
      currencyCode: currency.code,
      region: address.state,
      weightGrams: 0,
    }),
    getMarketPaymentOptions({
      marketId: context.market.id,
      currencyCode: currency.code,
    }),
  ]);

  const shippingOption = shippingOptions.find((option) => option.methodId === shippingMethodId);
  if (!shippingOption) {
    checkoutError("The selected delivery option is no longer available for this address.");
  }
  const shippingMinor = shippingOption.priceMinor;

  const [selectedProviderCode, selectedEnvironment, selectedAdapterKey] = paymentKey.split("|");
  const paymentOption = paymentOptions.find(
    (option) =>
      option.providerCode === selectedProviderCode &&
      option.environment === selectedEnvironment &&
      option.adapterKey === selectedAdapterKey,
  );
  if (!paymentOption || paymentOption.adapterKey === "manual_adjustment") {
    checkoutError("The selected payment method is no longer available.");
  }
  const isOnlinePaystack = paymentOption.adapterKey === "paystack";
  if (!isOnlinePaystack && paymentOption.adapterKey !== "manual_bank_transfer") {
    checkoutError("The selected payment method is not enabled for checkout.");
  }
  const provider: PaymentProvider = isOnlinePaystack ? "paystack" : "bank_transfer";

  const tax = await calculateMarketTax({
    marketId: context.market.id,
    countryCode: address.country_code || context.market.countryCode,
    region: address.state,
    goodsMinor: subtotalMinor,
    shippingMinor,
  });
  const taxMinor = tax.configured ? tax.taxMinor : BigInt(0);
  const totalMinor = subtotalMinor + shippingMinor + taxMinor;
  if (totalMinor <= BigInt(0)) checkoutError("Order total must be greater than zero.");

  const deliverySnapshot = {
    recipient_name: address.recipient_name,
    phone: address.phone,
    street_line_1: address.street_line_1,
    street_line_2: address.street_line_2,
    landmark: address.landmark,
    city: address.city,
    lga: address.lga,
    state: address.state,
    postal_code: address.postal_code,
    country_code: address.country_code,
  };

  const paymentReference = generatePaymentReference("TYE");
  const service = createServiceClient();
  const { data: created, error } = await service.rpc("create_checkout_order", {
    p_customer_id: user.id,
    p_market_id: context.market.id,
    p_currency_code: currency.code,
    p_order_type: orderType,
    p_customer_email: user.email,
    p_customer_phone: address.phone,
    p_delivery_address: deliverySnapshot,
    p_subtotal_kobo: Number(subtotalMinor),
    p_shipping_kobo: Number(shippingMinor),
    p_tax_kobo: Number(taxMinor),
    p_total_kobo: Number(totalMinor),
    p_items: orderItems,
    p_payment_provider: provider,
    p_payment_reference: paymentReference,
    p_customer_notes: notes,
  });

  if (error || !created) {
    checkoutError(error?.message ?? "We could not place your order. Please review your cart and try again.");
  }

  const result = created as {
    order_id?: string;
    payment_reference?: string;
  };
  if (!result.order_id) checkoutError("Order was created but could not be confirmed. Please contact support.");

  try {
    const baseCurrency = context.market.baseCurrencyCode;
    const involvedCurrencies = Array.from(new Set([currency.code, baseCurrency]));
    const { data: rateRows } = await service
      .from("exchange_rates")
      .select("base_currency_code, quote_currency_code, rate, source, effective_at")
      .in("base_currency_code", involvedCurrencies)
      .in("quote_currency_code", involvedCurrencies)
      .order("effective_at", { ascending: false })
      .limit(12);
    const rateReferences = (rateRows ?? []).map((row) => ({
      baseCurrencyCode: row.base_currency_code,
      quoteCurrencyCode: row.quote_currency_code,
      rate: String(row.rate),
      source: row.source,
      effectiveAt: row.effective_at,
    }));
    const { error: snapshotError } = await service
      .from("order_pricing_snapshots")
      .insert(
        {
          order_id: result.order_id,
          market_id: context.market.id,
          order_currency_code: currency.code,
          payment_currency_code: currency.code,
          payment_provider_code: paymentOption.providerCode,
          settlement_currency_code: null,
          exchange_rate: null,
          exchange_rate_source: null,
          fx_snapshot: {
            captured_at: new Date().toISOString(),
            market_code: context.market.code,
            market_country_code: context.market.countryCode,
            base_currency_code: baseCurrency,
            display_currency_code: currency.code,
            display_currency_exponent: currency.minorUnitExponent,
            tax_configured: tax.configured,
            tax_estimated: tax.estimated,
            tax_lines: tax.lines.map((line) => ({
              name: line.name,
              tax_type: line.taxType,
              rate_basis_points: line.rateBasisPoints,
              taxable_minor: String(line.taxableMinor),
              tax_minor: String(line.taxMinor),
              is_estimated: line.isEstimated,
            })),
            destination_country_code: address.country_code || context.market.countryCode,
            rate_references: rateReferences,
            note: "Prices were resolved from active market price records. Original order currency and amounts are preserved; settlement currency is not asserted unless confirmed by the payment provider.",
          },
          items_snapshot: orderItems.map((item) => ({
            product_id: item.product_id,
            variant_id: item.variant_id,
            product_name: item.product_name,
            variant_name: item.variant_name,
            sku: item.sku,
            product_type: item.product_type,
            quantity: item.quantity,
            unit_price_minor: String(item.unit_price_kobo),
            line_total_minor: String(item.line_total_kobo),
            currency_code: currency.code,
          })),
        },
      );
    if (snapshotError) {
      console.error("order_pricing_snapshots insert failed", snapshotError.message);
    }
  } catch (snapshotFailure) {
    console.error("order_pricing_snapshots insert threw", snapshotFailure);
  }

  revalidatePath("/cart");
  revalidatePath("/account/orders");
  revalidatePath("/account");
  revalidatePath("/checkout");

  if (isOnlinePaystack && process.env.PAYSTACK_SECRET_KEY) {
    const headerStore = await headers();
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ??
      `${headerStore.get("x-forwarded-proto") ?? "http"}://${headerStore.get("host") ?? "localhost:3000"}`;
    try {
      const initialized = await initializePaystackTransaction({
        email: user.email,
        amountMinor: totalMinor,
        currency: currency.code,
        reference: result.payment_reference ?? paymentReference,
        callbackUrl: `${origin}/checkout/verify`,
        metadata: {
          order_id: result.order_id,
          market_id: context.market.id,
        },
      });
      await service
        .from("payments")
        .update({ authorization_url: initialized.authorizationUrl })
        .eq("payment_reference", result.payment_reference ?? paymentReference);
      redirect(initialized.authorizationUrl);
    } catch (error) {
      if (error && typeof error === "object" && "digest" in error) throw error;
      redirect(
        `/account/orders/${result.order_id}?notice=${encodeURIComponent(
          "Order placed. Online payment could not be initialized, so the order remains pending payment. You can retry payment from this page or contact the concierge.",
        )}`,
      );
    }
  }

  const message = isOnlinePaystack
    ? "Order placed. Online payment is not yet enabled on this deployment, so your order remains pending payment. Contact the concierge to complete payment."
    : "Order placed. Our finance team will confirm your bank transfer using the payment reference shown below.";
  redirect(`/account/orders/${result.order_id}?notice=${encodeURIComponent(message)}`);
}

export type PaystackCheckoutCartItem = {
  variantId: string;
  quantity: number;
};

export type PaystackCheckoutCustomerDetails = {
  addressId: string;
  shippingMethodId: string;
  customerNotes?: string | null;
};

export type InitializePaystackCheckoutResult =
  | {
      ok: true;
      orderId: string;
      paymentReference: string;
      authorizationUrl: string;
      totalKobo: string;
    }
  | { ok: false; error: string; orderId?: string };

/**
 * Direct Paystack checkout used by server callers that already hold cart items
 * and a saved Nigerian delivery address. Prices are always resolved from
 * authoritative Postgres variant/market price records, never from client input.
 */
export async function initializePaystackCheckout(
  cartItems: PaystackCheckoutCartItem[],
  customerDetails: PaystackCheckoutCustomerDetails,
): Promise<InitializePaystackCheckoutResult> {
  const user = await getAuthenticatedUser();
  if (!user) {
    return { ok: false, error: "Sign in to continue to secure Paystack checkout." };
  }
  if (!user.email) {
    return { ok: false, error: "Your account needs an email address before checkout." };
  }
  if (!process.env.PAYSTACK_SECRET_KEY) {
    return {
      ok: false,
      error:
        "Online card payment is not yet enabled on this deployment. Your order was not charged; contact the concierge to complete payment.",
    };
  }

  if (!Array.isArray(cartItems) || cartItems.length === 0) {
    return { ok: false, error: "Your cart is empty." };
  }
  if (cartItems.length > 50) {
    return { ok: false, error: "Too many distinct cart items for one checkout." };
  }

  const mergedQuantities = new Map<string, number>();
  for (const item of cartItems) {
    const variantId = typeof item?.variantId === "string" ? item.variantId.trim() : "";
    const quantity = Number(item?.quantity);
    if (!variantId) {
      return { ok: false, error: "One or more cart items are invalid." };
    }
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 99) {
      return { ok: false, error: "One or more cart item quantities are invalid." };
    }
    const nextQuantity = (mergedQuantities.get(variantId) ?? 0) + quantity;
    if (nextQuantity > 99) {
      return { ok: false, error: "Cart item quantity cannot exceed 99." };
    }
    mergedQuantities.set(variantId, nextQuantity);
  }

  const addressId =
    typeof customerDetails?.addressId === "string" ? customerDetails.addressId.trim() : "";
  const shippingMethodId =
    typeof customerDetails?.shippingMethodId === "string"
      ? customerDetails.shippingMethodId.trim()
      : "";
  const notes =
    typeof customerDetails?.customerNotes === "string"
      ? customerDetails.customerNotes.trim().slice(0, 1000) || null
      : null;
  if (!addressId) {
    return { ok: false, error: "Select a delivery address before placing your order." };
  }
  if (!shippingMethodId) {
    return { ok: false, error: "Select a delivery option before placing your order." };
  }

  const supabase = await createClient();
  const context = await getMarketContext();
  const currency = context.currency;

  const { data: address } = await supabase
    .from("addresses")
    .select("id, recipient_name, phone, street_line_1, street_line_2, landmark, city, lga, state, postal_code, country_code")
    .eq("id", addressId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!address) {
    return { ok: false, error: "Selected delivery address was not found." };
  }

  const variantIds = Array.from(mergedQuantities.keys());
  const { data: variants } = await supabase
    .from("product_variants")
    .select("id, product_id, name, sku, unit_price_kobo, compare_at_price_kobo, is_active")
    .in("id", variantIds);
  const variantMap = new Map((variants ?? []).map((variant) => [variant.id, variant]));

  const productIds = Array.from(
    new Set((variants ?? []).map((variant) => variant.product_id)),
  );
  const { data: products } =
    productIds.length > 0
      ? await supabase
          .from("products")
          .select("id, name, product_type, status")
          .in("id", productIds)
          .eq("status", "active")
      : { data: [] };
  const productMap = new Map((products ?? []).map((product) => [product.id, product]));

  const { prices, unavailableProductIds } = await resolveVariantPricesForMarket({
    market: context,
    variants: (variants ?? []).map((variant) => ({
      id: variant.id,
      productId: variant.product_id,
      unitPriceKobo: variant.unit_price_kobo,
      compareAtPriceKobo: variant.compare_at_price_kobo,
    })),
  });

  const orderItems: Array<{
    product_id: string;
    variant_id: string;
    product_name: string;
    variant_name: string;
    sku: string | null;
    unit_price_kobo: number;
    quantity: number;
    line_total_kobo: number;
    product_type: ProductType;
  }> = [];
  const types = new Set<ProductType>();
  let subtotalMinor = BigInt(0);

  for (const [variantId, quantity] of mergedQuantities.entries()) {
    const variant = variantMap.get(variantId);
    const product = variant ? productMap.get(variant.product_id) : undefined;
    const price = variant ? prices.get(variant.id) : undefined;
    if (!variant || !product || !variant.is_active || !price || unavailableProductIds.has(product.id)) {
      return {
        ok: false,
        error: "One or more cart items are unavailable or unpriced. Review your cart and try again.",
      };
    }
    const lineTotal = price.amountMinor * BigInt(quantity);
    subtotalMinor += lineTotal;
    types.add(product.product_type);
    orderItems.push({
      product_id: product.id,
      variant_id: variant.id,
      product_name: product.name,
      variant_name: variant.name,
      sku: variant.sku,
      unit_price_kobo: Number(price.amountMinor),
      quantity,
      line_total_kobo: Number(lineTotal),
      product_type: product.product_type,
    });
  }

  if (subtotalMinor <= BigInt(0)) {
    return { ok: false, error: "Order total must be greater than zero." };
  }

  const orderType =
    types.size > 1
      ? "hybrid"
      : types.has("import_on_demand")
        ? "import_on_demand"
        : "ready_stock";

  const [shippingOptions, paymentOptions] = await Promise.all([
    getShippingOptionsForMarket({
      marketId: context.market.id,
      currencyCode: currency.code,
      region: address.state,
      weightGrams: 0,
    }),
    getMarketPaymentOptions({
      marketId: context.market.id,
      currencyCode: currency.code,
    }),
  ]);

  const shippingOption = shippingOptions.find((option) => option.methodId === shippingMethodId);
  if (!shippingOption) {
    return {
      ok: false,
      error: "The selected delivery option is no longer available for this address.",
    };
  }
  const shippingMinor = shippingOption.priceMinor;

  const paymentOption = paymentOptions.find(
    (option) =>
      option.providerCode.toLowerCase() === "paystack" &&
      option.adapterKey === "paystack",
  );
  if (!paymentOption) {
    return {
      ok: false,
      error: "Paystack is not available for this market yet. Contact the concierge to complete payment.",
    };
  }

  const tax = await calculateMarketTax({
    marketId: context.market.id,
    countryCode: address.country_code || context.market.countryCode,
    region: address.state,
    goodsMinor: subtotalMinor,
    shippingMinor,
  });
  const taxMinor = tax.configured ? tax.taxMinor : BigInt(0);
  const totalMinor = subtotalMinor + shippingMinor + taxMinor;
  if (totalMinor <= BigInt(0)) {
    return { ok: false, error: "Order total must be greater than zero." };
  }

  const deliverySnapshot = {
    recipient_name: address.recipient_name,
    phone: address.phone,
    street_line_1: address.street_line_1,
    street_line_2: address.street_line_2,
    landmark: address.landmark,
    city: address.city,
    lga: address.lga,
    state: address.state,
    postal_code: address.postal_code,
    country_code: address.country_code,
  };

  const paymentReference = generatePaymentReference("TYE");
  const service = createServiceClient();
  const { data: created, error } = await service.rpc("create_checkout_order", {
    p_customer_id: user.id,
    p_market_id: context.market.id,
    p_currency_code: currency.code,
    p_order_type: orderType,
    p_customer_email: user.email,
    p_customer_phone: address.phone,
    p_delivery_address: deliverySnapshot,
    p_subtotal_kobo: Number(subtotalMinor),
    p_shipping_kobo: Number(shippingMinor),
    p_tax_kobo: Number(taxMinor),
    p_total_kobo: Number(totalMinor),
    p_items: orderItems,
    p_payment_provider: "paystack",
    p_payment_reference: paymentReference,
    p_customer_notes: notes,
  });
  if (error || !created) {
    return {
      ok: false,
      error: error?.message ?? "We could not place your order. Please review your cart and try again.",
    };
  }

  const result = created as { order_id?: string; payment_reference?: string };
  if (!result.order_id) {
    return {
      ok: false,
      error: "Order was created but could not be confirmed. Please contact support.",
    };
  }
  const orderId = result.order_id;
  const reference = result.payment_reference ?? paymentReference;

  try {
    const baseCurrency = context.market.baseCurrencyCode;
    const involvedCurrencies = Array.from(new Set([currency.code, baseCurrency]));
    const { data: rateRows } = await service
      .from("exchange_rates")
      .select("base_currency_code, quote_currency_code, rate, source, effective_at")
      .in("base_currency_code", involvedCurrencies)
      .in("quote_currency_code", involvedCurrencies)
      .order("effective_at", { ascending: false })
      .limit(12);
    const rateReferences = (rateRows ?? []).map((row) => ({
      baseCurrencyCode: row.base_currency_code,
      quoteCurrencyCode: row.quote_currency_code,
      rate: String(row.rate),
      source: row.source,
      effectiveAt: row.effective_at,
    }));
    const { error: snapshotError } = await service.from("order_pricing_snapshots").insert({
      order_id: orderId,
      market_id: context.market.id,
      order_currency_code: currency.code,
      payment_currency_code: currency.code,
      payment_provider_code: paymentOption.providerCode,
      settlement_currency_code: null,
      exchange_rate: null,
      exchange_rate_source: null,
      fx_snapshot: {
        captured_at: new Date().toISOString(),
        market_code: context.market.code,
        market_country_code: context.market.countryCode,
        base_currency_code: baseCurrency,
        display_currency_code: currency.code,
        display_currency_exponent: currency.minorUnitExponent,
        tax_configured: tax.configured,
        tax_estimated: tax.estimated,
        tax_lines: tax.lines.map((line) => ({
          name: line.name,
          tax_type: line.taxType,
          rate_basis_points: line.rateBasisPoints,
          taxable_minor: String(line.taxableMinor),
          tax_minor: String(line.taxMinor),
          is_estimated: line.isEstimated,
        })),
        destination_country_code: address.country_code || context.market.countryCode,
        rate_references: rateReferences,
        note: "Prices were resolved from active market price records. Original order currency and amounts are preserved; settlement currency is not asserted unless confirmed by the payment provider.",
      },
      items_snapshot: orderItems.map((item) => ({
        product_id: item.product_id,
        variant_id: item.variant_id,
        product_name: item.product_name,
        variant_name: item.variant_name,
        sku: item.sku,
        product_type: item.product_type,
        quantity: item.quantity,
        unit_price_minor: String(item.unit_price_kobo),
        line_total_minor: String(item.line_total_kobo),
        currency_code: currency.code,
      })),
    });
    if (snapshotError) {
      console.error("order_pricing_snapshots insert failed", snapshotError.message);
    }
  } catch (snapshotFailure) {
    console.error("order_pricing_snapshots insert threw", snapshotFailure);
  }

  revalidatePath("/cart");
  revalidatePath("/account/orders");
  revalidatePath("/account");
  revalidatePath("/checkout");

  try {
    const headerStore = await headers();
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ??
      `${headerStore.get("x-forwarded-proto") ?? "http"}://${headerStore.get("host") ?? "localhost:3000"}`;
    const initialized = await initializePaystackTransaction({
      email: user.email,
      amountMinor: totalMinor,
      currency: currency.code,
      reference,
      callbackUrl: `${origin}/checkout/verify`,
      metadata: {
        order_id: orderId,
        market_id: context.market.id,
      },
    });
    await service
      .from("payments")
      .update({ authorization_url: initialized.authorizationUrl })
      .eq("payment_reference", reference);

    return {
      ok: true,
      orderId,
      paymentReference: reference,
      authorizationUrl: initialized.authorizationUrl,
      totalKobo: totalMinor.toString(),
    };
  } catch (initError) {
    return {
      ok: false,
      orderId,
      error: `${
        initError instanceof Error ? initError.message : "Paystack could not be initialized."
      } Order ${reference} was created and remains pending payment; retry payment from your order page.`,
    };
  }
}
