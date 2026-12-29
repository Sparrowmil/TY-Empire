import {
  ArrowRight,
  Bell,
  Check,
  ChevronRight,
  CircleDollarSign,
  Headphones,
  Plane,
  ShoppingBag,
  Truck,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountShell } from "@/components/layout/account-shell";
import {
  ORDER_STATUS_LABELS,
  SHIPMENT_STATUS_LABELS,
  SOURCING_STATUS_LABELS,
} from "@/lib/constants";
import { formatMoney } from "@/lib/currency";
import { formatNgn } from "@/lib/money";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { getPublicProducts, type ProductCardData } from "@/lib/server/services/catalog";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

const ORDER_PILL: Record<string, string> = {
  delivered: "bg-emerald-50 text-emerald-700",
  completed: "bg-emerald-50 text-emerald-700",
  shipped: "bg-sky-50 text-sky-700",
  processing: "bg-amber-50 text-amber-800",
  pending_payment: "bg-amber-50 text-amber-800",
  confirmed: "bg-amber-50 text-amber-800",
  partially_paid: "bg-amber-50 text-amber-800",
  partially_fulfilled: "bg-violet-50 text-violet-700",
  cancelled: "bg-red-50 text-red-700",
  refunded: "bg-purple-50 text-purple-700",
};

const SOURCING_PILL: Record<string, string> = {
  submitted: "bg-sky-50 text-sky-700",
  under_review: "bg-sky-50 text-sky-700",
  researching: "bg-violet-50 text-violet-700",
  quotation_ready: "bg-amber-50 text-amber-800",
  awaiting_customer: "bg-amber-50 text-amber-800",
  accepted: "bg-emerald-50 text-emerald-700",
  procurement: "bg-orange-50 text-orange-700",
  in_transit: "bg-sky-50 text-sky-700",
  delivered: "bg-emerald-50 text-emerald-700",
  completed: "bg-emerald-50 text-emerald-700",
  rejected: "bg-red-50 text-red-700",
  cancelled: "bg-red-50 text-red-700",
};

const SHIPMENT_STEPS = [
  "Picked Up",
  "In Transit",
  "Arrived Nigeria",
  "Out for Delivery",
  "Delivered",
];

