import Link from "next/link";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import {
  sendQuotationAction,
  updateQuotationStatusAction,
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
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AdminQuotationDetailPage({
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
  const { data: quotation } = await supabase
    .from("quotations")
    .select(
      "id, quotation_number, sourcing_request_id, customer_id, version, status, currency_code, subtotal_kobo, shipping_kobo, insurance_kobo, duties_taxes_kobo, handling_fee_kobo, service_charge_kobo, local_delivery_kobo, total_kobo, deposit_basis_points, deposit_required_kobo, estimated_delivery_min_days, estimated_delivery_max_days, valid_until, customer_notes, sent_at, accepted_at, rejected_at, rejection_reason, created_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (!quotation) notFound();

  const [{ data: request }, { data: items }, { data: internalCost }] = await Promise.all([
    supabase
      .from("sourcing_requests")
      .select("id, request_number, product_name, customer_id")
      .eq("id", quotation.sourcing_request_id)
      .maybeSingle(),
    supabase
      .from("quotation_items")
      .select("id, description, variant_notes, quantity, unit_price_kobo, line_total_kobo")
      .eq("quotation_id", id)
      .order("sort_order"),
    supabase
      .from("quotation_internal_costs")
      .select("supplier_reference, foreign_currency_code, supplier_cost_minor, exchange_rate_to_ngn, supplier_cost_ngn_kobo, internal_notes")
      .eq("quotation_id", id)
      .maybeSingle(),
  ]);

  const components = [
    { label: "Subtotal", value: quotation.subtotal_kobo },
    { label: "Shipping", value: quotation.shipping_kobo },
    { label: "Insurance", value: quotation.insurance_kobo },
    { label: "Duties & Taxes", value: quotation.duties_taxes_kobo },
    { label: "Handling", value: quotation.handling_fee_kobo },
    { label: "Service Charge", value: quotation.service_charge_kobo },
    { label: "Local Delivery", value: quotation.local_delivery_kobo },
  ];

  const canSend = quotation.status === "draft";
  const canChangeStatus = ["draft", "sent", "cancelled", "superseded"].includes(quotation.status);

  return (
    <AdminShell>
      <div className="mx-auto max-w-4xl space-y-5">
        <AdminModuleHeader
          eyebrow="Quotation"
          title={quotation.quotation_number}
          description={`${request?.product_name ?? "Import request"} · version ${quotation.version} · created ${formatDateTime(quotation.created_at)}`}
          actions={
            <>
              <Link href="/admin/modules/quotations" className={adminGhostButtonClass}>
                Back to Quotations
              </Link>
              {request ? (
                <Link href={`/admin/modules/import-requests/${request.id}`} className={adminGhostButtonClass}>
                  Open Request
                </Link>
              ) : null}
            </>
          }
        />
        <AdminNotice notice={notice} error={error} />

        <AdminCard>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <StatusPill status={quotation.status} tone={statusTone(quotation.status)} />
              <span className="text-xs text-pure/50">Valid until {formatDateTime(quotation.valid_until)}</span>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-pure/45">Total</p>
              <p className="text-2xl font-semibold text-pure">{formatNgn(quotation.total_kobo)}</p>
              <p className="text-[11px] text-pure/45">
                Deposit {formatNgn(quotation.deposit_required_kobo)} ({quotation.deposit_basis_points / 100}%)
              </p>
            </div>
          </div>
          {quotation.customer_notes ? (
            <p className="mt-4 whitespace-pre-line border-t border-white/10 pt-3 text-xs leading-5 text-pure/70">
              {quotation.customer_notes}
            </p>
          ) : null}
          {quotation.rejection_reason ? (
            <p className="mt-3 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              Customer rejection reason: {quotation.rejection_reason}
            </p>
          ) : null}
        </AdminCard>

        {canSend || canChangeStatus ? (
          <AdminCard title="Quotation Actions">
            <div className="flex flex-wrap items-end gap-4">
              {canSend ? (
                <form action={sendQuotationAction}>
                  <input type="hidden" name="quotationId" value={quotation.id} />
                  <button type="submit" className={adminButtonClass}>
                    Send to Customer
                  </button>
                </form>
              ) : null}
              {canChangeStatus ? (
                <form action={updateQuotationStatusAction} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="quotationId" value={quotation.id} />
                  <AdminField label="Set Status">
                    <select name="status" defaultValue="cancelled" className={adminInputClass}>
                      <option value="draft">draft</option>
                      <option value="sent">sent</option>
                      <option value="superseded">superseded</option>
                      <option value="cancelled">cancelled</option>
                    </select>
                  </AdminField>
                  <button type="submit" className={adminGhostButtonClass}>
                    Update Status
                  </button>
                </form>
              ) : null}
            </div>
            <p className="mt-3 text-[11px] leading-5 text-pure/40">
              Customer acceptance, rejection and expiry are recorded by the platform only.
            </p>
          </AdminCard>
        ) : null}

        <AdminCard title="Quotation Items">
          <AdminTable headers={["Description", "Variant Notes", "Qty", "Unit Price", "Line Total"]}>
            {(items ?? []).map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3 font-semibold text-pure">{item.description}</td>
                <td className="px-4 py-3 text-pure/60">{item.variant_notes ?? "—"}</td>
                <td className="px-4 py-3 text-pure/70">{item.quantity}</td>
                <td className="px-4 py-3 text-pure/70">{formatNgn(item.unit_price_kobo)}</td>
                <td className="px-4 py-3 font-semibold text-pure">{formatNgn(item.line_total_kobo)}</td>
              </tr>
            ))}
          </AdminTable>
        </AdminCard>

        <div className="grid gap-5 lg:grid-cols-2">
          <AdminCard title="Price Components">
            <dl className="space-y-2 text-xs text-pure/70">
              {components.map((component) => (
                <div key={component.label} className="flex justify-between">
                  <dt>{component.label}</dt>
                  <dd>{formatNgn(component.value)}</dd>
                </div>
              ))}
              <div className="flex justify-between border-t border-white/10 pt-2 text-sm font-semibold text-pure">
                <dt>Total</dt>
                <dd>{formatNgn(quotation.total_kobo)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-pure/45">
              Estimated delivery:{" "}
              {quotation.estimated_delivery_min_days !== null || quotation.estimated_delivery_max_days !== null
                ? `${quotation.estimated_delivery_min_days ?? "?"}–${quotation.estimated_delivery_max_days ?? "?"} days`
                : "not specified"}
            </p>
          </AdminCard>

          <AdminCard title="Internal Cost Sheet" description="Confidential. Never exposed on customer pages.">
            {internalCost ? (
              <dl className="space-y-2 text-xs text-pure/70">
                <div className="flex justify-between">
                  <dt>Supplier cost (NGN)</dt>
                  <dd>{formatNgn(internalCost.supplier_cost_ngn_kobo)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Supplier reference</dt>
                  <dd>{internalCost.supplier_reference ?? "—"}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>FX snapshot</dt>
                  <dd>
                    {internalCost.foreign_currency_code} {internalCost.exchange_rate_to_ngn}
                  </dd>
                </div>
                {internalCost.internal_notes ? (
                  <p className="border-t border-white/10 pt-2 text-pure/60">{internalCost.internal_notes}</p>
                ) : null}
              </dl>
            ) : (
              <p className="text-xs text-pure/45">No internal cost sheet was recorded for this quotation.</p>
            )}
          </AdminCard>
        </div>
      </div>
    </AdminShell>
  );
}
