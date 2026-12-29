import { NextResponse } from "next/server";
import {
  getPaystackSecretKey,
  verifyPaystackSignature,
  verifyPaystackTransaction,
} from "@/lib/server/services/paystack";
import { createServiceClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

type PaystackWebhookPayload = {
  event?: string;
  data?: {
    id?: number | string;
    reference?: string;
    status?: string;
    amount?: number;
    currency?: string;
    channel?: string;
  };
};

const TERMINAL_EVENT_STATUSES = new Set([
  "processed",
  "ignored",
  "rejected",
  "duplicate_payment",
]);

export async function POST(request: Request) {
  let secretKey: string;
  try {
    secretKey = getPaystackSecretKey();
  } catch {
    return NextResponse.json(
      { error: "Payment webhook provider is not configured." },
      { status: 503 },
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-paystack-signature");

  if (!verifyPaystackSignature(rawBody, signature, secretKey)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let payload: PaystackWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as PaystackWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const eventType = payload.event?.trim();
  const reference = payload.data?.reference?.trim();
  const dataId = payload.data?.id !== undefined ? String(payload.data.id).trim() : "";

  if (!eventType || (!dataId && !reference)) {
    return NextResponse.json(
      { error: "Webhook payload missing event identifier." },
      { status: 400 },
    );
  }

  const providerEventId = `${eventType}:${dataId || reference}`;
  const supabase = createServiceClient();

  // Idempotency guard: insert once; allow safe retry ONLY if previous attempt failed
  const { error: insertEventError } = await supabase.from("webhook_events").insert({
    provider: "paystack",
    event_id: providerEventId,
    event_type: eventType,
    signature_valid: true,
    payload: payload as unknown as Json,
    processing_status: "received",
  });

  if (insertEventError) {
    if (insertEventError.code === "23505") {
      const { data: existingEvent, error: lookupError } = await supabase
        .from("webhook_events")
        .select("processing_status")
        .eq("provider", "paystack")
        .eq("event_id", providerEventId)
        .maybeSingle();

      if (lookupError) {
        return NextResponse.json(
          { error: "Failed to check existing webhook event." },
          { status: 500 },
        );
      }

      if (
        existingEvent &&
        TERMINAL_EVENT_STATUSES.has(existingEvent.processing_status)
      ) {
        return NextResponse.json({ received: true, duplicate: true }, { status: 200 });
      }
      // Prior attempt failed (or still processing); continue to safely retry via atomic RPC
    } else {
      return NextResponse.json(
        { error: "Failed to persist webhook event." },
        { status: 500 },
      );
    }
  }

  const markEventStatus = async (status: string, errorMessage?: string) => {
    const { error } = await supabase
      .from("webhook_events")
      .update({
        processing_status: status,
        error_message: errorMessage ?? null,
        processed_at: new Date().toISOString(),
      })
      .eq("provider", "paystack")
      .eq("event_id", providerEventId);

    if (error) {
      console.error("Failed to update webhook_events status:", error.message);
    }
  };

  if (eventType !== "charge.success" || !reference) {
    await markEventStatus("ignored");
    return NextResponse.json({ received: true }, { status: 200 });
  }

  try {
    // Never trust webhook body alone — confirm directly with Paystack verify endpoint
    const verified = await verifyPaystackTransaction(reference);

    if (
      verified.status !== "success" ||
      verified.currency !== "NGN" ||
      verified.reference !== reference
    ) {
      await markEventStatus(
        "rejected",
        `Unexpected verification result: status=${verified.status}, currency=${verified.currency}`,
      );
      return NextResponse.json({ received: true }, { status: 200 });
    }

    // Single atomic DB transaction locks payment + order rows and recomputes balances
    const { data: rpcResult, error: rpcError } = await supabase.rpc(
      "record_verified_payment",
      {
        p_reference: verified.reference,
        p_provider_transaction_id: verified.transactionId,
        p_amount_kobo: Number(verified.amountKobo),
        p_currency_code: verified.currency,
        p_channel: verified.channel ?? undefined,
      },
    );

    if (rpcError) {
      throw new Error(rpcError.message);
    }

    const resultStatus =
      rpcResult &&
      typeof rpcResult === "object" &&
      "result" in rpcResult &&
      rpcResult.result === "duplicate_payment"
        ? "duplicate_payment"
        : "processed";

    await markEventStatus(resultStatus);

    return NextResponse.json(
      {
        received: true,
        duplicate: resultStatus === "duplicate_payment",
      },
      { status: 200 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Webhook processing failed.";
    await markEventStatus("failed", message);
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