function shipmentStep(status: string): number {
  switch (status) {
    case "preparing":
    case "supplier_dispatched":
      return 0;
    case "in_transit":
    case "customs_processing":
    case "delayed":
      return 1;
    case "arrived_nigeria":
      return 2;
    case "out_for_delivery":
      return 3;
    case "delivered":
      return 4;
    default:
      return 0;
  }
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatShortDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

type OrderRow = {
  id: string;
  order_number: string;
  order_type: string;
  status: string;
  total_kobo: number;
  amount_paid_kobo: number;
  created_at: string;
};

type RequestRow = {
  id: string;
  request_number: string;
  product_name: string;
  status: string;
  created_at: string;
};

type ShipmentRow = {
  id: string;
  shipment_number: string;
  tracking_number: string | null;
  origin_country: string | null;
  destination_city: string | null;
  destination_country_code: string | null;
  status: string;
  estimated_arrival_at: string | null;
  created_at: string;
};

function MiniProductCard({ product }: { product: ProductCardData }) {
  const price = product.price;
  const hasDiscount =
    price !== null &&
    price.compareAtMinor !== null &&
    price.compareAtMinor > price.amountMinor;

  return (
    <Link
      href={`/product/${product.slug}`}
      className="group flex flex-col gap-3 rounded-2xl border border-line bg-pure p-3 transition-all hover:-translate-y-0.5 hover:border-champagne hover:shadow-[0_10px_26px_rgba(60,40,25,0.08)]"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-warm">
        {product.primaryImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.primaryImage.url}
            alt={product.primaryImage.alt_text || product.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="grid h-full w-full place-items-center bg-gradient-to-br from-[#f8f1e7] to-[#eadbc7]">
            <Image src="/brand/mark.png" alt="" width={167} height={153} className="h-9 w-auto opacity-90" />
          </div>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-[9px] font-semibold tracking-[0.14em] text-bronze uppercase">
          {product.brand || product.category?.name || "TY Curated"}
        </p>
        <h3 className="mt-1 line-clamp-2 font-serif text-[15px] leading-snug text-charcoal group-hover:text-bronze">
          {product.name}
        </h3>
        <div className="mt-2 flex items-center justify-between gap-1">
          {price !== null ? (
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-charcoal">
                {formatMoney(BigInt(price.amountMinor), price.currency)}
              </p>
              {hasDiscount && price.compareAtMinor !== null ? (
                <p className="truncate text-[10px] text-stone line-through">
                  {formatMoney(BigInt(price.compareAtMinor), price.currency)}
                </p>
              ) : null}
            </div>
          ) : (
            <span className="text-[10px] text-stone">Price on quotation</span>
          )}
          <span
            aria-hidden="true"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-champagne/40 text-espresso transition-colors group-hover:bg-goldlight"
          >
            <ShoppingBag className="h-3.5 w-3.5" strokeWidth={1.7} />
          </span>
        </div>
      </div>
    </Link>
  );
}

export default async function AccountPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/account");

  const supabase = await createClient();
  const [profileRes, ordersRes, requestsRes, notificationsRes, featuredProducts] =
    await Promise.all([
      supabase
        .from("customer_profiles")
        .select("full_name, first_name, last_name, account_status")
        .eq("id", user.id)
        .maybeSingle(),
      supabase
        .from("orders")
        .select("id, order_number, order_type, status, total_kobo, amount_paid_kobo, created_at", {
          count: "exact",
        })
        .eq("customer_id", user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("sourcing_requests")
        .select("id, request_number, product_name, status, created_at", { count: "exact" })
        .eq("customer_id", user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("is_read", false),
      getPublicProducts({ sort: "featured", limit: 5 }),
    ]);

  const profile = profileRes.data;
  const displayName =
    profile?.full_name?.trim() ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim() ||
    user.email?.split("@")[0] ||
    "Beauty Lover";
  const firstName = displayName.split(/\s+/)[0] || displayName;

  const orders = (ordersRes.data ?? []) as unknown as OrderRow[];
  const requests = (requestsRes.data ?? []) as unknown as RequestRow[];
  const ordersCount = ordersRes.count ?? orders.length;
  const requestsCount = requestsRes.count ?? requests.length;
  const unreadCount = notificationsRes.count ?? 0;

  let totalPaid = BigInt(0);
  for (const order of orders) {
    totalPaid += BigInt(order.amount_paid_kobo ?? 0);
  }

  // Customer shipments linked to own orders or sourcing requests
  const orderIds = orders.map((o) => o.id);
  const requestIds = requests.map((r) => r.id);
  const shipmentResults = await Promise.all([
    orderIds.length > 0
      ? supabase
          .from("shipments")
          .select("id, shipment_number, tracking_number, origin_country, destination_city, destination_country_code, status, estimated_arrival_at, created_at")
          .in("order_id", orderIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    requestIds.length > 0
      ? supabase
          .from("shipments")
          .select("id, shipment_number, tracking_number, origin_country, destination_city, destination_country_code, status, estimated_arrival_at, created_at")
          .in("sourcing_request_id", requestIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);
  const shipmentMap = new Map<string, ShipmentRow>();
  for (const res of shipmentResults) {
    for (const row of (res.data ?? []) as unknown as ShipmentRow[]) {
      shipmentMap.set(row.id, row);
    }
  }
  const shipments = [...shipmentMap.values()].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
  const activeShipments = shipments.filter(
    (s) => s.status !== "delivered" && s.status !== "returned",
  );
  const latestShipment = activeShipments[0] ?? null;

  let latestEvent: { description: string; location: string | null; occurred_at: string; status: string } | null = null;
  if (latestShipment) {
    const { data: events } = await supabase
      .from("shipment_events")
      .select("description, location, occurred_at, status")
      .eq("shipment_id", latestShipment.id)
      .eq("is_customer_visible", true)
      .order("occurred_at", { ascending: false })
      .limit(1);
    const row = events?.[0];
    latestEvent = row
      ? {
          description: row.description,
          location: row.location,
          occurred_at: row.occurred_at,
          status: row.status,
        }
      : null;
  }

  const recommendedProducts =
    featuredProducts.length > 0
      ? featuredProducts
      : await getPublicProducts({ sort: "newest", limit: 5 });

  const statCards = [
    {
      label: "Total Orders",
      value: String(ordersCount),
      icon: ShoppingBag,
      href: "/account/orders",
      foot: ordersCount > 0 ? "View order history" : "No orders yet",
    },
    {
      label: "Import Requests",
      value: String(requestsCount),
      icon: Plane,
      href: "/account/requests",
      foot: requestsCount > 0 ? "Track sourcing requests" : "Request an import",
    },
    {
      label: "Active Shipments",
      value: String(activeShipments.length),
      icon: Truck,
      href: "/account/orders",
      foot: activeShipments.length > 0 ? "In transit or processing" : "No active shipments",
    },
    {
      label: "Unread Alerts",
      value: String(unreadCount),
      icon: Bell,
      href: "/account/notifications",
      foot: unreadCount > 0 ? "New account updates" : "All caught up",
    },
    {
      label: "Total Spent",
      value: formatNgn(totalPaid),
      icon: CircleDollarSign,
      href: "/account/orders",
      foot: totalPaid > BigInt(0) ? "Payments applied to orders" : "No payments yet",
    },
  ] as const;

  const recentOrders = orders.slice(0, 4);
  const recentRequests = requests.slice(0, 3);

  return (
    <AccountShell>
      <div className="space-y-5">
        {/* Welcome banner */}
        <section className="relative overflow-hidden rounded-[24px] bg-espresso text-pure">
          <Image
            src="/images/hero-beauty.jpg"
            alt=""
            fill
            sizes="(max-width: 1024px) 100vw, 900px"
            className="object-cover object-[88%_28%] opacity-70"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#1d130f] via-[#2b1d16]/90 to-transparent" />
          <div className="relative px-5 py-7 pr-4 sm:px-8 sm:py-9 sm:pr-64">
            <h1 className="font-serif text-3xl leading-tight text-pure sm:text-[38px]">
              Welcome back, {firstName}! <span aria-hidden="true">👋</span>
            </h1>
            <p className="mt-2 max-w-md text-xs leading-5 text-pure/75 sm:text-sm">
              Manage your orders, imports, shipments and account all in one place.
            </p>
          </div>
        </section>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {statCards.map((card) => (
            <Link
              key={card.label}
              href={card.href}
              className="rounded-2xl border border-line bg-pure p-4 transition-all hover:-translate-y-0.5 hover:border-champagne hover:shadow-[0_10px_26px_rgba(60,40,25,0.07)]"
            >
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#fbf1e5] text-bronze">
                  <card.icon className="h-4 w-4" strokeWidth={1.7} />
                </span>
                <p className="text-[11px] font-medium text-stone">{card.label}</p>
              </div>
              <p className="mt-2.5 font-serif text-[28px] leading-none text-charcoal">
                {card.value}
              </p>
              <p className="mt-2 text-[10px] text-stone">{card.foot}</p>
            </Link>
          ))}
        </div>

        {/* Main grid */}
        <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
          <div className="space-y-5">
            {/* Recent Orders */}
            <section className="rounded-2xl border border-line bg-pure p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-charcoal">Recent Orders</h2>
                <Link href="/account/orders" className="inline-flex items-center gap-1 text-[11px] font-medium text-bronze hover:underline">
                  View All Orders <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              {recentOrders.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-line bg-warm/50 px-4 py-8 text-center">
                  <p className="text-sm font-medium text-charcoal">No orders yet</p>
                  <p className="mt-1 text-xs text-stone">
                    Explore the catalogue to place your first TY Empire order.
                  </p>
                  <Link
                    href="/shop"
                    className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-charcoal px-4 py-2 text-[11px] font-semibold text-pure hover:bg-bronze"
                  >
                    Browse Shop <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {recentOrders.map((order) => (
                    <Link
                      key={order.id}
                      href="/account/orders"
                      className="flex items-center gap-3 rounded-xl border border-line/70 bg-[#fdfaf6] p-3 transition-colors hover:border-champagne"
                    >
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#f3e4d2] to-[#e7cfb2] text-espresso">
                        <ShoppingBag className="h-5 w-5" strokeWidth={1.6} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-charcoal">
                          Order #{order.order_number}
                        </p>
                        <p className="mt-0.5 text-[11px] text-stone">
                          {formatNgn(order.total_kobo)} · {order.order_type.replaceAll("_", " ")}
                        </p>
                      </div>
                      <div className="hidden text-right sm:block">
                        <p className="text-[11px] text-stone">{formatDate(order.created_at)}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                          ORDER_PILL[order.status] ?? "bg-ivory text-stone"
                        }`}
                      >
                        {ORDER_STATUS_LABELS[order.status] ?? order.status}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Import banner */}
            <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#2b1a12] via-[#4a2e1e] to-[#6b452b] p-5 text-pure sm:p-6">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-8 -bottom-10 h-44 w-44 rounded-full bg-goldlight/20 blur-2xl"
              />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-serif text-2xl leading-snug text-pure sm:text-[28px]">
                    Import Any Product from
                    <span className="block text-goldlight italic">1688 or Alibaba</span>
                  </h2>
                  <p className="mt-2 max-w-xs text-[11px] leading-5 text-pure/65">
                    Share a product link or photo and receive a transparent landed-cost quotation.
                  </p>
                </div>
                <div className="flex flex-col items-start gap-3 sm:items-end">
                  <div className="flex gap-2">
                    <span className="rounded-md bg-white px-2 py-0.5 text-xs font-bold text-[#e55a00]">1688</span>
                    <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-[#e55a00]">Alibaba.com</span>
                  </div>
                  <Link
                    href="/import-for-me"
                    className="inline-flex items-center gap-2 rounded-full bg-goldlight px-5 py-2.5 text-xs font-semibold text-onyx transition-colors hover:bg-champagne"
                  >
                    Import for Me <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </section>
          </div>

          <div className="space-y-5">
            {/* Import Requests */}
            <section className="rounded-2xl border border-line bg-pure p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-charcoal">Import Requests</h2>
                <Link href="/account/requests" className="inline-flex items-center gap-1 text-[11px] font-medium text-bronze hover:underline">
                  View All <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              {recentRequests.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-line bg-warm/50 px-4 py-6 text-center">
                  <p className="text-sm font-medium text-charcoal">No import requests yet</p>
                  <p className="mt-1 text-xs text-stone">
                    Have an international product in mind?{" "}
                    <Link href="/import-for-me" className="text-bronze underline">
                      Submit a brief
                    </Link>
                    .
                  </p>
                </div>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {recentRequests.map((req) => (
                    <Link
                      key={req.id}
                      href="/account/requests"
                      className="flex items-center gap-3 rounded-xl border border-line/70 bg-[#fdfaf6] p-3 transition-colors hover:border-champagne"
                    >
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#f6ebe0] text-bronze">
                        <Plane className="h-4 w-4" strokeWidth={1.6} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-charcoal">
                          {req.request_number}
                        </p>
                        <p className="truncate text-[11px] text-stone">{req.product_name}</p>
                        <p className="mt-0.5 text-[10px] text-stone/80">{formatShortDate(req.created_at)}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          SOURCING_PILL[req.status] ?? "bg-ivory text-stone"
                        }`}
                      >
                        {SOURCING_STATUS_LABELS[req.status] ?? req.status}
                      </span>
                      <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-stone sm:block" />
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Active Shipments */}
            <section className="rounded-2xl border border-line bg-pure p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-charcoal">Active Shipments</h2>
                <Link href="/account/orders" className="text-[11px] font-medium text-bronze hover:underline">
                  Track All
                </Link>
              </div>
              {!latestShipment ? (
                <div className="mt-4 rounded-xl border border-dashed border-line bg-warm/50 px-4 py-6 text-center">
                  <Truck className="mx-auto h-5 w-5 text-bronze" strokeWidth={1.6} />
                  <p className="mt-2 text-sm font-medium text-charcoal">No active shipments</p>
                  <p className="mt-1 text-xs text-stone">
                    Tracking updates will appear here once an order or import is dispatched.
                  </p>
                </div>
              ) : (
                <div className="mt-4">
                  <div className="flex items-start gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#f3e4d2] to-[#e7cfb2] text-espresso">
                      <Truck className="h-5 w-5" strokeWidth={1.6} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-charcoal">
                        Shipment #{latestShipment.tracking_number ?? latestShipment.shipment_number}
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone">
                        From: {latestShipment.origin_country ?? "International"} →{" "}
                        {latestShipment.destination_city ?? "Nigeria"}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#fbf1e5] px-2.5 py-1 text-right text-[10px] leading-tight font-semibold text-bronze">
                      {latestShipment.estimated_arrival_at ? (
                        <>
                          ETA
                          <br />
                          {formatDate(latestShipment.estimated_arrival_at)}
                        </>
                      ) : (
                        SHIPMENT_STATUS_LABELS[latestShipment.status] ?? latestShipment.status
                      )}
                    </span>
                  </div>

                  {(() => {
                    const currentStep = shipmentStep(latestShipment.status);
                    return (
                      <ol className="mt-5 grid grid-cols-5 gap-1">
                        {SHIPMENT_STEPS.map((step, index) => {
                          const done = index < currentStep;
                          const active = index === currentStep;
                          return (
                            <li key={step} className="relative text-center">
                              {index > 0 ? (
                                <span
                                  aria-hidden="true"
                                  className={`absolute top-[9px] right-[50%] h-[2px] w-full ${
                                    index <= currentStep ? "bg-bronze" : "bg-line"
                                  }`}
                                />
                              ) : null}
                              <span
                                className={`relative z-10 mx-auto grid h-5 w-5 place-items-center rounded-full border-2 ${
                                  done
                                    ? "border-bronze bg-bronze text-pure"
                                    : active
                                      ? "border-bronze bg-pure text-bronze"
                                      : "border-line bg-pure text-line"
                                }`}
                              >
                                {done ? (
                                  <Check className="h-3 w-3" strokeWidth={2.5} />
                                ) : active ? (
                                  <span className="h-1.5 w-1.5 rounded-full bg-bronze" />
                                ) : null}
                              </span>
                              <p
                                className={`mt-1.5 text-[9px] leading-tight ${
                                  done || active ? "font-semibold text-charcoal" : "text-stone"
                                }`}
                              >
                                {step}
                              </p>
                            </li>
                          );
                        })}
                      </ol>
                    );
                  })()}

                  {latestEvent ? (
                    <p className="mt-4 rounded-xl bg-warm/60 px-3 py-2.5 text-[11px] leading-5 text-stone">
                      <span className="font-semibold text-charcoal">
                        {SHIPMENT_STATUS_LABELS[latestEvent.status] ?? latestEvent.status}
                      </span>
                      {latestEvent.location ? ` · ${latestEvent.location}` : ""} — {latestEvent.description}
                      <span className="block text-[10px] text-stone/80">{formatDate(latestEvent.occurred_at)}</span>
                    </p>
                  ) : null}

                  {activeShipments.length > 1 ? (
                    <p className="mt-3 text-[11px] text-stone">
                      +{activeShipments.length - 1} more active shipment{activeShipments.length - 1 === 1 ? "" : "s"} on your orders.
                    </p>
                  ) : null}
                </div>
              )}
            </section>

            {/* Support mini card */}
            <section className="flex items-center gap-3 rounded-2xl border border-line bg-[#fbf6ef] p-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pure text-bronze">
                <Headphones className="h-5 w-5" strokeWidth={1.6} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-charcoal">Need help with an order?</p>
                <p className="text-[11px] text-stone">
                  Our concierge team is here for orders, sourcing and deliveries.
                </p>
              </div>
              <Link
                href="/contact"
                className="ml-auto shrink-0 rounded-full border border-line bg-pure px-3 py-1.5 text-[10px] font-semibold text-charcoal hover:border-bronze"
              >
                Contact
              </Link>
            </section>
          </div>
        </div>

        {/* Recommended */}
        <section>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold text-charcoal">Recommended for You</h2>
            <Link href="/shop" className="inline-flex items-center gap-1 text-[11px] font-medium text-bronze hover:underline">
              View More <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {recommendedProducts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line bg-pure px-5 py-10 text-center">
              <p className="text-sm font-medium text-charcoal">Catalogue arrivals are being curated</p>
              <p className="mt-1 text-xs text-stone">
                Recommended products will appear here as soon as items are published.
              </p>
              <Link
                href="/import-for-me"
                className="mt-4 inline-flex rounded-full bg-charcoal px-4 py-2 text-[11px] font-semibold text-pure hover:bg-bronze"
              >
                Request an Import
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {recommendedProducts.map((product) => (
                <MiniProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </section>
      </div>
    </AccountShell>
  );
}
