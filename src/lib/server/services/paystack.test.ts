import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { generatePaymentReference, verifyPaystackSignature } from "./paystack";

describe("paystack helpers", () => {
  const secret = "sk_test_example_secret_for_unit_tests";
  const rawBody = JSON.stringify({ event: "charge.success", data: { reference: "TYE-1" } });

  it("accepts a valid HMAC-SHA512 webhook signature", () => {
    const signature = crypto
      .createHmac("sha512", secret)
      .update(rawBody, "utf8")
      .digest("hex");

    expect(verifyPaystackSignature(rawBody, signature, secret)).toBe(true);
  });

  it("rejects tampered payloads, wrong signatures, and missing headers", () => {
    const signature = crypto
      .createHmac("sha512", secret)
      .update(rawBody, "utf8")
      .digest("hex");

    expect(verifyPaystackSignature(`${rawBody} `, signature, secret)).toBe(false);
    expect(verifyPaystackSignature(rawBody, "invalid", secret)).toBe(false);
    expect(verifyPaystackSignature(rawBody, null, secret)).toBe(false);
  });

  it("generates unique prefixed payment references", () => {
    const a = generatePaymentReference("TYE");
    const b = generatePaymentReference("TYE");
    expect(a.startsWith("TYE-")).toBe(true);
    expect(a).not.toBe(b);
  });
});
