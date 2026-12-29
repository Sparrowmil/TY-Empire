import {
  ArrowRight,
  CircleDollarSign,
  Megaphone,
  Package,
  Plane,
  RefreshCcw,
  ShoppingBag,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/layout/admin-shell";
import {
  ORDER_STATUS_LABELS,
  SHIPMENT_STATUS_LABELS,
  SOURCING_STATUS_LABELS,
  STAFF_ROLES,
} from "@/lib/constants";
import { formatMoney, type CurrencyMeta } from "@/lib/currency";
import { formatNgn } from "@/lib/money";
import {
  AuthorizationError,
  getAuthenticatedUser,
  requireUserRole,
} from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

const PENDING_FULFILMENT_STATUSES = new Set([
  "pending_payment",
  "confirmed",
  "partially_paid",
  "processing",
  "partially_fulfilled",
]);

const STATUS_COLORS: Record<string, string> = {
  pending_payment: "#f59e0b",
  confirmed: "#60a5fa",
  partially_paid: "#fb923c",
  processing: "#fbbf24",
  partially_fulfilled: "#a78bfa",
  shipped: "#38bdf8",
  delivered: "#34d399",
  completed: "#10b981",
  cancelled: "#f87171",
  refunded: "#c084fc",
};

const ORDER_PILL: Record<string, string> = {
  delivered: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  completed: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  shipped: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  processing: "bg-amber-500/15 text-amber-200 border-amber-500/25",
  pending_payment: "bg-amber-500/15 text-amber-200 border-amber-500/25",
  cancelled: "bg-red-500/15 text-red-300 border-red-500/25",
  refunded: "bg-purple-500/15 text-purple-200 border-purple-500/25",
};

const SOURCING_PILL: Record<string, string> = {
  quotation_ready: "bg-amber-500/15 text-amber-200 border-amber-500/25",
  awaiting_customer: "bg-amber-500/15 text-amber-200 border-amber-500/25",
  submitted: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  under_review: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  researching: "bg-violet-500/15 text-violet-200 border-violet-500/25",
  accepted: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  procurement: "bg-orange-500/15 text-orange-200 border-orange-500/25",
  in_transit: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  delivered: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  completed: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  rejected: "bg-red-500/15 text-red-300 border-red-500/25",
  cancelled: "bg-red-500/15 text-red-300 border-red-500/25",
};

const SHIPMENT_PILL: Record<string, string> = {
  in_transit: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  arrived_nigeria: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  out_for_delivery: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  customs_processing: "bg-purple-500/15 text-purple-200 border-purple-500/25",
  supplier_dispatched: "bg-amber-500/15 text-amber-200 border-amber-500/25",
  preparing: "bg-amber-500/15 text-amber-200 border-amber-500/25",
  delayed: "bg-red-500/15 text-red-300 border-red-500/25",
};

function statusLabel(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value.replaceAll("_", " ");
}

function pillClass(map: Record<string, string>, status: string): string {
  return map[status] ?? "bg-white/[0.06] text-pure/70 border-white/10";
}

function flagEmoji(countryCode: string): string {
  const code = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "🏳️";
  return String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)));
}

function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatShortDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

type OrderRow = {
  id: string;
  order_number: string;
  customer_id: string;
  customer_email: string;
  status: string;
  total_kobo: number;
  amount_paid_kobo: number;
  created_at: string;
  market_id: string | null;
};

type CurrencyRow = {
  code: string;
  name: string;
  symbol: string;
  minor_unit_exponent: number;
};

type MarketRow = {
  id: string;
  code: string;
  name: string;
  country_code: string;
  base_currency_code: string;
  status: string;
  is_default: boolean;
};

type ShipmentRow = {
  id: string;
  shipment_number: string;
  tracking_number: string | null;
  origin_country: string | null;
  destination_city: string | null;
  destination_country_code: string | null;
  estimated_arrival_at: string | null;
  status: string;
};

