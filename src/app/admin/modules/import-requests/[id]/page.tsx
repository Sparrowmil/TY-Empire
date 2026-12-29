import Link from "next/link";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import {
  createQuotationAction,
  updateSourcingRequestAction,
} from "@/app/admin/modules/actions";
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
import { signSourcingPhotoPaths } from "@/lib/server/sourcing-photos";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

const SOURCING_STATUSES = [
  "submitted",
  "under_review",
  "researching",
  "quotation_ready",
  "awaiting_customer",
  "accepted",
  "rejected",
  "cancelled",
  "procurement",
  "in_transit",
  "delivered",
  "completed",
];

function defaultValidUntil(): string {
  return new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

export default async function AdminImportRequestDetailPage({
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
  const { data: request } = await supabase
    .from("sourcing_requests")
    .select(
      "id, request_number, customer_id, product_name, description, product_url, supplier_marketplace, source_country, quantity, preferred_variant, customer_budget_kobo, additional_instructions, status, assigned_to, created_at, updated_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (!request) notFound();

  const [{ data: customer }, { data: events }, { data: quotations }, { data: images }] =
    await Promise.all([
      supabase
        .from("customer_profiles")
        .select("full_name, email, phone")
        .eq("id", request.customer_id)
        .maybeSingle(),
      supabase
        .from("sourcing_request_events")
        .select("id, from_status, to_status, note, is_customer_visible, created_at")
        .eq("sourcing_request_id", id)
        .order("created_at", { ascending: false }),
      supabase
        .from("quotations")
        .select("id, quotation_number, version, status, total_kobo, deposit_required_kobo, valid_until, created_at")
        .eq("sourcing_request_id", id)
        .order("version", { ascending: false }),
      supabase
        .from("sourcing_request_images")
        .select("id, storage_path, file_name")
        .eq("sourcing_request_id", id)
        .order("created_at", { ascending: true }),
    ]);
  const photoUrls = await signSourcingPhotoPaths(
    (images ?? []).map((image) => image.storage_path),
  );

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl space-y-5">
        <AdminModuleHeader
          eyebrow="Import Request"
          title={`${request.request_number} · ${request.product_name}`}
          description={`Submitted ${formatDateTime(request.created_at)} by ${customer?.full_name || customer?.email || "Customer"}`}
          actions={
            <Link href="/admin/modules/import-requests" className={adminGhostButtonClass}>
              Back to Import Requests
            </Link>
          }
        />
        <AdminNotice notice={notice} error={error} />

        <div className="grid gap-5 lg:grid-cols-2">
          <AdminCard title="Customer Brief">
            <div className="space-y-2 text-xs leading-5 text-pure/70">
              <p>
                <span className="text-pure/45">Customer:</span> {customer?.full_name || "Customer"}
                {customer?.email ? ` · ${customer.email}` : ""}
                {customer?.phone ? ` · ${customer.phone}` : ""}
              </p>
              <p>
                <span className="text-pure/45">Status:</span>{" "}
                <StatusPill status={request.status} tone={statusTone(request.status)} />
              </p>
              <p>
                <span className="text-pure/45">Quantity:</span> {request.quantity}
              </p>
              {request.preferred_variant ? (
                <p>
                  <span className="text-pure/45">Preferred variant:</span> {request.preferred_variant}
                </p>
              ) : null}
              {request.source_country ? (
                <p>
                  <span className="text-pure/45">Source country:</span> {request.source_country}
                </p>
              ) : null}
              {request.supplier_marketplace ? (
                <p>
                  <span className="text-pure/45">Marketplace:</span> {request.supplier_marketplace}
                </p>
              ) : null}
              {request.product_url ? (
                <p className="break-all">
                  <span className="text-pure/45">Reference URL:</span> {request.product_url}
                </p>
              ) : null}
              {request.customer_budget_kobo !== null ? (
                <p>
                  <span className="text-pure/45">Customer budget:</span> {formatNgn(request.customer_budget_kobo)}
                </p>
              ) : null}
              <p className="whitespace-pre-line border-t border-white/10 pt-2">
                <span className="text-pure/45">Description:</span> {request.description}
              </p>
              {request.additional_instructions ? (
                <p className="whitespace-pre-line">
                  <span className="text-pure/45">Additional instructions:</span> {request.additional_instructions}
                </p>
              ) : null}
            </div>
          </AdminCard>

          <AdminCard title="Update Request" description="Status updates and notes are appended as sourcing events.">
            <form action={updateSourcingRequestAction} className="space-y-4">
              <input type="hidden" name="requestId" value={request.id} />
              <AdminField label="Status">
                <select name="status" defaultValue={request.status} className={adminInputClass}>
                  {SOURCING_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label="Assignment">
                <select name="assignment" defaultValue="keep" className={adminInputClass}>
                  <option value="keep">Keep current assignment</option>
                  <option value="me">Assign to me</option>
                  <option value="unassign">Unassign</option>
                </select>
              </AdminField>
              <AdminField label="Note (optional)">
                <textarea name="note" rows={3} className={adminInputClass} placeholder="Research findings or customer-facing update." />
              </AdminField>
              <label className="flex items-center gap-2 text-xs text-pure/70">
                <input type="checkbox" name="customerVisible" defaultChecked className="h-4 w-4 accent-goldlight" />
                Show event to customer and notify them
              </label>
              <button type="submit" className={adminButtonClass}>
                Save Request Update
              </button>
            </form>
          </AdminCard>
        </div>

        <AdminCard title={`Reference Photos (${images?.length ?? 0})`}>
          {images && images.length > 0 ? (
            <div className="flex flex-wrap gap-3">
              {images.map((image) => {
                const signedUrl = photoUrls.get(image.storage_path);
                return signedUrl ? (
                  <a
                    key={image.id}
                    href={signedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block h-28 w-28 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] transition-opacity hover:opacity-90"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={signedUrl}
                      alt={image.file_name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </a>
                ) : (
                  <div
                    key={image.id}
                    className="flex h-28 w-28 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] p-2 text-center text-[10px] leading-4 text-pure/50"
                  >
                    {image.file_name}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-pure/50">
              No reference photos were attached to this request.
            </p>
          )}
        </AdminCard>

        <AdminCard title={`Quotations (${quotations?.length ?? 0})`}>
          <AdminTable
            headers={["Quotation", "Version", "Status", "Total", "Deposit", "Valid Until", "Actions"]}
          >
            {(quotations ?? []).map((quotation) => (
              <tr key={quotation.id}>
                <td className="px-4 py-3 font-semibold text-pure">{quotation.quotation_number}</td>
                <td className="px-4 py-3 text-pure/60">v{quotation.version}</td>
                <td className="px-4 py-3">
                  <StatusPill status={quotation.status} tone={statusTone(quotation.status)} />
                </td>
                <td className="px-4 py-3 font-semibold text-pure">{formatNgn(quotation.total_kobo)}</td>
                <td className="px-4 py-3 text-pure/70">{formatNgn(quotation.deposit_required_kobo)}</td>
                <td className="px-4 py-3 text-pure/50">{formatDateTime(quotation.valid_until)}</td>
                <td className="px-4 py-3">
                  <Link href={`/admin/modules/quotations/${quotation.id}`} className="text-goldlight underline">
                    Open
                  </Link>
                </td>
              </tr>
            ))}
          </AdminTable>
        </AdminCard>

        <AdminCard
          title="Create Quotation"
          description="Customer-facing totals must equal the sum of component amounts. Supplier cost notes are stored separately and never shown to customers."
        >
          <form action={createQuotationAction} className="grid gap-4 md:grid-cols-3">
            <input type="hidden" name="requestId" value={request.id} />
            <div className="md:col-span-2">
              <AdminField label="Item Description">
                <input name="itemDescription" defaultValue={request.product_name} required className={adminInputClass} />
              </AdminField>
            </div>
            <AdminField label="Variant / Notes">
              <input name="variantNotes" defaultValue={request.preferred_variant ?? ""} className={adminInputClass} />
            </AdminField>
            <AdminField label="Quantity">
              <input name="quantity" required inputMode="numeric" defaultValue={request.quantity} className={adminInputClass} />
            </AdminField>
            <AdminField label="Unit Price (NGN)">
              <input name="unitPriceNaira" required inputMode="decimal" className={adminInputClass} />
            </AdminField>
            <AdminField label="Shipping (NGN)">
              <input name="shippingNaira" inputMode="decimal" className={adminInputClass} placeholder="0" />
            </AdminField>
            <AdminField label="Insurance (NGN)">
              <input name="insuranceNaira" inputMode="decimal" className={adminInputClass} placeholder="0" />
            </AdminField>
            <AdminField label="Duties & Taxes (NGN)" hint="Use verified rules only; never estimate customs.">
              <input name="dutiesNaira" inputMode="decimal" className={adminInputClass} placeholder="0" />
            </AdminField>
            <AdminField label="Handling Fee (NGN)">
              <input name="handlingNaira" inputMode="decimal" className={adminInputClass} placeholder="0" />
            </AdminField>
            <AdminField label="Service Charge (NGN)">
              <input name="serviceNaira" inputMode="decimal" className={adminInputClass} placeholder="0" />
            </AdminField>
            <AdminField label="Local Delivery (NGN)">
              <input name="localDeliveryNaira" inputMode="decimal" className={adminInputClass} placeholder="0" />
            </AdminField>
            <AdminField label="Deposit (%)">
              <input name="depositPercent" inputMode="decimal" defaultValue="100" className={adminInputClass} />
            </AdminField>
            <AdminField label="Est. Delivery Min (days)">
              <input name="estimatedMinDays" inputMode="numeric" className={adminInputClass} />
            </AdminField>
            <AdminField label="Est. Delivery Max (days)">
              <input name="estimatedMaxDays" inputMode="numeric" className={adminInputClass} />
            </AdminField>
            <AdminField label="Valid Until">
              <input
                name="validUntil"
                type="datetime-local"
                required
                defaultValue={defaultValidUntil()}
                className={adminInputClass}
              />
            </AdminField>
            <AdminField label="Internal Supplier Cost (NGN)" hint="Confidential; never shown to customers.">
              <input name="internalSupplierCostNaira" inputMode="decimal" className={adminInputClass} />
            </AdminField>
            <AdminField label="Supplier Reference">
              <input name="supplierReference" className={adminInputClass} />
            </AdminField>
            <div className="md:col-span-3">
              <AdminField label="Customer Notes">
                <textarea name="customerNotes" rows={2} className={adminInputClass} />
              </AdminField>
            </div>
            <div className="md:col-span-3">
              <AdminField label="Internal Notes">
                <textarea name="internalNotes" rows={2} className={adminInputClass} />
              </AdminField>
            </div>
            <label className="flex items-center gap-2 text-xs text-pure/70">
              <input type="checkbox" name="sendNow" defaultChecked className="h-4 w-4 accent-goldlight" />
              Send quotation to customer now
            </label>
            <div className="md:col-span-3">
              <button type="submit" className={adminButtonClass}>
                Create Quotation
              </button>
            </div>
          </form>
        </AdminCard>

        <AdminCard title={`Sourcing Timeline (${events?.length ?? 0})`}>
          <AdminTable headers={["When", "Transition", "Note", "Visible"]}>
            {(events ?? []).map((event) => (
              <tr key={event.id}>
                <td className="px-4 py-3 text-pure/50">{formatDateTime(event.created_at)}</td>
                <td className="px-4 py-3 text-pure/70">
                  {event.from_status ? `${event.from_status.replaceAll("_", " ")} → ` : ""}
                  {event.to_status.replaceAll("_", " ")}
                </td>
                <td className="px-4 py-3 text-pure/80">{event.note ?? "—"}</td>
                <td className="px-4 py-3 text-pure/60">{event.is_customer_visible ? "Customer" : "Internal"}</td>
              </tr>
            ))}
          </AdminTable>
        </AdminCard>
      </div>
    </AdminShell>
  );
}
