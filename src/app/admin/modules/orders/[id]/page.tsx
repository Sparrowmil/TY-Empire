import Link from "next/link";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { updateOrderStatusAction } from "@/app/admin/modules/actions";
import {
  AdminCard,
  AdminField,
  AdminModuleHeader,
  AdminNotice,
  AdminTable,
  StatusPill,
  adminButtonClass,
  adminGhostButtonClass,
  adminInputClass,
  formatDateTime,
  statusTone,
} from "@/components/admin/admin-ui";
import { AdminShell } from "@/components/layout/admin-shell";
import { formatNgn } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

export const instant = false;

const ORDER_STATUSES = [
  "pending_payment",
  "confirmed",
  "partially_paid",
  "processing",
  "partially_fulfilled",
  "shipped",
  "delivered",
  "completed",
  "cancelled",
  "refunded",
];

function deliveryAddress(snapshot: Json): string[] {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return [];
  const record = snapshot as Record<string, Json>;
  return Object.values(record)
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
}

export default async function AdminOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { id } = await params;
  const { notice, error } = await searchParams;
  await io();
  const supabase = await createClient();
  const { data: order } = await supabase
    .from("orders")
    .select(
      "id, order_number, customer_id, customer_email, customer_phone, order_type, status, payment_status, fulfillment_status, currency_code, subtotal_kobo, discount_kobo, shipping_kobo, tax_kobo, total_kobo, deposit_required_kobo, amount_paid_kobo, outstanding_balance_kobo, delivery_address_snapshot, customer_notes, created_at, updated_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (!order) notFound();

  const [{ data: items }, { data: events }, { data: payments }, { data: shipments }] =
    await Promise.all([
      supabase
        .from("order_items")
        .select("id, fulfilment_type, product_name, variant_name, sku, unit_price_kobo, quantity, line_total_kobo")
        .eq("order_id", id),
      supabase
        .from("order_events")
        .select("id, event_type, description, is_customer_visible, created_at")
        .eq("order_id", id)
        .order("created_at", { ascending: false }),
      supabase
        .from("payments")
        .select("id, payment_reference, provider, payment_type, amount_kobo, currency_code, status, created_at, verified_at")
        .eq("order_id", id)
        .order("created_at", { ascending: false }),
      supabase
        .from("shipments")
        .select("id, shipment_number, status, carrier, tracking_number")
        .eq("order_id", id),
    ]);

  const addressLines = deliveryAddress(order.delivery_address_snapshot);

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl space-y-5">
        <AdminModuleHeader
          eyebrow="Order Management"
          title={order.order_number}
          description={`Placed ${formatDateTime(order.created_at)} · ${order.customer_email}`}
          actions={
            <>
              <Link href={`/admin/orders/${order.id}`} className={adminButtonClass}>
                1688 Procurement
              </Link>
              <Link href="/admin/modules/orders" className={adminGhostButtonClass}>
                Back to Orders
              </Link>
            </>
          }
        />
        <AdminNotice notice={notice} error={error} />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <AdminCard>
            <p className="text-[11px] text-pure/50">Status</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <StatusPill status={order.status} tone={statusTone(order.status)} />
              <StatusPill
                status={order.fulfillment_status}
                tone={statusTone(order.fulfillment_status)}
              />
            </div>
          </AdminCard>
          <AdminCard>
            <p className="text-[11px] text-pure/50">Payment Status</p>
            <div className="mt-2">
              <StatusPill status={order.payment_status} tone={statusTone(order.payment_status)} />
            </div>
          </AdminCard>
          <AdminCard>
            <p className="text-[11px] text-pure/50">Order Total</p>
            <p className="mt-2 text-xl font-semibold text-pure">{formatNgn(order.total_kobo)}</p>
            <p className="mt-1 text-[11px] text-pure/45">Paid {formatNgn(order.amount_paid_kobo)}</p>
          </AdminCard>
          <AdminCard>
            <p className="text-[11px] text-pure/50">Outstanding</p>
            <p className="mt-2 text-xl font-semibold text-pure">{formatNgn(order.outstanding_balance_kobo)}</p>
            <p className="mt-1 text-[11px] capitalize text-pure/45">{order.order_type.replaceAll("_", " ")}</p>
          </AdminCard>
        </div>

        <AdminCard title="Items">
          <AdminTable headers={["Item", "Type", "Unit Price", "Qty", "Line Total"]}>
            {(items ?? []).map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3">
                  <p className="font-semibold text-pure">{item.product_name}</p>
                  <p className="text-[11px] text-pure/45">
                    {item.variant_name ?? "Default"}
                    {item.sku ? ` · ${item.sku}` : ""}
                  </p>
                </td>
                <td className="px-4 py-3 capitalize text-pure/70">
                  {item.fulfilment_type.replaceAll("_", " ")}
                </td>
                <td className="px-4 py-3 text-pure/70">{formatNgn(item.unit_price_kobo)}</td>
                <td className="px-4 py-3 text-pure/70">{item.quantity}</td>
                <td className="px-4 py-3 font-semibold text-pure">{formatNgn(item.line_total_kobo)}</td>
              </tr>
            ))}
          </AdminTable>
          <dl className="mt-4 space-y-2 text-xs text-pure/70">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{formatNgn(order.subtotal_kobo)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Discount</dt>
              <dd>{formatNgn(order.discount_kobo)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Delivery</dt>
              <dd>{formatNgn(order.shipping_kobo)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Tax</dt>
              <dd>{formatNgn(order.tax_kobo)}</dd>
            </div>
            <div className="flex justify-between border-t border-white/10 pt-2 text-sm font-semibold text-pure">
              <dt>Total</dt>
              <dd>{formatNgn(order.total_kobo)}</dd>
            </div>
          </dl>
        </AdminCard>

        <div className="grid gap-5 lg:grid-cols-2">
          <AdminCard title="Delivery & Customer">
            <div className="space-y-2 text-xs leading-5 text-pure/70">
              <p>
                <span className="text-pure/45">Email:</span> {order.customer_email}
              </p>
              <p>
                <span className="text-pure/45">Phone:</span> {order.customer_phone ?? "—"}
              </p>
              {addressLines.length > 0 ? (
                <p>
                  <span className="text-pure/45">Address:</span> {addressLines.join(", ")}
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

          <AdminCard title="Update Order Status" description="Only order workflow status changes are allowed here. Payment status changes exclusively through verified server-side payment processing.">
            <form action={updateOrderStatusAction} className="space-y-4">
              <input type="hidden" name="orderId" value={order.id} />
              <AdminField label="New Status">
                <select name="status" defaultValue={order.status} className={adminInputClass}>
                  {ORDER_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label="Customer-visible Note (optional)">
                <textarea name="note" rows={2} className={adminInputClass} placeholder="Included in the order timeline if visible." />
              </AdminField>
              <label className="flex items-center gap-2 text-xs text-pure/70">
                <input type="checkbox" name="customerVisible" defaultChecked className="h-4 w-4 accent-goldlight" />
                Show event to customer and notify them
              </label>
              <button type="submit" className={adminButtonClass}>
                Save Status
              </button>
            </form>
          </AdminCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <AdminCard title="Payment Records">
            <AdminTable headers={["Reference", "Provider", "Amount", "Status"]} minWidthClass="min-w-[460px]">
              {(payments ?? []).map((payment) => (
                <tr key={payment.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-pure">{payment.payment_reference}</p>
                    <p className="text-[11px] capitalize text-pure/45">
                      {payment.provider.replaceAll("_", " ")} · {payment.payment_type}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-pure/60">{formatDateTime(payment.created_at)}</td>
                  <td className="px-4 py-3 font-semibold text-pure">{formatNgn(payment.amount_kobo)}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={payment.status} tone={statusTone(payment.status)} />
                  </td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>

          <AdminCard title="Shipments">
            <AdminTable headers={["Shipment", "Carrier", "Status"]} minWidthClass="min-w-[360px]">
              {(shipments ?? []).map((shipment) => (
                <tr key={shipment.id}>
                  <td className="px-4 py-3">
                    <Link href={`/admin/modules/shipments/${shipment.id}`} className="font-semibold text-goldlight underline">
                      {shipment.shipment_number}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-pure/60">{shipment.carrier ?? "—"}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={shipment.status} tone={statusTone(shipment.status)} />
                  </td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        </div>

        <AdminCard title={`Order Timeline (${events?.length ?? 0})`}>
          <AdminTable headers={["When", "Event", "Description", "Visible"]}>
            {(events ?? []).map((event) => (
              <tr key={event.id}>
                <td className="px-4 py-3 text-pure/50">{formatDateTime(event.created_at)}</td>
                <td className="px-4 py-3 capitalize text-pure/70">{event.event_type.replaceAll("_", " ")}</td>
                <td className="px-4 py-3 text-pure/80">{event.description}</td>
                <td className="px-4 py-3 text-pure/60">{event.is_customer_visible ? "Customer" : "Internal"}</td>
              </tr>
            ))}
          </AdminTable>
        </AdminCard>
      </div>
    </AdminShell>
  );
}