export default async function AdminDashboardPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/admin/login?next=/admin");
  try {
    await requireUserRole(STAFF_ROLES);
  } catch (err) {
    if (err instanceof AuthorizationError) redirect("/admin/login?error=not_authorized");
    throw err;
  }

  const supabase = await createClient();
  const [
    ordersRes,
    ordersCountRes,
    sourcingRes,
    quotationsRes,
    shipmentsRes,
    refundsRes,
    marketsRes,
    currenciesRes,
    recentOrdersRes,
    recentRequestsRes,
    productsCountRes,
  ] = await Promise.all([
    supabase
      .from("orders")
      .select("id, order_number, customer_id, customer_email, status, total_kobo, amount_paid_kobo, created_at, market_id")
      .order("created_at", { ascending: false })
      .limit(2000),
    supabase.from("orders").select("id", { count: "exact", head: true }),
    supabase
      .from("sourcing_requests")
      .select("id, request_number, product_name, status, created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(5),
    supabase.from("quotations").select("id", { count: "exact", head: true }),
    supabase
      .from("shipments")
      .select("id, shipment_number, tracking_number, origin_country, destination_city, destination_country_code, estimated_arrival_at, status")
      .order("created_at", { ascending: false }),
    supabase.from("refunds").select("id, amount_kobo, status"),
    supabase
      .from("markets")
      .select("id, code, name, country_code, base_currency_code, status, is_default")
      .order("is_default", { ascending: false })
      .order("name", { ascending: true }),
    supabase.from("currencies").select("code, name, symbol, minor_unit_exponent"),
    supabase
      .from("orders")
      .select("id, order_number, customer_id, customer_email, status, total_kobo, amount_paid_kobo, created_at")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("sourcing_requests")
      .select("id, request_number, product_name, status, created_at")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase.from("products").select("id", { count: "exact", head: true }),
  ]);

  const orders = (ordersRes.data ?? []) as unknown as OrderRow[];
  const totalOrders = ordersCountRes.count ?? orders.length;
  const requestsCount = sourcingRes.count ?? 0;
  const quotationsCount = quotationsRes.count ?? 0;
  const shipments = (shipmentsRes.data ?? []) as unknown as ShipmentRow[];
  const inTransitShipments = shipments.filter(
    (s) => s.status !== "delivered" && s.status !== "returned",
  );
  const refunds = (refundsRes.data ?? []) as unknown as { id: string; amount_kobo: number; status: string }[];
  const markets = (marketsRes.data ?? []) as unknown as MarketRow[];
  const currencies = (currenciesRes.data ?? []) as unknown as CurrencyRow[];
  const recentOrders = (recentOrdersRes.data ?? []) as unknown as OrderRow[];
  const recentRequests = (recentRequestsRes.data ?? []) as unknown as {
    id: string;
    request_number: string;
    product_name: string;
    status: string;
    created_at: string;
  }[];
  const productsCount = productsCountRes.count ?? 0;

  const currencyByCode = new Map(currencies.map((c) => [c.code, c]));
  const currencyMeta = (code: string): CurrencyMeta => {
    const row = currencyByCode.get(code);
    return {
      code,
      name: row?.name ?? code,
      symbol: row?.symbol ?? code,
      minorUnitExponent: row?.minor_unit_exponent ?? 2,
    };
  };

  let revenueCollected = BigInt(0);
  let pendingFulfilment = 0;
  const statusCounts = new Map<string, number>();
  for (const order of orders) {
    revenueCollected += BigInt(order.amount_paid_kobo ?? 0);
    if (PENDING_FULFILMENT_STATUSES.has(order.status)) pendingFulfilment += 1;
    statusCounts.set(order.status, (statusCounts.get(order.status) ?? 0) + 1);
  }
  const ordersTotalForPercent = orders.length || 1;

  const refundTotal = refunds.reduce((acc, r) => acc + BigInt(r.amount_kobo ?? 0), BigInt(0));
  const openRefunds = refunds.filter((r) => r.status !== "rejected" && r.status !== "processed").length;

  // 14-day trend buckets (live order activity only)
  const buckets = Array.from({ length: 14 }).map((_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (13 - index));
    return {
      key: localDateKey(date),
      label: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      revenue: BigInt(0),
      orders: 0,
    };
  });
  const bucketByKey = new Map(buckets.map((b) => [b.key, b]));
  for (const order of orders) {
    const created = new Date(order.created_at);
    if (Number.isNaN(created.getTime())) continue;
    const bucket = bucketByKey.get(localDateKey(created));
    if (!bucket) continue;
    bucket.revenue += BigInt(order.amount_paid_kobo ?? 0);
    bucket.orders += 1;
  }
  let maxRevenue = BigInt(0);
  let maxOrders = 0;
  for (const b of buckets) {
    if (b.revenue > maxRevenue) maxRevenue = b.revenue;
    if (b.orders > maxOrders) maxOrders = b.orders;
  }
  const hasTrendActivity = maxOrders > 0 || maxRevenue > BigInt(0);

  const chart = { width: 640, height: 230, left: 58, right: 616, top: 18, bottom: 186 };
  const plotWidth = chart.right - chart.left;
  const plotHeight = chart.bottom - chart.top;
  const barSlot = plotWidth / buckets.length;
  const barWidth = Math.min(22, barSlot * 0.55);
  const revenueScale = maxRevenue > BigInt(0) ? Number(maxRevenue) : 1;
  const orderScale = maxOrders > 0 ? maxOrders : 1;
  const bars = buckets.map((b, i) => {
    const height = maxRevenue > BigInt(0) ? (Number(b.revenue) / revenueScale) * plotHeight : 0;
    return {
      x: chart.left + i * barSlot + (barSlot - barWidth) / 2,
      y: chart.bottom - height,
      height,
    };
  });
  const linePoints = buckets
    .map((b, i) => {
      const x = chart.left + i * barSlot + barSlot / 2;
      const y = chart.bottom - (b.orders / orderScale) * plotHeight;
      return { x, y, orders: b.orders };
    });
  const linePath = linePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const statusBreakdown = [...statusCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([status, count]) => ({
      status,
      label: statusLabel(ORDER_STATUS_LABELS, status),
      count,
      percent: Math.round((count / ordersTotalForPercent) * 100),
      color: STATUS_COLORS[status] ?? "#a1a1aa",
    }));

  const donutParts: string[] = [];
  let gradientCursor = 0;
  for (const item of statusBreakdown) {
    const start = gradientCursor;
    gradientCursor += (item.count / ordersTotalForPercent) * 100;
    donutParts.push(`${item.color} ${start.toFixed(2)}% ${gradientCursor.toFixed(2)}%`);
  }
  const donutGradient = donutParts.join(", ");

  const customerIds = [...new Set(recentOrders.map((o) => o.customer_id))];
  const customersRes =
    customerIds.length > 0
      ? await supabase
          .from("customer_profiles")
          .select("id, full_name, first_name, last_name, email")
          .in("id", customerIds)
      : { data: [] };
  const customerNames = new Map(
    ((customersRes.data ?? []) as unknown as {
      id: string;
      full_name: string | null;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
    }[]).map((p) => [
      p.id,
      p.full_name?.trim() ||
        [p.first_name, p.last_name].filter(Boolean).join(" ").trim() ||
        p.email ||
        "Customer",
    ]),
  );

  const marketPerformance = markets.map((market) => {
    const marketOrders = orders.filter((o) => o.market_id === market.id);
    let marketRevenue = BigInt(0);
    for (const o of marketOrders) marketRevenue += BigInt(o.amount_paid_kobo ?? 0);
    return {
      ...market,
      ordersCount: marketOrders.length,
      revenue: marketRevenue,
      currency: currencyMeta(market.base_currency_code),
    };
  });

  const statCards = [
    {
      label: "Total Orders",
      value: String(totalOrders),
      icon: ShoppingBag,
      tone: "bg-violet-500/15 text-violet-300",
      foot: totalOrders > 0 ? "Live order records" : "No orders yet",
      footTone: "text-pure/45",
    },
    {
      label: "Revenue (Collected)",
      value: formatNgn(revenueCollected),
      icon: CircleDollarSign,
      tone: "bg-emerald-500/15 text-emerald-300",
      foot: revenueCollected > BigInt(0) ? "Verified payments applied" : "No payments collected yet",
      footTone: "text-pure/45",
    },
    {
      label: "Pending Fulfilment",
      value: String(pendingFulfilment),
      icon: Package,
      tone: "bg-sky-500/15 text-sky-300",
      foot: pendingFulfilment > 0 ? "Awaiting dispatch" : "Nothing pending",
      footTone: "text-pure/45",
    },
    {
      label: "Import Requests",
      value: String(requestsCount),
      icon: Plane,
      tone: "bg-sky-500/15 text-sky-300",
      foot: `${quotationsCount} quotation${quotationsCount === 1 ? "" : "s"} total`,
      footTone: "text-pure/45",
    },
    {
      label: "Shipments In Transit",
      value: String(inTransitShipments.length),
      icon: Truck,
      tone: "bg-amber-500/15 text-amber-300",
      foot: inTransitShipments.length > 0 ? "Active shipments" : "No shipments in transit",
      footTone: "text-pure/45",
    },
    {
      label: "Refunds",
      value: formatNgn(refundTotal),
      icon: RefreshCcw,
      tone: "bg-rose-500/15 text-rose-300",
      foot: refunds.length > 0 ? `${openRefunds} open request${openRefunds === 1 ? "" : "s"}` : "No refunds recorded",
      footTone: "text-pure/45",
    },
  ] as const;

  return (
    <AdminShell>
      <div className="space-y-6">
        {/* Heading */}
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-pure sm:text-[28px]">
              Admin Dashboard
            </h1>
            <p className="mt-1.5 text-sm text-pure/60">
              Live database overview of orders, sourcing, shipments and catalogue.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-xs text-pure/70">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Live database · All time
            </span>
            <Link
              href="/admin/search"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-goldlight px-4 text-xs font-semibold text-onyx transition-colors hover:bg-champagne"
            >
              Search Records
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Stats */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {statCards.map((card) => (
            <div
              key={card.label}
              className="rounded-2xl border border-white/[0.08] bg-[#171412] p-4 sm:p-5"
            >
              <div className="flex items-start gap-3">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${card.tone}`}>
                  <card.icon className="h-5 w-5" strokeWidth={1.7} />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-pure/60">{card.label}</p>
                  <p className="mt-1 truncate text-[22px] leading-tight font-semibold tracking-tight text-pure">
                    {card.value}
                  </p>
                </div>
              </div>
              <p className={`mt-3 text-[11px] ${card.footTone}`}>{card.foot}</p>
            </div>
          ))}
        </div>

        {/* Charts row */}
        <div className="grid gap-4 xl:grid-cols-[1.55fr_1fr_1fr]">
          {/* Sales & Orders Trend */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-pure">Sales &amp; Orders Trend</h2>
              <div className="flex items-center gap-4 text-[11px] text-pure/60">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-goldlight" /> Revenue (₦)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-violet-400" /> Orders
                </span>
              </div>
            </div>
            <div className="mt-4">
              {hasTrendActivity ? (
                <svg viewBox={`0 0 ${chart.width} ${chart.height}`} className="h-auto w-full" role="img" aria-label="Sales and orders trend over the last 14 days">
                  <defs>
                    <linearGradient id="revBar" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#e8cfaa" />
                      <stop offset="100%" stopColor="#8b6b55" />
                    </linearGradient>
                  </defs>
                  {[0, 0.5, 1].map((frac) => {
                    const y = chart.bottom - frac * plotHeight;
                    return (
                      <g key={frac}>
                        <line x1={chart.left} x2={chart.right} y1={y} y2={y} stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
                        <text x={chart.left - 8} y={y + 4} textAnchor="end" fontSize="10" fill="rgba(255,255,255,0.4)">
                          {frac === 1 ? formatNgn(maxRevenue) : formatNgn((maxRevenue * BigInt(Math.round(frac * 100))) / BigInt(100))}
                        </text>
                        <text x={chart.right + 2} y={y + 4} fontSize="10" fill="rgba(255,255,255,0.4)">
                          {Math.round(frac * maxOrders)}
                        </text>
                      </g>
                    );
                  })}
                  {bars.map((bar, i) => (
                    <rect
                      key={i}
                      x={bar.x}
                      y={bar.y}
                      width={barWidth}
                      height={Math.max(0, bar.height)}
                      rx="3"
                      fill="url(#revBar)"
                      opacity="0.9"
                    />
                  ))}
                  <polyline points={linePath} fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinejoin="round" />
                  {linePoints.map((point, i) =>
                    point.orders > 0 ? (
                      <circle key={i} cx={point.x} cy={point.y} r="3" fill="#a78bfa" stroke="#171412" strokeWidth="1.5" />
                    ) : null,
                  )}
                  {buckets.map((b, i) =>
                    i % 2 === 0 || i === buckets.length - 1 ? (
                      <text
                        key={b.key}
                        x={chart.left + i * barSlot + barSlot / 2}
                        y={chart.bottom + 20}
                        textAnchor="middle"
                        fontSize="10"
                        fill="rgba(255,255,255,0.4)"
                      >
                        {b.label}
                      </text>
                    ) : null,
                  )}
                </svg>
              ) : (
                <div className="flex h-[230px] flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.02] text-center">
                  <p className="text-sm font-medium text-pure/70">No order activity in the last 14 days</p>
                  <p className="mt-1 max-w-xs text-xs text-pure/40">
                    The chart plots live paid revenue and order counts from the database as orders arrive.
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* Orders by Status */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
            <h2 className="text-base font-semibold text-pure">Orders by Status</h2>
            {statusBreakdown.length === 0 ? (
              <div className="mt-4 flex h-[230px] flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.02] text-center">
                <p className="text-sm font-medium text-pure/70">No orders yet</p>
                <p className="mt-1 max-w-[200px] text-xs text-pure/40">
                  Status breakdown appears once orders exist.
                </p>
              </div>
            ) : (
              <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-center">
                <div
                  className="relative grid h-28 w-28 shrink-0 place-items-center rounded-full"
                  style={{ background: `conic-gradient(${donutGradient})` }}
                >
                  <div className="grid h-[72px] w-[72px] place-items-center rounded-full bg-[#171412] text-center">
                    <div>
                      <p className="text-lg leading-none font-semibold text-pure">{orders.length}</p>
                      <p className="mt-1 text-[10px] text-pure/50">Orders</p>
                    </div>
                  </div>
                </div>
                <ul className="w-full min-w-0 space-y-2">
                  {statusBreakdown.map((item) => (
                    <li key={item.status} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex min-w-0 items-center gap-2 text-pure/70">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="shrink-0 font-medium text-pure">
                        {item.count} <span className="font-normal text-pure/45">({item.percent}%)</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Market Performance */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-pure">Market Performance</h2>
              <Link href="/admin/markets" className="text-[11px] font-medium text-goldlight hover:underline">
                Manage
              </Link>
            </div>
            {marketPerformance.length === 0 ? (
              <p className="mt-4 text-xs text-pure/45">No markets configured yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {marketPerformance.map((market) => (
                  <li key={market.id} className="flex items-center justify-between gap-3 border-b border-white/[0.06] pb-3 last:border-0 last:pb-0">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="text-lg leading-none">{flagEmoji(market.country_code)}</span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-pure">
                          {market.name} <span className="text-pure/45">({market.base_currency_code})</span>
                        </p>
                        <p className="mt-0.5 text-[10px] text-pure/45">
                          {formatMoney(market.revenue, market.currency)} · {market.ordersCount} order{market.ordersCount === 1 ? "" : "s"}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${
                        market.status === "active"
                          ? "border-emerald-500/25 bg-emerald-500/15 text-emerald-300"
                          : market.status === "suspended"
                            ? "border-red-500/25 bg-red-500/15 text-red-300"
                            : "border-white/10 bg-white/[0.05] text-pure/60"
                      }`}
                    >
                      {market.status.replaceAll("_", " ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Promo banners */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="relative overflow-hidden rounded-2xl border border-goldlight/20 bg-gradient-to-r from-[#2a211a] via-[#3a2b20] to-[#4d3625] p-5 sm:p-6">
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-md">
                <h2 className="font-serif text-2xl text-pure">Global Supplier Hub</h2>
                <p className="mt-1.5 text-xs leading-5 text-pure/65">
                  Source, import and list products from global marketplaces such as 1688
                  and Alibaba.com through the TY Empire sourcing workflow.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-white px-2 py-0.5 text-xs font-bold text-[#e55a00]">1688</span>
                  <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-[#e55a00]">Alibaba.com</span>
                  <Link
                    href="/admin/supplier-hub"
                    className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-goldlight px-4 py-2 text-[11px] font-semibold text-onyx transition-colors hover:bg-champagne"
                  >
                    Supplier Hub
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
              <span className="hidden h-16 w-16 shrink-0 place-items-center rounded-full border border-goldlight/25 bg-white/[0.04] text-goldlight sm:grid">
                <Plane className="h-7 w-7" strokeWidth={1.5} />
              </span>
            </div>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-champagne/20 bg-gradient-to-r from-[#2b1d18] via-[#3c2740] to-[#4a2c29] p-5 sm:p-6">
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-md">
                <h2 className="font-serif text-2xl text-pure">Create a Promotion Campaign</h2>
                <p className="mt-1.5 text-xs leading-5 text-pure/65">
                  Promote live ready-stock products, seasonal edits and sourcing
                  services across the storefront.
                </p>
                <Link
                  href="/admin/modules/campaigns"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-goldlight px-4 py-2 text-[11px] font-semibold text-onyx transition-colors hover:bg-champagne"
                >
                  Campaigns
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <span className="hidden h-16 w-16 shrink-0 place-items-center rounded-full border border-champagne/25 bg-white/[0.04] text-goldlight sm:grid">
                <Megaphone className="h-7 w-7" strokeWidth={1.5} />
              </span>
            </div>
          </div>
        </div>

        {/* Bottom lists */}
        <div className="grid gap-4 xl:grid-cols-3">
          {/* Recent Orders */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-pure">Recent Orders</h2>
              <Link href="/admin/modules/orders" className="text-[11px] text-goldlight hover:underline">
                View All
              </Link>
            </div>
            {recentOrders.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
                <p className="text-sm text-pure/65">No orders yet</p>
                <p className="mt-1 text-xs text-pure/40">New orders will appear here automatically.</p>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06]">
                {recentOrders.map((order) => (
                  <li key={order.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-medium text-pure">{order.order_number}</p>
                      <p className="mt-0.5 truncate text-[10px] text-pure/45">
                        {customerNames.get(order.customer_id) ?? order.customer_email}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-[11px] font-medium whitespace-nowrap text-pure">
                        {formatNgn(order.total_kobo)}
                      </span>
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] whitespace-nowrap ${pillClass(ORDER_PILL, order.status)}`}>
                        {statusLabel(ORDER_STATUS_LABELS, order.status)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Latest Import Requests */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-pure">Latest Import Requests</h2>
              <Link href="/admin/modules/import-requests" className="text-[11px] text-goldlight hover:underline">
                View All
              </Link>
            </div>
            {recentRequests.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
                <p className="text-sm text-pure/65">No sourcing requests yet</p>
                <p className="mt-1 text-xs text-pure/40">Import-for-Me briefs will appear here.</p>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06]">
                {recentRequests.map((req) => (
                  <li key={req.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[10px] text-pure/45">{req.request_number}</p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-pure">{req.product_name}</p>
                    </div>
                    <span className={`mt-0.5 inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] whitespace-nowrap ${pillClass(SOURCING_PILL, req.status)}`}>
                      {statusLabel(SOURCING_STATUS_LABELS, req.status)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Shipments In Transit */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-pure">Shipments In Transit</h2>
              <Link href="/admin/modules/shipments" className="text-[11px] text-goldlight hover:underline">
                View All
              </Link>
            </div>
            {inTransitShipments.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
                <p className="text-sm text-pure/65">No shipments in transit</p>
                <p className="mt-1 text-xs text-pure/40">Active shipments and ETAs will appear here.</p>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06]">
                {inTransitShipments.slice(0, 5).map((shipment) => (
                  <li key={shipment.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-medium text-pure">
                        {shipment.tracking_number ?? shipment.shipment_number}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-pure/45">
                        {shipment.origin_country ?? "—"} → {shipment.destination_city ?? "Nigeria"}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-[10px] whitespace-nowrap text-pure/45">
                        ETA {formatShortDate(shipment.estimated_arrival_at)}
                      </span>
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] whitespace-nowrap ${pillClass(SHIPMENT_PILL, shipment.status)}`}>
                        {statusLabel(SHIPMENT_STATUS_LABELS, shipment.status)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-white/[0.08] bg-[#171412] px-5 py-4 text-[11px] text-pure/50">
          <span>Products in catalogue: <strong className="font-semibold text-pure/80">{productsCount}</strong></span>
          <span>Quotations: <strong className="font-semibold text-pure/80">{quotationsCount}</strong></span>
          <span>Active markets: <strong className="font-semibold text-pure/80">{markets.filter((m) => m.status === "active").length}</strong></span>
          {!ordersRes.error ? null : <span className="text-red-300">Orders could not be loaded.</span>}
        </div>
      </div>
    </AdminShell>
  );
}
