import { ShoppingBag, Trash2 } from "lucide-react";
import Link from "next/link";
import { removeCartItem, updateCartItemQuantity } from "@/app/cart/actions";
import { SiteShell } from "@/components/site-shell";
import { Badge } from "@/components/ui/badge";
import { buttonStyles } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMoney } from "@/lib/currency";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { resolveVariantPricesForMarket } from "@/lib/server/services/market-pricing";
import { getMarketContext } from "@/lib/server/services/markets";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function CartPage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    return (
      <SiteShell>
        <EmptyState
          icon={<ShoppingBag className="h-8 w-8" strokeWidth={1.5} />}
          eyebrow="Shopping Cart"
          title="Sign in to view your cart"
          description="Your cart syncs securely to your TY Empire account so ready-stock and import-on-demand items stay with you across devices."
          actionLabel="Sign In"
          actionHref="/login?next=/cart"
        />
      </SiteShell>
    );
  }

  const supabase = await createClient();
  const context = await getMarketContext();
  const { data: cart } = await supabase
    .from("carts")
    .select("id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  const itemsRes = cart
    ? await supabase
        .from("cart_items")
        .select("id, variant_id, quantity")
        .eq("cart_id", cart.id)
    : { data: [] };

  const rawItems = itemsRes.data ?? [];

  if (rawItems.length === 0) {
    return (
      <SiteShell>
        <div className="mb-8">
          <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
            Your Bag
          </p>
          <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
            Shopping Cart
          </h1>
        </div>
        <EmptyState
          icon={<ShoppingBag className="h-8 w-8" strokeWidth={1.5} />}
          title="Your cart is empty"
          description="Explore ready-stock essentials or submit an Import-for-Me sourcing brief."
          actionLabel="Explore the Shop"
          actionHref="/shop"
        />
      </SiteShell>
    );
  }

  const variantIds = rawItems.map((i) => i.variant_id);
  const { data: variants } = await supabase
    .from("product_variants")
    .select("id, product_id, name, sku, unit_price_kobo, compare_at_price_kobo")
    .in("id", variantIds);

  const productIds = Array.from(new Set((variants ?? []).map((v) => v.product_id)));
  const { data: products } = await supabase
    .from("products")
    .select("id, name, slug, product_type")
    .in("id", productIds);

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
  const productMap = new Map((products ?? []).map((p) => [p.id, p]));
  const currency = context.currency;

  const enriched = rawItems
    .map((item) => {
      const variant = variantMap.get(item.variant_id);
      if (!variant) return null;
      const product = productMap.get(variant.product_id);
      if (!product) return null;
      const price = prices.get(variant.id) ?? null;
      const unavailable = unavailableProductIds.has(product.id);
      const lineTotal =
        price !== null ? price.amountMinor * BigInt(item.quantity) : null;
      return {
        id: item.id,
        quantity: item.quantity,
        variant,
        product,
        price,
        unavailable,
        lineTotal,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const subtotalMinor = enriched.reduce(
    (sum, item) => sum + (item.lineTotal ?? BigInt(0)),
    BigInt(0),
  );
  const hasBlockingItems = enriched.some((item) => item.lineTotal === null);

  return (
    <SiteShell>
      <div className="mb-10">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
          Your Bag
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
          Shopping Cart
        </h1>
        <p className="mt-3 text-xs text-stone">
          Shopping in {context.market.name} · Prices in {currency.name} (
          {currency.code})
        </p>
      </div>

      <div className="grid gap-10 lg:grid-cols-[1fr_360px]">
        <div className="divide-y divide-line border border-line bg-pure">
          {enriched.map(({ id, quantity, variant, product, price, unavailable, lineTotal }) => (
            <div key={id} className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Badge variant={product.product_type === "import_on_demand" ? "import" : "ready"}>
                  {product.product_type === "import_on_demand" ? "Import on Demand" : "Ready Stock"}
                </Badge>
                <Link
                  href={`/product/${product.slug}`}
                  className="mt-2 block font-serif text-2xl text-charcoal hover:text-bronze"
                >
                  {product.name}
                </Link>
                <p className="text-xs text-stone">
                  {variant.name} · SKU {variant.sku}
                  {price !== null
                    ? ` · ${formatMoney(price.amountMinor, currency)} each`
                    : unavailable
                      ? ` · Unavailable in ${context.market.name}`
                      : ` · Not priced in ${currency.code}`}
                </p>
              </div>

              <div className="flex items-center gap-4">
                <form action={updateCartItemQuantity} className="flex items-center border border-line">
                  <input type="hidden" name="itemId" value={id} />
                  <input
                    type="number"
                    name="quantity"
                    min={1}
                    max={99}
                    defaultValue={quantity}
                    className="w-14 px-2 py-2 text-center text-sm focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="border-l border-line px-3 py-2 text-[11px] font-semibold uppercase hover:bg-ivory"
                  >
                    Update
                  </button>
                </form>

                <span className="min-w-[96px] text-right text-sm font-semibold text-charcoal">
                  {lineTotal !== null ? (
                    formatMoney(lineTotal, currency)
                  ) : (
                    <span className="text-xs font-medium text-stone">Unavailable</span>
                  )}
                </span>

                <form action={removeCartItem}>
                  <input type="hidden" name="itemId" value={id} />
                  <button
                    type="submit"
                    aria-label={`Remove ${product.name}`}
                    className="p-2 text-stone hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </form>
              </div>
            </div>
          ))}
        </div>

        <aside className="h-fit border border-line bg-pure p-6">
          <h2 className="font-serif text-2xl text-charcoal">Order Summary</h2>
          <dl className="mt-5 space-y-3 border-b border-line pb-5 text-sm">
            <div className="flex justify-between">
              <dt className="text-stone">Subtotal</dt>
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
              <dd className="text-stone">Calculated at checkout</dd>
            </div>
          </dl>
          {hasBlockingItems ? (
            <p
              role="alert"
              className="mt-4 border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900"
            >
              Some items are unavailable or not priced in {currency.code} for{" "}
              {context.market.name}. Remove them, or switch market/currency in
              the header before checkout.
            </p>
          ) : (
            <p className="mt-4 text-xs leading-5 text-stone">
              All prices are recalculated authoritatively on our server during
              checkout before payment is initialized with the provider enabled
              for your market.
            </p>
          )}
          {hasBlockingItems ? (
            <span
              aria-disabled="true"
              className={`mt-6 w-full pointer-events-none opacity-50 ${buttonStyles("primary", "lg")}`}
            >
              Proceed to Checkout
            </span>
          ) : (
            <Link href="/checkout" className={`mt-6 w-full ${buttonStyles("primary", "lg")}`}>
              Proceed to Checkout
            </Link>
          )}
        </aside>
      </div>
    </SiteShell>
  );
}
