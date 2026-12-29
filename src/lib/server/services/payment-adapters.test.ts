import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import {
  getPaymentAdapter,
  listRegisteredPaymentAdapters,
  PaymentAdapterError,
} from "./payment-adapters";

describe("payment adapters", () => {
  it("registers the paystack and manual adapters", () => {
    const keys = listRegisteredPaymentAdapters().map((adapter) => adapter.adapterKey);
    expect(keys).toEqual(
      expect.arrayContaining(["paystack", "manual_bank_transfer", "manual_adjustment"]),
    );
  });

  it("throws for unknown adapter keys", () => {
    expect(() => getPaymentAdapter("stripe")).toThrow(PaymentAdapterError);
    expect(() => getPaymentAdapter(null)).toThrow(PaymentAdapterError);
  });

  it("rejects currencies the paystack adapter is not verified for", async () => {
    const adapter = getPaymentAdapter("paystack");
    expect(adapter.supportsOnlineCheckout).toBe(true);
    expect(adapter.supportedCurrencies).toEqual(["NGN"]);
    await expect(
      adapter.initializePayment({
        email: "customer@tyempire.test",
        amountMinor: BigInt(5000),
        currencyCode: "GBP",
        reference: "TYE-TEST-1",
        callbackUrl: "https://example.test/callback",
      }),
    ).rejects.toThrow(PaymentAdapterError);
  });

  it("treats bank transfer as manual instructions without provider API", async () => {
    const adapter = getPaymentAdapter("manual_bank_transfer");
    expect(adapter.supportsOnlineCheckout).toBe(false);
    const result = await adapter.initializePayment({
      email: "customer@tyempire.test",
      amountMinor: BigInt(5000),
      currencyCode: "NGN",
      reference: "TYE-TEST-2",
      callbackUrl: "https://example.test/callback",
    });
    expect(result.kind).toBe("manual_instructions");
    await expect(adapter.verifyPayment("TYE-TEST-2")).rejects.toThrow(
      PaymentAdapterError,
    );
    expect(adapter.verifyWebhookSignature("{}", "sig")).toBe(false);
  });

  it("never reports a valid webhook signature without a configured secret", () => {
    const adapter = getPaymentAdapter("paystack");
    const previous = process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_SECRET_KEY;
    try {
      expect(adapter.verifyWebhookSignature("{}", "deadbeef")).toBe(false);
    } finally {
      if (previous !== undefined) process.env.PAYSTACK_SECRET_KEY = previous;
    }
  });
});
