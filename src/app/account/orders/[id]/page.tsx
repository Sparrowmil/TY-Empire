import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { startOrderPaymentAction } from "@/app/account/actions";
import { AccountShell } from "@/components/layout/account-shell";
import { Badge } from "@/components/ui/badge";
import {
  BRAND,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  SHIPMENT_STATUS_LABELS,
} from "@/lib/constants";
import { formatNgn } from "@/lib/money";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

type AddressSnapshot = {
  recipient_name?: string;
  phone?: string;
  street_line_1?: string;
  street_line_2?: string;
  city?: string;
  state?: string;
  country_code?: string;
};

export default async function AccountOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string; payment?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/account/orders");
  const { id } = await params;
  const { notice, error, payment } = await searchParams;

  const supabase = await createClient();
  const { data: order } = await supabase
    .from("orders")
    .select("*")
    .eq("id", id)
    .eq("customer_id", user.id)
    .maybeSingle();

  if (!order) notFound();

  const [itemsRes, eventsRes, paymentsRes, shipmentsRes] = await Promise.all([
    supabase
      .from("order_items")
      .select("id, product_name, variant_name, sku, unit_price_kobo, quantity, line_total_kobo, fulfilment_type, product_id")
      .eq("order_id", order.id),
    supabase
      .from("order_events")
      .select("id, event_type, description, created_at")
      .eq("order_id", order.id)
      .eq("is_customer_visible", true)
      .order("created_at", { ascending: true }),
    supabase
      .from("payments")
      .select("id, payment_reference, provider, status, amount_kobo, currency_code, created_at, verified_at")
      .eq("order_id", order.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("shipments")
      .select("id, shipment_number, carrier, tracking_number, shipping_method, origin_country, destination_city, status, dispatched_at, estimated_arrival_at, delivered_at")
      .eq("order_id", order.id)
      .order("created_at", { ascending: false }),
  ]);

  const shipments = shipmentsRes.data ?? [];
  const shipmentIds = shipments.map((s) => s.id);
  const { data: shipmentEvents } =
    shipmentIds.length > 0
      ? await supabase
          .from("shipment_events")
          .select("id, shipment_id, status, location, description, occurred_at")
          .in("shipment_id", shipmentIds)
          .eq("is_customer_visible", true)
          .order("occurred_at", { ascending: true })
      : { data: [] };

  const eventsByShipment = new Map<string, Array<{ id: string; status: string; location: string | null; description: string | null; occurred_at: string }>>();
  for (const event of shipmentEvents ?? []) {
    const list = eventsByShipment.get(event.shipment_id) ?? [];
    list.push(event);
    eventsByShipment.set(event.shipment_id, list);
  }

  const productIds = (itemsRes.data ?? [])
    .map((item) => item.product_id)
    .filter((value): value is string => Boolean(value));
  const { data: productSlugs } =
    productIds.length > 0
      ? await supabase.from("products").select("id, slug").in("id", productIds)
      : { data: [] };
  const slugByProduct = new Map((productSlugs ?? []).map((p) => [p.id, p.slug]));

  const address = (order.delivery_address_snapshot ?? {}) as AddressSnapshot;
  const payments = paymentsRes.data ?? [];
  const pendingPayment = payments.find((p) => p.status === "pending");
  const canPay = pendingPayment && order.payment_status !== "paid" && order.payment_status !== "refunded";

  return (
    <AccountShell>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/account/orders" className="text-xs font-semibold text-bronze hover:underline">
            ← Back to My Orders
          </Link>
          <h1 className="mt-3 font-serif text-4xl font-medium text-charcoal">
            Order {order.order_number}
          </h1>
          <p className="mt-2 text-xs text-stone">
            Placed {new Date(order.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
            {order.order_type.replaceAll("_", " ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge>{ORDER_STATUS_LABELS[order.status] ?? order.status}</Badge>
          <Badge variant={order.payment_status === "paid" ? "ready" : "warning"}>
            {PAYMENT_STATUS_LABELS[order.payment_status] ?? order.payment_status}
          </Badge>
        </div>
      </div>

      {payment === "callback" && !notice && !error ? (
        <p className="mt-6 rounded-xl border border-champagne bg-champagne/20 px-4 py-3 text-xs leading-5 text-espresso">
          Payment confirmation is recorded automatically once verified by our payment
          provider. Refresh this page after a few moments if the status has not changed.
        </p>
      ) : null}
      {notice ? (
        <p className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <section className="overflow-hidden rounded-2xl border border-line bg-pure">
            <h2 className="border-b border-line px-5 py-4 font-serif text-2xl text-charcoal">
              Items
            </h2>
            <ul className="divide-y divide-line">
              {(itemsRes.data ?? []).map((item) => {
                const slug = item.product_id ? slugByProduct.get(item.product_id) : null;
                return (
                  <li key={item.id} className="flex items-start justify-between gap-4 px-5 py-4">
                    <div>
                      {slug ? (
                        <Link href={`/product/${slug}`} className="text-sm font-semibold text-charcoal hover:text-bronze">
                          {item.product_name}
                        </Link>
                      ) : (
                        <p className="text-sm font-semibold text-charcoal">{item.product_name}</p>
                      )}
                      <p className="mt-0.5 text-xs text-stone">
                        {item.variant_name ?? "Default"}
                        {item.sku ? ` · ${item.sku}` : ""} · Qty {item.quantity}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-semibold text-charcoal">
                      {formatNgn(item.line_total_kobo)}
                    </p>
                  </li>
                );
              })}
            </ul>
            <dl className="space-y-2 border-t border-line px-5 py-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-stone">Subtotal</dt>
                <dd className="text-charcoal">{formatNgn(order.subtotal_kobo)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-stone">Delivery</dt>
                <dd className="text-charcoal">{formatNgn(order.shipping_kobo)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-stone">Tax</dt>
                <dd className="text-charcoal">{formatNgn(order.tax_kobo)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
                <dt className="text-charcoal">Total</dt>
                <dd className="text-charcoal">{formatNgn(order.total_kobo)}</dd>
              </div>
              <div className="flex justify-between text-xs">
                <dt className="text-stone">Amount paid</dt>
                <dd className="text-charcoal">{formatNgn(order.amount_paid_kobo)}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-2xl border border-line bg-pure p-5">
            <h2 className="font-serif text-2xl text-charcoal">Order Timeline</h2>
            {(eventsRes.data ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-stone">No timeline updates yet.</p>
            ) : (
              <ol className="mt-4 space-y-4">
                {(eventsRes.data ?? []).map((event) => (
                  <li key={event.id} className="border-l-2 border-champagne pl-4">
                    <p className="text-sm text-charcoal">{event.description}</p>
                    <p className="mt-0.5 text-[11px] text-stone">
                      {new Date(event.created_at).toLocaleString("en-NG", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {shipments.length > 0 ? (
            <section className="overflow-hidden rounded-2xl border border-line bg-pure">
              <h2 className="border-b border-line px-5 py-4 font-serif text-2xl text-charcoal">
                Shipments
              </h2>
              <div className="space-y-4 p-5">
                {shipments.map((shipment) => {
                  const timeline = eventsByShipment.get(shipment.id) ?? [];
                  return (
                    <div key={shipment.id} className="rounded-xl border border-line p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-charcoal">{shipment.shipment_number}</p>
                          <p className="mt-0.5 text-xs text-stone">
                            {shipment.carrier || "Carrier pending"}
                            {shipment.tracking_number ? ` · ${shipment.tracking_number}` : ""}
                          </p>
                        </div>
                        <Badge variant="import">
                          {SHIPMENT_STATUS_LABELS[shipment.status] ?? shipment.status}
                        </Badge>
                      </div>
                      <p className="mt-2 text-xs text-stone">
                        {shipment.origin_country ? `${shipment.origin_country} → ` : ""}
                        {shipment.destination_city || "Destination"}
                        {shipment.estimated_arrival_at
                          ? ` · Est. arrival ${new Date(shipment.estimated_arrival_at).toLocaleDateString("en-NG", { dateStyle: "medium" })}`
                          : ""}
                      </p>
                      {timeline.length > 0 ? (
                        <ol className="mt-3 space-y-2 border-t border-line pt-3">
                          {timeline.map((event) => (
                            <li key={event.id} className="text-xs">
                              <span className="font-semibold text-charcoal">
                                {SHIPMENT_STATUS_LABELS[event.status] ?? event.status}
                              </span>
                              {event.location ? <span className="text-stone"> · {event.location}</span> : null}
                              <span className="block text-stone">{event.description}</span>
                              <span className="block text-[10px] text-stone">
                                {new Date(event.occurred_at).toLocaleString("en-NG", {
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                })}
                              </span>
                            </li>
                          ))}
                        </ol>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="space-y-5">
          <section className="rounded-2xl border border-line bg-pure p-5">
            <h2 className="font-serif text-2xl text-charcoal">Delivery Address</h2>
            <div className="mt-3 space-y-1 text-sm text-stone">
              <p className="font-semibold text-charcoal">{address.recipient_name}</p>
              <p>{address.street_line_1}</p>
              {address.street_line_2 ? <p>{address.street_line_2}</p> : null}
              <p>
                {address.city}
                {address.state ? `, ${address.state}` : ""}
                {address.country_code ? ` · ${address.country_code}` : ""}
              </p>
              <p className="text-xs">{address.phone}</p>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-pure p-5">
            <h2 className="font-serif text-2xl text-charcoal">Payment</h2>
            {payments.length === 0 ? (
              <p className="mt-2 text-sm text-stone">No payment record yet.</p>
            ) : (
              <ul className="mt-3 space-y-3 text-xs">
                {payments.map((item) => (
                  <li key={item.id} className="rounded-xl bg-ivory/60 px-3 py-2.5">
                    <p className="font-semibold text-charcoal">
                      {formatNgn(item.amount_kobo)} · {item.status}
                    </p>
                    <p className="mt-0.5 break-all text-stone">
                      {item.provider.replaceAll("_", " ")} · {item.payment_reference}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {canPay && pendingPayment ? (
              <form action={startOrderPaymentAction} className="mt-4">
                <input type="hidden" name="orderId" value={order.id} />
                <button
                  type="submit"
                  className="w-full rounded-full bg-espresso px-5 py-2.5 text-xs font-semibold text-pure transition-colors hover:bg-charcoal"
                >
                  Pay Now
                </button>
              </form>
            ) : null}
            <p className="mt-3 text-[11px] leading-5 text-stone">
              Payment is confirmed only after server-side verification. Need help?{" "}
              <a href={BRAND.whatsappUrl} target="_blank" rel="noreferrer" className="font-semibold text-bronze underline">
                WhatsApp {BRAND.phone}
              </a>
            </p>
          </section>
        </aside>
      </div>
    </AccountShell>
  );
}
