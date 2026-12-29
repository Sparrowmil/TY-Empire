import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { SiteShell } from "@/components/site-shell";
import { formatNgn } from "@/lib/money";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { verifyPaystackTransaction } from "@/lib/server/services/paystack";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

type VerifySearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return value?.trim() ?? "";
}

type VerifyOutcome = {
  tone: "success" | "pending" | "error";
  title: string;
  message: string;
};

export default async function CheckoutVerifyPage({
  searchParams,
}: {
  searchParams: VerifySearchParams;
}) {
  await io();
  const query = await searchParams;
  const reference = first(query.reference) || first(query.trxref);

  const user = await getAuthenticatedUser();
  if (!user) {
    const next = reference
      ? `/checkout/verify?reference=${encodeURIComponent(reference)}`
      : "/checkout/verify";
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  let outcome: VerifyOutcome = {
    tone: "error",
    title: "Payment reference missing",
    message:
      "We could not find a payment reference to verify. Return to your orders to review payment status or retry payment.",
  };
  let orderId: string | null = null;
  let orderNumber: string | null = null;
  let amountKobo: number | null = null;

  if (reference) {
    const supabase = await createClient();
    const { data: payment } = await supabase
      .from("payments")
      .select("id, order_id, payment_reference, provider, amount_kobo, currency_code, status")
      .eq("payment_reference", reference)
      .eq("customer_id", user.id)
      .maybeSingle();

    if (!payment) {
      outcome = {
        tone: "error",
        title: "Payment not found",
        message:
          "We could not match this payment reference to your account. If you were charged, contact the concierge with your payment reference.",
      };
    } else {
      orderId = payment.order_id;
      amountKobo = payment.amount_kobo;
      const { data: order } = await supabase
        .from("orders")
        .select("id, order_number, payment_status")
        .eq("id", payment.order_id)
        .eq("customer_id", user.id)
        .maybeSingle();
      orderNumber = order?.order_number ?? null;

      if (payment.status === "succeeded") {
        outcome = {
          tone: "success",
          title: "Payment verified",
          message:
            "This payment has already been verified. Your order is confirmed and will progress through fulfilment.",
        };
      } else if (payment.provider !== "paystack") {
        outcome = {
          tone: "pending",
          title: "Awaiting manual confirmation",
          message:
            "This payment is confirmed manually by our finance team. Keep your payment reference and contact the concierge if you need an update.",
        };
      } else if (!process.env.PAYSTACK_SECRET_KEY) {
        outcome = {
          tone: "pending",
          title: "Verification is not available yet",
          message:
            "Online payment verification is not configured on this deployment. Your order remains pending payment; our team will confirm once payment is verified, or contact the concierge with your reference.",
        };
      } else {
        try {
          const verified = await verifyPaystackTransaction(payment.payment_reference);
          if (
            verified.status === "success" &&
            verified.reference === payment.payment_reference &&
            verified.currency.toUpperCase() === payment.currency_code.toUpperCase() &&
            verified.amountKobo === BigInt(payment.amount_kobo)
          ) {
            const service = createServiceClient();
            const { error: recordError } = await service.rpc("record_verified_payment", {
              p_reference: payment.payment_reference,
              p_provider_transaction_id: verified.transactionId,
              p_amount_kobo: Number(verified.amountKobo),
              p_currency_code: verified.currency.toUpperCase(),
              p_channel: verified.channel ?? undefined,
            });
            if (recordError) {
              outcome = {
                tone: "pending",
                title: "Payment verification is processing",
                message:
                  "Paystack confirmed this payment, but our order record could not be updated just now. Refresh your order page shortly; confirmation is recorded automatically once verified.",
              };
            } else {
              outcome = {
                tone: "success",
                title: "Payment verified",
                message:
                  "Paystack confirmed your payment and your order is now confirmed. Thank you for shopping with TY Empire.",
              };
            }
          } else if (verified.status === "success") {
            outcome = {
              tone: "pending",
              title: "Payment details need review",
              message:
                "Paystack reported a successful transaction, but the reference, currency or amount did not match this order. Our team will review it; contact the concierge with your payment reference.",
            };
          } else {
            outcome = {
              tone: "error",
              title: "Payment not completed",
              message: `Paystack reported this transaction as "${verified.status}". No payment was confirmed for this order. You can retry payment from your order page.`,
            };
          }
        } catch {
          outcome = {
            tone: "pending",
            title: "We could not verify with Paystack right now",
            message:
              "If you completed payment, confirmation will be recorded automatically once Paystack confirms it. Refresh your order page shortly or contact the concierge with your payment reference.",
          };
        }
      }
    }
  }

  const Icon =
    outcome.tone === "success" ? CheckCircle2 : outcome.tone === "pending" ? Clock : XCircle;
  const iconClass =
    outcome.tone === "success"
      ? "text-[#1f7a54]"
      : outcome.tone === "pending"
        ? "text-bronze"
        : "text-red-600";

  return (
    <SiteShell>
      <div className="mx-auto max-w-xl px-4 py-10 sm:py-16">
        <div className="rounded-2xl border border-line bg-pure p-6 sm:p-8">
          <Icon className={`h-10 w-10 ${iconClass}`} strokeWidth={1.6} />
          <h1 className="mt-4 font-serif text-3xl text-charcoal">{outcome.title}</h1>
          <p className="mt-3 text-sm leading-6 text-stone">{outcome.message}</p>

          {reference ? (
            <dl className="mt-6 space-y-2 rounded-xl border border-line bg-ivory/60 px-4 py-3 text-xs text-stone">
              <div className="flex flex-wrap justify-between gap-2">
                <dt>Payment reference</dt>
                <dd className="break-all font-mono text-charcoal">{reference}</dd>
              </div>
              {orderNumber ? (
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>Order</dt>
                  <dd className="font-semibold text-charcoal">{orderNumber}</dd>
                </div>
              ) : null}
              {amountKobo !== null ? (
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>Amount</dt>
                  <dd className="font-semibold text-charcoal">{formatNgn(amountKobo)}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}

          <div className="mt-6 flex flex-wrap gap-3">
            {orderId ? (
              <Link
                href={`/account/orders/${orderId}`}
                className="inline-flex items-center justify-center rounded-full bg-onyx px-5 py-2.5 text-xs font-semibold tracking-[0.1em] text-pure uppercase transition-colors hover:bg-espresso"
              >
                View order
              </Link>
            ) : null}
            <Link
              href="/account/orders"
              className="inline-flex items-center justify-center rounded-full border border-charcoal/20 px-5 py-2.5 text-xs font-semibold tracking-[0.1em] text-charcoal uppercase transition-colors hover:border-bronze hover:text-bronze"
            >
              My orders
            </Link>
          </div>

          <p className="mt-5 text-[11px] leading-5 text-stone/80">
            Payment confirmation always comes from server-side Paystack verification or the
            signed webhook — never from this browser redirect alone.
          </p>
        </div>
      </div>
    </SiteShell>
  );
}
