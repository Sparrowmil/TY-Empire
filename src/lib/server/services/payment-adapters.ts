import "server-only";

import {
  generatePaymentReference,
  initializePaystackTransaction,
  verifyPaystackSignature,
  verifyPaystackTransaction,
} from "./paystack";
import { createClient } from "@/lib/supabase/server";

export class PaymentAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentAdapterError";
  }
}

export type PaymentInitializeInput = {
  email: string;
  amountMinor: bigint;
  currencyCode: string;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, string | number | boolean>;
};

export type PaymentInitializeResult =
  | {
      kind: "redirect";
      authorizationUrl: string;
      accessCode: string;
      reference: string;
    }
  | {
      kind: "manual_instructions";
      reference: string;
      instructions: string;
    };

export type PaymentVerificationResult = {
  status: "success" | "pending" | "failed";
  reference: string;
  amountMinor: bigint;
  currencyCode: string;
  channel: string | null;
  providerTransactionId: string | null;
  paidAt: string | null;
};

export interface PaymentAdapter {
  adapterKey: string;
  supportsOnlineCheckout: boolean;
  supportedCurrencies: readonly string[];
  initializePayment(input: PaymentInitializeInput): Promise<PaymentInitializeResult>;
  verifyPayment(reference: string): Promise<PaymentVerificationResult>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean;
}

// Only currencies the business has verified for this gateway are listed.
// Paystack's broader multi-currency footprint is evaluated per market before
// adding countries here or in payment_provider_currencies.
const PAYSTACK_VERIFIED_CURRENCIES = ["NGN"] as const;

const paystackAdapter: PaymentAdapter = {
  adapterKey: "paystack",
  supportsOnlineCheckout: true,
  supportedCurrencies: PAYSTACK_VERIFIED_CURRENCIES,
  async initializePayment(input) {
    const currency = input.currencyCode.toUpperCase();
    if (!(PAYSTACK_VERIFIED_CURRENCIES as readonly string[]).includes(currency)) {
      throw new PaymentAdapterError(
        `Paystack adapter is not enabled for ${currency}.`,
      );
    }
    const result = await initializePaystackTransaction({
      email: input.email,
      amountMinor: input.amountMinor,
      currency,
      reference: input.reference,
      callbackUrl: input.callbackUrl,
      metadata: input.metadata,
    });
    return {
      kind: "redirect",
      authorizationUrl: result.authorizationUrl,
      accessCode: result.accessCode,
      reference: result.reference,
    };
  },
  async verifyPayment(reference) {
    const verified = await verifyPaystackTransaction(reference);
    const status: PaymentVerificationResult["status"] =
      verified.status === "success"
        ? "success"
        : verified.status === "failed" || verified.status === "abandoned"
          ? "failed"
          : "pending";
    return {
      status,
      reference: verified.reference,
      amountMinor: verified.amountKobo,
      currencyCode: verified.currency,
      channel: verified.channel,
      providerTransactionId: verified.transactionId,
      paidAt: verified.paidAt,
    };
  },
  verifyWebhookSignature(rawBody, signatureHeader) {
    try {
      const secret = process.env.PAYSTACK_SECRET_KEY;
      if (!secret) return false;
      return verifyPaystackSignature(rawBody, signatureHeader, secret);
    } catch {
      return false;
    }
  },
};

const manualBankTransferAdapter: PaymentAdapter = {
  adapterKey: "manual_bank_transfer",
  supportsOnlineCheckout: false,
  supportedCurrencies: [],
  async initializePayment(input) {
    return {
      kind: "manual_instructions",
      reference: input.reference || generatePaymentReference("TYE"),
      instructions:
        "Complete a bank transfer using the payment reference, then submit proof of payment. The order is confirmed only after finance verifies settlement.",
    };
  },
  async verifyPayment() {
    throw new PaymentAdapterError(
      "Bank transfers are verified by finance staff, not by a provider API.",
    );
  },
  verifyWebhookSignature() {
    return false;
  },
};

