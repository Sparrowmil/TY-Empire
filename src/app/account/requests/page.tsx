import Link from "next/link";
import { redirect } from "next/navigation";
import {
  acceptQuotationAction,
  rejectQuotationAction,
} from "@/app/account/actions";
import { AccountShell } from "@/components/layout/account-shell";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { SOURCING_STATUS_LABELS } from "@/lib/constants";
import { formatNgn } from "@/lib/money";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { signSourcingPhotoPaths } from "@/lib/server/sourcing-photos";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

const QUOTATION_STATUS_LABELS: Record<string, string> = {
  sent: "Awaiting Your Decision",
  accepted: "Accepted",
  rejected: "Declined",
  expired: "Expired",
  superseded: "Superseded",
  cancelled: "Cancelled",
};

export default async function AccountRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/account/requests");
  const { notice, error } = await searchParams;

  const supabase = await createClient();
  const { data: requests } = await supabase
    .from("sourcing_requests")
    .select("id, request_number, product_name, description, quantity, source_country, customer_budget_kobo, status, created_at")
    .eq("customer_id", user.id)
    .order("created_at", { ascending: false });

  const rows = requests ?? [];
  const requestIds = rows.map((r) => r.id);

  const [eventsRes, quotationsRes, imagesRes] = await Promise.all([
    requestIds.length > 0
      ? supabase
          .from("sourcing_request_events")
          .select("id, sourcing_request_id, to_status, note, created_at")
          .in("sourcing_request_id", requestIds)
          .eq("is_customer_visible", true)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] }),
    supabase
      .from("quotations")
      .select(
        "id, quotation_number, sourcing_request_id, status, total_kobo, deposit_basis_points, deposit_required_kobo, estimated_delivery_min_days, estimated_delivery_max_days, valid_until, customer_notes, sent_at, accepted_at, rejected_at, rejection_reason",
      )
      .eq("customer_id", user.id)
      .neq("status", "draft")
      .order("created_at", { ascending: false }),
    requestIds.length > 0
      ? supabase
          .from("sourcing_request_images")
          .select("id, sourcing_request_id, storage_path, file_name")
          .in("sourcing_request_id", requestIds)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] }),
  ]);

  const photoUrls = await signSourcingPhotoPaths(
    (imagesRes.data ?? []).map((image) => image.storage_path),
  );
  const imagesByRequest = new Map<
    string,
    Array<{ id: string; storage_path: string; file_name: string }>
  >();
  for (const image of imagesRes.data ?? []) {
    const list = imagesByRequest.get(image.sourcing_request_id) ?? [];
    list.push(image);
    imagesByRequest.set(image.sourcing_request_id, list);
  }

  const quotations = quotationsRes.data ?? [];
  const quotationIds = quotations.map((q) => q.id);
  const { data: quoteItems } =
    quotationIds.length > 0
      ? await supabase
          .from("quotation_items")
          .select("id, quotation_id, description, variant_notes, quantity, unit_price_kobo, line_total_kobo, sort_order")
          .in("quotation_id", quotationIds)
          .order("sort_order", { ascending: true })
      : { data: [] };

  const eventsByRequest = new Map<string, Array<{ id: string; to_status: string; note: string | null; created_at: string }>>();
  for (const event of eventsRes.data ?? []) {
    const list = eventsByRequest.get(event.sourcing_request_id) ?? [];
    list.push(event);
    eventsByRequest.set(event.sourcing_request_id, list);
  }
  const itemsByQuote = new Map<string, Array<{ id: string; description: string; variant_notes: string | null; quantity: number; unit_price_kobo: number; line_total_kobo: number }>>();
  for (const item of quoteItems ?? []) {
    const list = itemsByQuote.get(item.quotation_id) ?? [];
    list.push(item);
    itemsByQuote.set(item.quotation_id, list);
  }
  const quotesByRequest = new Map<string, typeof quotations>();
  for (const quote of quotations) {
    const list = quotesByRequest.get(quote.sourcing_request_id) ?? [];
    list.push(quote);
    quotesByRequest.set(quote.sourcing_request_id, list);
  }

  return (
    <AccountShell>
      <h1 className="font-serif text-4xl font-medium text-charcoal">
        Sourcing Requests
      </h1>
      <p className="mt-2 text-sm text-stone">
        Track every Import-for-Me request from review through quotation, procurement,
        and delivery to Nigeria.
      </p>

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

      <div className="mt-8">
        {rows.length === 0 ? (
          <EmptyState
            title="No sourcing requests yet"
            description="Need a beauty, fashion, or lifestyle item sourced from abroad? Submit your first brief today."
            actionLabel="Import for Me"
            actionHref="/import-for-me"
          />
        ) : (
          <div className="space-y-5">
            {rows.map((req) => {
              const events = eventsByRequest.get(req.id) ?? [];
              const quotes = quotesByRequest.get(req.id) ?? [];
              const photos = imagesByRequest.get(req.id) ?? [];
              return (
                <article key={req.id} className="overflow-hidden rounded-2xl border border-line bg-pure">
                  <div className="flex flex-col gap-3 p-6 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-[11px] font-semibold tracking-[0.14em] text-bronze uppercase">
                        {req.request_number}
                      </p>
                      <h2 className="mt-1 font-serif text-2xl text-charcoal">
                        {req.product_name}
                      </h2>
                      <p className="mt-1 text-xs text-stone">
                        Qty {req.quantity}
                        {req.source_country ? ` · ${req.source_country}` : ""}
                        {req.customer_budget_kobo !== null
                          ? ` · Budget ${formatNgn(req.customer_budget_kobo)}`
                          : ""}
                      </p>
                      {req.description ? (
                        <p className="mt-3 max-w-2xl text-sm leading-6 text-stone">{req.description}</p>
                      ) : null}
                    </div>
                    <Badge variant="import">
                      {SOURCING_STATUS_LABELS[req.status] ?? req.status}
                    </Badge>
                  </div>

                  {photos.length > 0 ? (
                    <div className="border-t border-line px-6 py-5">
                      <p className="text-[11px] font-semibold tracking-[0.14em] text-bronze uppercase">
                        Reference Photos ({photos.length})
                      </p>
                      <div className="mt-3 flex flex-wrap gap-3">
                        {photos.map((photo) => {
                          const signedUrl = photoUrls.get(photo.storage_path);
                          return signedUrl ? (
                            <a
                              key={photo.id}
                              href={signedUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="block h-24 w-24 overflow-hidden rounded-xl border border-line bg-ivory/40 transition-opacity hover:opacity-90 sm:h-28 sm:w-28"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={signedUrl}
                                alt={photo.file_name}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            </a>
                          ) : (
                            <div
                              key={photo.id}
                              className="flex h-24 w-24 items-center justify-center rounded-xl border border-line bg-ivory/40 p-2 text-center text-[10px] leading-4 text-stone sm:h-28 sm:w-28"
                            >
                              {photo.file_name}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {quotes.length > 0 ? (
                    <div className="space-y-4 border-t border-line bg-[#fbf7f1] p-6">
                      {quotes.map((quote) => {
                        const items = itemsByQuote.get(quote.id) ?? [];
                        const isPending = quote.status === "sent";
                        return (
                          <div key={quote.id} className="rounded-2xl border border-champagne bg-pure p-5">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="text-[11px] font-semibold tracking-[0.14em] text-bronze uppercase">
                                  Quotation {quote.quotation_number}
                                </p>
                                <p className="mt-1 font-serif text-3xl text-charcoal">
                                  {formatNgn(quote.total_kobo)}
                                </p>
                                <p className="mt-1 text-xs text-stone">
                                  Deposit required: {formatNgn(quote.deposit_required_kobo)} (
                                  {(quote.deposit_basis_points / 100).toFixed(0)}%)
                                  {quote.estimated_delivery_min_days !== null
                                    ? ` · Est. delivery ${quote.estimated_delivery_min_days}–${quote.estimated_delivery_max_days ?? quote.estimated_delivery_min_days} days`
                                    : ""}
                                </p>
                                <p className="mt-1 text-xs text-stone">
                                  Valid until {new Date(quote.valid_until).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}
                                </p>
                              </div>
                              <Badge variant={quote.status === "accepted" ? "ready" : quote.status === "sent" ? "warning" : "neutral"}>
                                {QUOTATION_STATUS_LABELS[quote.status] ?? quote.status}
                              </Badge>
                            </div>

                            {items.length > 0 ? (
                              <ul className="mt-4 divide-y divide-line border-t border-line text-xs">
                                {items.map((item) => (
                                  <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
                                    <span className="text-charcoal">
                                      {item.description}
                                      {item.variant_notes ? (
                                        <span className="block text-stone">{item.variant_notes}</span>
                                      ) : null}
                                      <span className="text-stone"> · Qty {item.quantity}</span>
                                    </span>
                                    <span className="shrink-0 font-semibold text-charcoal">
                                      {formatNgn(item.line_total_kobo)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : null}

                            {quote.customer_notes ? (
                              <p className="mt-3 rounded-xl bg-ivory/70 px-4 py-3 text-xs leading-5 text-stone">
                                {quote.customer_notes}
                              </p>
                            ) : null}

                            {quote.rejection_reason ? (
                              <p className="mt-3 text-xs text-stone">
                                Reason: {quote.rejection_reason}
                              </p>
                            ) : null}

                            {isPending ? (
                              <div className="mt-5 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-end">
                                <form action={acceptQuotationAction}>
                                  <input type="hidden" name="quotationId" value={quote.id} />
                                  <button
                                    type="submit"
                                    className="rounded-full bg-espresso px-6 py-2.5 text-xs font-semibold text-pure transition-colors hover:bg-charcoal"
                                  >
                                    Accept Quotation
                                  </button>
                                </form>
                                <form action={rejectQuotationAction} className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end">
                                  <input type="hidden" name="quotationId" value={quote.id} />
                                  <label className="block flex-1">
                                    <span className="mb-1 block text-[10px] font-semibold tracking-[0.1em] text-stone uppercase">
                                      Reason (optional)
                                    </span>
                                    <input
                                      name="reason"
                                      placeholder="Tell us why you are declining"
                                      className="w-full rounded-full border border-line bg-ivory/40 px-4 py-2 text-xs text-charcoal focus:border-bronze focus:outline-none"
                                    />
                                  </label>
                                  <button
                                    type="submit"
                                    className="shrink-0 rounded-full border border-red-200 px-5 py-2.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50"
                                  >
                                    Decline
                                  </button>
                                </form>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {events.length > 0 ? (
                    <div className="border-t border-line px-6 py-5">
                      <p className="text-[11px] font-semibold tracking-[0.14em] text-bronze uppercase">
                        Request Timeline
                      </p>
                      <ol className="mt-3 space-y-3">
                        {events.map((event) => (
                          <li key={event.id} className="border-l-2 border-champagne pl-3">
                            <p className="text-xs font-semibold text-charcoal">
                              {SOURCING_STATUS_LABELS[event.to_status] ?? event.to_status}
                            </p>
                            {event.note ? (
                              <p className="mt-0.5 text-xs leading-5 text-stone">{event.note}</p>
                            ) : null}
                            <p className="mt-0.5 text-[10px] text-stone">
                              {new Date(event.created_at).toLocaleString("en-NG", {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                            </p>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-8 rounded-2xl border border-line bg-pure p-5 text-xs text-stone">
        Need to update or discuss a brief?{" "}
        <Link href="/contact" className="font-semibold text-bronze underline">
          Contact the concierge
        </Link>{" "}
        or message us on WhatsApp.
      </div>
    </AccountShell>
  );
}
