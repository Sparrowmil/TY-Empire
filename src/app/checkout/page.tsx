import Link from "next/link";
import { redirect } from "next/navigation";
import { placeOrderAction } from "@/app/checkout/actions";
import { PlaceOrderButton } from "@/components/checkout/place-order-button";
import { SiteShell } from "@/components/site-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMoney } from "@/lib/currency";
import { BRAND } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { resolveVariantPricesForMarket } from "@/lib/server/services/market-pricing";
import { getMarketContext } from "@/lib/server/services/markets";
import { getMarketPaymentOptions } from "@/lib/server/services/payment-adapters";
import { getShippingOptionsForMarket } from "@/lib/server/services/shipping";
import { calculateMarketTax } from "@/lib/server/services/tax";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ addressId?: string; error?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login?next=/checkout");
  }
  const { addressId: requestedAddressId, error } = await searchParams;

  const supabase = await createClient();
  const context = await getMarketContext();
  const [cartRes, addressesRes] = await Promise.all([
    supabase
      .from("carts")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle(),
    supabase
      .from("addresses")
      .select("id, label, recipient_name, street_line_1, city, state, phone, is_default, country_code")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false }),
  ]);

  const itemsRes = cartRes.data
    ? await supabase
        .from("cart_items")
        .select("id, variant_id, quantity")
        .eq("cart_id", cartRes.data.id)
    : { data: [] };

  const rawItems = itemsRes.data ?? [];
  if (rawItems.length === 0) {
    return (
      <SiteShell>
        <EmptyState
          eyebrow="Checkout"
          title="No items ready for checkout"
          description="Add ready-stock products or import-on-demand items to your cart before proceeding to checkout."
          actionLabel="Browse Shop"
          actionHref="/shop"
        />
      </SiteShell>
    );
  }

  const { data: variants } = await supabase
    .from("product_variants")
    .select("id, product_id, name, unit_price_kobo, compare_at_price_kobo")
    .in("id", rawItems.map((i) => i.variant_id));

  const { prices, unavailableProductIds } = await resolveVariantPricesForMarket({
    market: context,
    variants: (variants ?? []).map((v) => ({
      id: v.id,
      productId: v.product_id,
      unitPriceKobo: v.unit_price_kobo,
      compareAtPriceKobo: v.compare_at_price_kobo,
    })),
  });

  const variantMap = new Map((variants ?? []).map((v) => [v.id, v]));
  const productIds = Array.from(new Set((variants ?? []).map((v) => v.product_id)));
  const { data: products } = await supabase
    .from("products")
    .select("id, name")
    .in("id", productIds.length > 0 ? productIds : ["00000000-0000-0000-0000-000000000000"]);
  const productNameMap = new Map((products ?? []).map((p) => [p.id, p.name]));

  let subtotalMinor = BigInt(0);
  const unpricedItems: typeof rawItems = [];
  const pricedItems: Array<{
    id: string;
    productName: string;
    variantName: string;
    quantity: number;
    lineTotal: bigint;
  }> = [];
  for (const item of rawItems) {
    const variant = variantMap.get(item.variant_id);
    const price = variant ? prices.get(variant.id) : undefined;
    if (variant && price && !unavailableProductIds.has(variant.product_id)) {
      const lineTotal = price.amountMinor * BigInt(item.quantity);
      subtotalMinor += lineTotal;
      pricedItems.push({
        id: item.id,
        productName: productNameMap.get(variant.product_id) ?? "Product",
        variantName: variant.name,
        quantity: item.quantity,
        lineTotal,
      });
    } else {
      unpricedItems.push(item);
    }
  }

  const currency = context.currency;
  const addresses = addressesRes.data ?? [];

  if (unpricedItems.length > 0) {
    return (
      <SiteShell>
        <div className="mx-auto max-w-xl border border-line bg-pure p-8 text-center">
          <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
            Checkout
          </p>
          <h1 className="mt-2 font-serif text-3xl text-charcoal">
            Some items need attention before payment
          </h1>
          <p className="mt-3 text-sm leading-6 text-stone">
            {unpricedItems.length} item
            {unpricedItems.length === 1 ? " is" : "s are"} unavailable or not
            priced in {currency.code} for {context.market.name}. Review your cart
            or switch market/currency in the header.
          </p>
          <Link
            href="/cart"
            className="mt-6 inline-flex border border-charcoal bg-charcoal px-6 py-3 text-xs font-semibold tracking-[0.14em] text-pure uppercase"
          >
            Back to Cart
          </Link>
        </div>
      </SiteShell>
    );
  }

  const defaultAddress = addresses.find((addr) => addr.is_default) ?? addresses[0] ?? null;
  const selectedAddress =
    addresses.find((addr) => addr.id === requestedAddressId) ?? defaultAddress;
  const destinationRegion = selectedAddress?.state ?? null;

  const [shippingOptions, allPaymentOptions] = await Promise.all([
    getShippingOptionsForMarket({
      marketId: context.market.id,
      currencyCode: currency.code,
      region: destinationRegion,
      weightGrams: 0,
    }),
    getMarketPaymentOptions({
      marketId: context.market.id,
      currencyCode: currency.code,
    }),
  ]);

  const paymentOptions = allPaymentOptions.filter(
    (option) => option.adapterKey === "paystack" || option.adapterKey === "manual_bank_transfer",
  );
  const selectedShipping = shippingOptions[0] ?? null;
  const selectedPayment = paymentOptions[0] ?? null;
  const tax = await calculateMarketTax({
    marketId: context.market.id,
    countryCode: selectedAddress?.country_code || context.market.countryCode,
    region: destinationRegion,
    goodsMinor: subtotalMinor,
    shippingMinor: selectedShipping?.priceMinor ?? BigInt(0),
  });
  const canPlaceOrder = Boolean(selectedAddress && selectedShipping && selectedPayment);

  return (
    <SiteShell>
      <div className="mb-10">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
          Checkout
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
          Review &amp; Pay
        </h1>
        <p className="mt-3 text-xs text-stone">
          Shopping in {context.market.name} · {currency.name} ({currency.code})
        </p>
      </div>

      {error ? (
        <p role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      <form action={placeOrderAction} className="grid gap-10 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <div className="border border-line bg-pure p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-2xl text-charcoal">Delivery Address</h2>
              <Link href="/account/addresses" className="text-xs font-semibold text-bronze underline">
                Manage Addresses
              </Link>
            </div>

            {addresses.length === 0 ? (
              <p className="mt-4 text-sm text-stone">
                You haven&apos;t added a delivery address yet. Please add one in{" "}
                <Link href="/account/addresses" className="text-bronze underline">
                  Account Addresses
                </Link>{" "}
                before placing your order.
              </p>
            ) : (
              <>
                <input type="hidden" name="addressId" value={selectedAddress?.id ?? ""} />
                <p className="mt-2 text-xs text-stone">
                  Selected address sets the delivery zone and rates. Choose another address to recalculate.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {addresses.map((addr) => {
                    const isSelected = selectedAddress?.id === addr.id;
                    return (
                      <Link
                        key={addr.id}
                        href={`/checkout?addressId=${addr.id}`}
                        className={`block border p-4 text-xs leading-5 transition-colors ${
                          isSelected ? "border-charcoal bg-ivory/40" : "border-line hover:border-champagne"
                        }`}
                      >
                        <p className="font-semibold text-charcoal">
                          {addr.label || addr.recipient_name}
                          {addr.is_default ? " (Default)" : ""}
                          {isSelected ? " · Selected" : ""}
                        </p>
                        <p className="text-stone">{addr.recipient_name}</p>
                        <p className="text-stone">{addr.street_line_1}</p>
                        <p className="text-stone">
                          {addr.city}, {addr.state} · {addr.country_code}
                        </p>
                        <p className="text-stone">{addr.phone}</p>
                      </Link>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="border border-line bg-pure p-6">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-bronze uppercase">
              Delivery Options
            </p>
            {shippingOptions.length === 0 ? (
              <p className="mt-3 text-sm leading-6 text-stone">
                No configured delivery rate applies to{" "}
                {destinationRegion ?? "this destination"} in {currency.code} yet.
                Checkout will open once a delivery rate is configured for this destination.
              </p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {shippingOptions.map((option, index) => (
                  <li key={option.methodId} className="border-b border-line/60 pb-2 last:border-b-0 last:pb-0">
                    <label className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
                      <span className="flex items-start gap-2 text-charcoal">
                        <input
                          type="radio"
                          name="shippingMethodId"
                          value={option.methodId}
                          defaultChecked={index === 0}
                          className="mt-1 h-3.5 w-3.5 accent-espresso"
                        />
                        <span>
                          {option.methodName}
                          <span className="block text-xs text-stone">
                            {option.zoneName}
                            {option.estimatedDaysMin !== null || option.estimatedDaysMax !== null
                              ? ` · ${option.estimatedDaysMin ?? 1}–${option.estimatedDaysMax ?? option.estimatedDaysMin ?? 1} days`
                              : ""}
                            {option.incoterm ? ` · ${option.incoterm}` : ""}
                          </span>
                        </span>
                      </span>
                      <span className="font-semibold text-charcoal">
                        {formatMoney(option.priceMinor, currency)}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-stone">
              Rates are taken from configured shipping tables for{" "}
              {destinationRegion ?? "the default destination zone"}; no
              quotations are estimated by the platform.
            </p>
          </div>

          <div className="border border-champagne bg-pure p-6">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-bronze uppercase">
              Payment Methods · {currency.code}
            </p>
            <h2 className="mt-2 font-serif text-2xl text-charcoal">
              {paymentOptions.length > 0
                ? `${paymentOptions.length} configured for ${context.market.name}`
                : `No payment provider enabled yet`}
            </h2>
            {paymentOptions.length > 0 ? (
              <ul className="mt-4 space-y-2 text-sm">
                {paymentOptions.map((option, index) => (
                  <li
                    key={`${option.providerCode}-${option.environment}`}
                    className="border-b border-line/60 pb-2 last:border-b-0 last:pb-0"
                  >
                    <label className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
                      <span className="flex items-start gap-2 text-charcoal">
                        <input
                          type="radio"
                          name="paymentOption"
                          value={`${option.providerCode}|${option.environment}|${option.adapterKey}`}
                          defaultChecked={index === 0}
                          className="mt-1 h-3.5 w-3.5 accent-espresso"
                        />
                        <span>
                          {option.providerName}
                          <span className="block text-xs text-stone">
                            {option.supportsOnlineCheckout
                              ? "Online checkout"
                              : "Manual confirmation by our finance team"}
                          </span>
                        </span>
                      </span>
                      <span className="text-xs font-semibold tracking-[0.12em] text-bronze uppercase">
                        {option.environment} · {option.status}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm leading-6 text-stone">
                No payment provider is enabled for {currency.code} in{" "}
                {context.market.name}. Checkout will become available once a
                provider configuration is approved for this market.
              </p>
            )}
            <p className="mt-3 text-xs leading-5 text-stone">
              Payment initialization and verification run server-side. Browser
              redirects are never trusted as payment confirmation.
            </p>
          </div>

          <div className="border border-line bg-pure p-6">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
                Order Notes (optional)
              </span>
              <textarea
                name="customerNotes"
                rows={2}
                placeholder="Delivery instructions, gift note, or preferred contact time."
                className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
              />
            </label>
          </div>
        </div>

        <aside className="h-fit border border-line bg-pure p-6 lg:sticky lg:top-[140px]">
          <h2 className="font-serif text-2xl text-charcoal">Order Summary</h2>
          <ul className="mt-4 max-h-52 space-y-2 overflow-y-auto border-b border-line pb-4 text-xs">
            {pricedItems.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3">
                <span className="text-charcoal">
                  {item.productName}
                  <span className="block text-stone">
                    {item.variantName} · Qty {item.quantity}
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-charcoal">
                  {formatMoney(item.lineTotal, currency)}
                </span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-3 border-b border-line pb-5 text-sm">
            <div className="flex justify-between">
              <dt className="text-stone">Items ({rawItems.length})</dt>
              <dd className="font-semibold text-charcoal">{formatMoney(subtotalMinor, currency)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone">Currency</dt>
              <dd className="text-charcoal">
                {currency.code} ({currency.symbol})
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone">Delivery</dt>
              <dd className="text-right text-charcoal">
                {selectedShipping
                  ? `${formatMoney(selectedShipping.priceMinor, currency)} · ${selectedShipping.methodName}`
                  : "Pending configuration"}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone">Tax</dt>
              <dd className="text-right text-charcoal">
                {tax.configured
                  ? `${formatMoney(tax.taxMinor, currency)}${tax.estimated ? " (estimated)" : ""}`
                  : "No tax rules configured"}
              </dd>
            </div>
          </dl>
          <p className="mt-4 text-xs leading-5 text-stone">
            Totals are recalculated authoritatively on our server when the order
            is created. By proceeding, you agree to our{" "}
            <Link href="/policies/terms" className="text-bronze underline">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href="/policies/returns" className="text-bronze underline">
              Returns Policy
            </Link>
            .
          </p>
          {canPlaceOrder ? (
            <PlaceOrderButton />
          ) : (
            <div className="mt-5 space-y-3">
              <button
                type="button"
                disabled
                className="w-full cursor-not-allowed rounded-full bg-charcoal/30 px-6 py-3 text-xs font-semibold tracking-[0.12em] text-pure uppercase"
              >
                Place Order
              </button>
              <p className="text-[11px] leading-5 text-stone">
                {!selectedAddress
                  ? "Add a delivery address to continue."
                  : !selectedShipping
                    ? "Delivery must be configured for this destination before ordering."
                    : "A payment method must be enabled for this market before ordering."}
              </p>
            </div>
          )}
          <p className="mt-3 text-center text-[11px] text-stone">
            Need help?{" "}
            <a href={BRAND.whatsappUrl} target="_blank" rel="noreferrer" className="font-semibold text-bronze underline">
              WhatsApp {BRAND.phone}
            </a>
          </p>
        </aside>
      </form>
    </SiteShell>
  );
}