const manualAdjustmentAdapter: PaymentAdapter = {
  adapterKey: "manual_adjustment",
  supportsOnlineCheckout: false,
  supportedCurrencies: [],
  async initializePayment() {
    throw new PaymentAdapterError(
      "Manual adjustments are recorded by finance staff only.",
    );
  },
  async verifyPayment() {
    throw new PaymentAdapterError(
      "Manual adjustments are verified by finance staff only.",
    );
  },
  verifyWebhookSignature() {
    return false;
  },
};

const PAYMENT_ADAPTERS: Record<string, PaymentAdapter> = {
  [paystackAdapter.adapterKey]: paystackAdapter,
  [manualBankTransferAdapter.adapterKey]: manualBankTransferAdapter,
  [manualAdjustmentAdapter.adapterKey]: manualAdjustmentAdapter,
};

export function getPaymentAdapter(adapterKey: string | null): PaymentAdapter {
  const adapter = adapterKey ? PAYMENT_ADAPTERS[adapterKey] : undefined;
  if (!adapter) {
    throw new PaymentAdapterError(
      `No payment adapter is registered for "${adapterKey ?? "unset"}".`,
    );
  }
  return adapter;
}

export function listRegisteredPaymentAdapters(): PaymentAdapter[] {
  return Object.values(PAYMENT_ADAPTERS);
}

export type MarketPaymentOption = {
  providerCode: string;
  providerName: string;
  adapterKey: string;
  currencyCode: string;
  environment: "test" | "live";
  status: string;
  publicConfig: Record<string, unknown>;
  supportsRefunds: boolean;
  supportsPartialPayments: boolean;
  supportsOnlineCheckout: boolean;
};

type ProviderConfigRow = {
  provider_code: string;
  currency_code: string;
  environment: "test" | "live";
  status: string;
  public_config: unknown;
  payment_providers:
    | {
        code: string;
        name: string;
        adapter_key: string;
        is_active: boolean;
        supports_refunds: boolean;
        supports_partial_payments: boolean;
      }
    | null;
};

/**
 * Payments enabled for a market and currency. Only providers with a verified
 * or configured status, an active provider record, and a registered adapter
 * are returned. Secret keys are never stored here or returned.
 */
export async function getMarketPaymentOptions(input: {
  marketId: string;
  currencyCode: string;
}): Promise<MarketPaymentOption[]> {
  if (!input.marketId) return [];

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("payment_provider_configs")
      .select(
        "provider_code, currency_code, environment, status, public_config, payment_providers!payment_provider_configs_provider_code_fkey(code, name, adapter_key, is_active, supports_refunds, supports_partial_payments)",
      )
      .eq("market_id", input.marketId)
      .eq("currency_code", input.currencyCode)
      .eq("is_enabled", true)
      .in("status", ["configured", "verified"]);

    if (error || !data) return [];

    const options: MarketPaymentOption[] = [];
    for (const row of data as unknown as ProviderConfigRow[]) {
      const provider = row.payment_providers;
      if (!provider || !provider.is_active) continue;
      let adapter: PaymentAdapter;
      try {
        adapter = getPaymentAdapter(provider.adapter_key);
      } catch {
        continue;
      }
      options.push({
        providerCode: provider.code,
        providerName: provider.name,
        adapterKey: provider.adapter_key,
        currencyCode: row.currency_code,
        environment: row.environment,
        status: row.status,
        publicConfig:
          row.public_config && typeof row.public_config === "object"
            ? (row.public_config as Record<string, unknown>)
            : {},
        supportsRefunds: provider.supports_refunds,
        supportsPartialPayments: provider.supports_partial_payments,
        supportsOnlineCheckout: adapter.supportsOnlineCheckout,
      });
    }
    return options;
  } catch {
    return [];
  }
}
