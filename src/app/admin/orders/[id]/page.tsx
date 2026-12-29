import { io } from "next/cache";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  AdminCard,
  AdminModuleHeader,
  AdminNotice,
  AdminTable,
  StatusPill,
  adminGhostButtonClass,
  formatDateTime,
  statusTone,
} from "@/components/admin/admin-ui";
import { CopyButton } from "@/components/admin/copy-button";
import { AdminShell } from "@/components/layout/admin-shell";
import { canonical1688OfferUrl, extract1688OfferId } from "@/lib/1688";
import { formatNgn } from "@/lib/money";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { isAdminUser } from "@/lib/supabase/admin-guard";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

export const instant = false;

function formatCnyAmount(value: number | string): string {
  const raw = String(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) return raw;
  const [whole, fraction = ""] = raw.split(".");
  return `${whole}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}

function addressLines(snapshot: Json): string[] {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return [];
  const record = snapshot as Record<string, Json>;
  return Object.values(record)
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
}

function external1688Url(sourceUrl: string, offerId: string): string {
  const trimmed = sourceUrl.trim();
  if (trimmed && extract1688OfferId(trimmed) === offerId) {
    return trimmed;
  }
  return canonical1688OfferUrl(offerId);
}

export default async function AdminOrderProcurementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await io();
  const user = await getAuthenticatedUser();
  const { id } = await params;
  if (!user) redirect(`/admin/login?next=/admin/orders/${id}`);
  if (!isAdminUser(user)) {
    return (
      <AdminShell>
        <div className="mx-auto max-w-4xl">
          <AdminNotice error="Administrator access is required to view supplier procurement details." />
        </div>
      </AdminShell>
    );
  }

  const supabase = await createClient();
  const { data: order } = await supabase
    .from("orders")
    .select(
      "id, order_number, customer_id, customer_email, customer_phone, order_type, status, payment_status, fulfillment_status, currency_code, subtotal_kobo, shipping_kobo, tax_kobo, total_kobo, amount_paid_kobo, outstanding_balance_kobo, delivery_address_snapshot, customer_notes, created_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (!order) notFound();

  const { data: items } = await supabase
    .from("order_items")
    .select(
      "id, product_id, variant_id, fulfilment_type, product_name, variant_name, sku, unit_price_kobo, quantity, line_total_kobo",
    )
    .eq("order_id", order.id);

  const orderItems = items ?? [];
  const variantIds = orderItems
    .map((item) => item.variant_id)
    .filter((value): value is string => Boolean(value));
  const { data: sourcingRows } =
    variantIds.length > 0
      ? await supabase
          .from("sourcing_1688_map")
          .select(
            "variant_id, offer_id, source_url, store_name, sku_id_1688, sku_chinese_label, cost_cny, domestic_cny, moq, last_synced_at",
          )
          .in("variant_id", variantIds)
      : { data: [] };
  const sourcingByVariant = new Map(
    (sourcingRows ?? []).map((row) => [row.variant_id, row]),
  );

  const mappedItems = orderItems
    .map((item) => ({
      item,
      sourcing: item.variant_id ? sourcingByVariant.get(item.variant_id) ?? null : null,
    }))
    .filter((entry) => entry.sourcing !== null);
  const address = addressLines(order.delivery_address_snapshot);

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl space-y-5">
        <AdminModuleHeader
          eyebrow="1688 Procurement"
          title={order.order_number}
          description={`Placed ${formatDateTime(order.created_at)} · ${order.customer_email}`}
          actions={
            <>
              <Link
                href={`/admin/modules/orders/${order.id}`}
                className={adminGhostButtonClass}
              >
                Order management
              </Link>
              <Link href="/admin/modules/orders" className={adminGhostButtonClass}>
                All orders
              </Link>
            </>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <AdminCard>
            <p className="text-[11px] text-pure/50">Order status</p>
            <div className="mt-2">
              <StatusPill status={order.status} tone={statusTone(order.status)} />
            </div>
          </AdminCard>
          <AdminCard>
            <p className="text-[11px] text-pure/50">Payment status</p>
            <div className="mt-2">
              <StatusPill status={order.payment_status} tone={statusTone(order.payment_status)} />
            </div>
          </AdminCard>
          <AdminCard>
            <p className="text-[11px] text-pure/50">Procurement status</p>
            <div className="mt-2">
              <StatusPill
                status={order.fulfillment_status}
                tone={statusTone(order.fulfillment_status)}
              />
            </div>
          </AdminCard>
          <AdminCard>
            <p className="text-[11px] text-pure/50">Order total</p>
            <p className="mt-2 text-xl font-semibold text-pure">{formatNgn(order.total_kobo)}</p>
            <p className="mt-1 text-[11px] text-pure/45">
              Paid {formatNgn(order.amount_paid_kobo)}
            </p>
          </AdminCard>
        </div>

        {order.fulfillment_status === "awaiting_payment" ? (
          <AdminNotice notice="This order has not been marked as ready for 1688 purchasing yet. Supplier links are shown for review only until verified payment confirms the order." />
        ) : null}

        <AdminCard
          title="Supplier purchase list"
          description="Admin-only sourcing details for items mapped to 1688. Copy the exact Chinese SKU label and open the 1688 offer to place the manual supplier order. Never share these details with customers."
        >
          {mappedItems.length === 0 ? (
            <p className="rounded-xl border border-white/[0.08] bg-black/20 px-4 py-4 text-xs text-pure/55">
              No order items are linked to a 1688 sourcing record. Ready-stock and quotation
              items are handled through the standard order management workflow.
            </p>
          ) : (
            <div className="space-y-4">
              {mappedItems.map(({ item, sourcing }) => {
                if (!sourcing) return null;
                const offerUrl = external1688Url(sourcing.source_url, sourcing.offer_id);
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-white/[0.08] bg-black/20 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-pure">{item.product_name}</p>
                        <p className="mt-1 text-[11px] text-pure/50">
                          {item.variant_name ?? "Default"}
                          {item.sku ? ` · ${item.sku}` : ""} · Qty {item.quantity}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold text-pure">
                          {formatNgn(item.line_total_kobo)}
                        </p>
                        <p className="text-[10px] text-pure/45">
                          {formatNgn(item.unit_price_kobo)} each
                        </p>
                      </div>
                    </div>

                    <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                        <dt className="text-[10px] tracking-[0.12em] text-pure/45 uppercase">
                          1688 store
                        </dt>
                        <dd className="mt-1 break-words text-pure/85">
                          {sourcing.store_name || "Not supplied"}
                        </dd>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                        <dt className="text-[10px] tracking-[0.12em] text-pure/45 uppercase">
                          Offer ID
                        </dt>
                        <dd className="mt-1 break-all font-mono text-[11px] text-pure/85">
                          {sourcing.offer_id}
                        </dd>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                        <dt className="text-[10px] tracking-[0.12em] text-pure/45 uppercase">
                          1688 SKU ID
                        </dt>
                        <dd className="mt-1 break-all font-mono text-[11px] text-pure/85">
                          {sourcing.sku_id_1688 || "—"}
                        </dd>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                        <dt className="text-[10px] tracking-[0.12em] text-pure/45 uppercase">
                          Supplier cost (CNY)
                        </dt>
                        <dd className="mt-1 text-pure/85">
                          ¥{formatCnyAmount(sourcing.cost_cny)} + ¥{formatCnyAmount(sourcing.domestic_cny)} domestic
                        </dd>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                        <dt className="text-[10px] tracking-[0.12em] text-pure/45 uppercase">
                          MOQ per unit
                        </dt>
                        <dd className="mt-1 text-pure/85">{sourcing.moq}</dd>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                        <dt className="text-[10px] tracking-[0.12em] text-pure/45 uppercase">
                          Last synced
                        </dt>
                        <dd className="mt-1 text-pure/85">
                          {formatDateTime(sourcing.last_synced_at)}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-4 rounded-xl border border-goldlight/25 bg-goldlight/[0.05] px-3 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold tracking-[0.12em] text-goldlight uppercase">
                          Exact Chinese SKU label
                        </span>
                        <CopyButton
                          value={sourcing.sku_chinese_label}
                          label="Copy Chinese SKU"
                          copiedLabel="Copied SKU"
                        />
                      </div>
                      <p className="mt-2 break-words font-mono text-sm text-pure">
                        {sourcing.sku_chinese_label}
                      </p>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <a
                        href={offerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center rounded-full border border-goldlight/40 px-3 py-1.5 text-[10px] font-semibold text-goldlight transition-colors hover:bg-goldlight/10"
                      >
                        Open 1688 offer
                      </a>
                      <CopyButton
                        value={offerUrl}
                        label="Copy offer URL"
                        copiedLabel="Copied URL"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </AdminCard>

        <div className="grid gap-5 lg:grid-cols-2">
          <AdminCard title="Customer delivery">
            <div className="space-y-2 text-xs leading-5 text-pure/70">
              <p>
                <span className="text-pure/45">Email:</span> {order.customer_email}
              </p>
              <p>
                <span className="text-pure/45">Phone:</span> {order.customer_phone ?? "—"}
              </p>
              {address.length > 0 ? (
                <p>
                  <span className="text-pure/45">Address:</span> {address.join(", ")}
                </p>
              ) : (
                <p className="text-pure/45">No delivery snapshot fields recorded.</p>
              )}
              {order.customer_notes ? (
                <p>
                  <span className="text-pure/45">Customer notes:</span> {order.customer_notes}
                </p>
              ) : null}
            </div>
          </AdminCard>

          <AdminCard title="All order items">
            <AdminTable
              headers={["Item", "Type", "Qty", "Line total"]}
              minWidthClass="min-w-[440px]"
            >
              {orderItems.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-pure">{item.product_name}</p>
                    <p className="text-[11px] text-pure/45">
                      {item.variant_name ?? "Default"}
                      {item.variant_id && sourcingByVariant.has(item.variant_id)
                        ? " · 1688 mapped"
                        : ""}
                    </p>
                  </td>
                  <td className="px-4 py-3 capitalize text-pure/70">
                    {item.fulfilment_type.replaceAll("_", " ")}
                  </td>
                  <td className="px-4 py-3 text-pure/70">{item.quantity}</td>
                  <td className="px-4 py-3 font-semibold text-pure">
                    {formatNgn(item.line_total_kobo)}
                  </td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        </div>
      </div>
    </AdminShell>
  );
}
