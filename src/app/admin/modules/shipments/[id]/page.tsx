import Link from "next/link";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { updateShipmentAction } from "@/app/admin/modules/actions";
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
import { createClient } from "@/lib/supabase/server";

export const instant = false;

const SHIPMENT_STATUSES = [
  "preparing",
  "supplier_dispatched",
  "in_transit",
  "customs_processing",
  "arrived_nigeria",
  "out_for_delivery",
  "delivered",
  "delayed",
  "returned",
];

export default async function AdminShipmentDetailPage({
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
  const { data: shipment } = await supabase
    .from("shipments")
    .select(
      "id, shipment_number, order_id, sourcing_request_id, carrier, shipping_method, tracking_number, origin_country, destination_city, destination_country_code, status, dispatched_at, estimated_arrival_at, actual_arrival_at, delivered_at, internal_notes, created_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (!shipment) notFound();

  const [{ data: events }, { data: order }, { data: request }] = await Promise.all([
    supabase
      .from("shipment_events")
      .select("id, status, location, description, occurred_at, is_customer_visible")
      .eq("shipment_id", id)
      .order("occurred_at", { ascending: false }),
    shipment.order_id
      ? supabase.from("orders").select("id, order_number").eq("id", shipment.order_id).maybeSingle()
      : Promise.resolve({ data: null }),
    shipment.sourcing_request_id
      ? supabase
          .from("sourcing_requests")
          .select("id, request_number, product_name")
          .eq("id", shipment.sourcing_request_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return (
    <AdminShell>
      <div className="mx-auto max-w-4xl space-y-5">
        <AdminModuleHeader
          eyebrow="Shipment Tracking"
          title={shipment.shipment_number}
          description={`${shipment.origin_country ?? "Origin"} → ${shipment.destination_city ?? shipment.destination_country_code ?? "Destination"}`}
          actions={
            <Link href="/admin/modules/shipments" className={adminGhostButtonClass}>
              Back to Shipments
            </Link>
          }
        />
        <AdminNotice notice={notice} error={error} />

        <div className="grid gap-5 lg:grid-cols-2">
          <AdminCard title="Shipment Details">
            <div className="space-y-2 text-xs leading-5 text-pure/70">
              <p>
                <span className="text-pure/45">Status:</span>{" "}
                <StatusPill status={shipment.status} tone={statusTone(shipment.status)} />
              </p>
              <p>
                <span className="text-pure/45">Carrier:</span> {shipment.carrier ?? "—"}
                {shipment.shipping_method ? ` · ${shipment.shipping_method}` : ""}
              </p>
              <p>
                <span className="text-pure/45">Tracking:</span> {shipment.tracking_number ?? "—"}
              </p>
              <p>
                <span className="text-pure/45">Route:</span> {shipment.origin_country ?? "—"} →{" "}
                {shipment.destination_city ?? "—"} ({shipment.destination_country_code ?? "—"})
              </p>
              <p>
                <span className="text-pure/45">Dispatched:</span> {formatDateTime(shipment.dispatched_at)}
              </p>
              <p>
                <span className="text-pure/45">Estimated arrival:</span>{" "}
                {formatDateTime(shipment.estimated_arrival_at)}
              </p>
              <p>
                <span className="text-pure/45">Arrived:</span> {formatDateTime(shipment.actual_arrival_at)}
              </p>
              <p>
                <span className="text-pure/45">Delivered:</span> {formatDateTime(shipment.delivered_at)}
              </p>
              <p>
                <span className="text-pure/45">Linked order:</span>{" "}
                {order ? (
                  <Link href={`/admin/modules/orders/${order.id}`} className="text-goldlight underline">
                    {order.order_number}
                  </Link>
                ) : (
                  "—"
                )}
              </p>
              <p>
                <span className="text-pure/45">Linked request:</span>{" "}
                {request ? (
                  <Link href={`/admin/modules/import-requests/${request.id}`} className="text-goldlight underline">
                    {request.request_number} · {request.product_name}
                  </Link>
                ) : (
                  "—"
                )}
              </p>
              {shipment.internal_notes ? (
                <p className="border-t border-white/10 pt-2">
                  <span className="text-pure/45">Internal notes:</span> {shipment.internal_notes}
                </p>
              ) : null}
            </div>
          </AdminCard>

          <AdminCard title="Add Tracking Update" description="Saves a shipment event and optionally exposes it to the customer.">
            <form action={updateShipmentAction} className="space-y-4">
              <input type="hidden" name="shipmentId" value={shipment.id} />
              <AdminField label="Status">
                <select name="status" defaultValue={shipment.status} className={adminInputClass}>
                  {SHIPMENT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label="Location">
                <input name="location" className={adminInputClass} placeholder="e.g. Guangzhou, China" />
              </AdminField>
              <AdminField label="Customer-facing Update">
                <textarea name="description" required rows={3} className={adminInputClass} placeholder="Describe the milestone for the customer." />
              </AdminField>
              <label className="flex items-center gap-2 text-xs text-pure/70">
                <input type="checkbox" name="customerVisible" defaultChecked className="h-4 w-4 accent-goldlight" />
                Show on customer order tracking and notify them
              </label>
              <button type="submit" className={adminButtonClass}>
                Save Tracking Update
              </button>
            </form>
          </AdminCard>
        </div>

        <AdminCard title={`Tracking History (${events?.length ?? 0})`}>
          <AdminTable headers={["When", "Status", "Location", "Description", "Visible"]}>
            {(events ?? []).map((event) => (
              <tr key={event.id}>
                <td className="px-4 py-3 text-pure/50">{formatDateTime(event.occurred_at)}</td>
                <td className="px-4 py-3">
                  <StatusPill status={event.status} tone={statusTone(event.status)} />
                </td>
                <td className="px-4 py-3 text-pure/70">{event.location ?? "—"}</td>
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
