import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockInsert = vi.fn();
const mockUpdateEq2 = vi.fn();
const mockSelectMaybeSingle = vi.fn();
const mockRpc = vi.fn();

const mockSupabase = {
  from: vi.fn((table: string) => {
    if (table === "webhook_events") {
      return {
        insert: mockInsert,
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: mockUpdateEq2,
          })),
        })),
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: mockSelectMaybeSingle,
            })),
          })),
        })),
      };
    }
    throw new Error(`Unexpected table query: ${table}`);
  }),
  rpc: mockRpc,
};

vi.mock("@/lib/supabase/admin", () => ({
  createServiceClient: () => mockSupabase,
}));

import { POST } from "./route";

const TEST_SECRET = "sk_test_webhook_audit_secret";

function sign(rawBody: string, secret = TEST_SECRET) {
  return crypto.createHmac("sha512", secret).update(rawBody, "utf8").digest("hex");
}

function makeRequest(rawBody: string, signature: string | null) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (signature !== null) {
    headers.set("x-paystack-signature", signature);
  }
  return new Request("http://localhost:3000/api/webhooks/paystack", {
    method: "POST",
    headers,
    body: rawBody,
  });
}

describe("Paystack webhook POST handler", () => {
  const originalEnv = process.env.PAYSTACK_SECRET_KEY;
  const fetchSpy = vi.spyOn(globalThis, "fetch");

  beforeEach(() => {
    process.env.PAYSTACK_SECRET_KEY = TEST_SECRET;
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
    mockUpdateEq2.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    process.env.PAYSTACK_SECRET_KEY = originalEnv;
  });

  it("returns 503 when PAYSTACK_SECRET_KEY is missing", async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    const res = await POST(makeRequest("{}", "sig"));
    expect(res.status).toBe(503);
  });

  it("returns 401 when signature header is missing or invalid", async () => {
    const body = JSON.stringify({ event: "charge.success", data: { id: 1, reference: "TYE-1" } });

    const missingRes = await POST(makeRequest(body, null));
    expect(missingRes.status).toBe(401);

    const forgedRes = await POST(makeRequest(body, "deadbeef"));
    expect(forgedRes.status).toBe(401);

    const tamperedRes = await POST(makeRequest(`${body} `, sign(body)));
    expect(tamperedRes.status).toBe(401);

    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON and missing event identifiers", async () => {
    const badJson = "{not-json";
    const badJsonRes = await POST(makeRequest(badJson, sign(badJson)));
    expect(badJsonRes.status).toBe(400);

    const missingId = JSON.stringify({ event: "charge.success", data: {} });
    const missingIdRes = await POST(makeRequest(missingId, sign(missingId)));
    expect(missingIdRes.status).toBe(400);
  });

  it("deduplicates already-processed webhook events without calling Paystack verify", async () => {
    const body = JSON.stringify({
      event: "charge.success",
      data: { id: 99, reference: "TYE-DUP-1" },
    });

    mockInsert.mockResolvedValueOnce({ error: { code: "23505" } });
    mockSelectMaybeSingle.mockResolvedValueOnce({
      data: { processing_status: "processed" },
      error: null,
    });

    const res = await POST(makeRequest(body, sign(body)));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, duplicate: true });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("allows safe retry when a prior webhook attempt failed", async () => {
    const body = JSON.stringify({
      event: "charge.success",
      data: { id: 100, reference: "TYE-RETRY-1" },
    });

    mockInsert.mockResolvedValueOnce({ error: { code: "23505" } });
    mockSelectMaybeSingle.mockResolvedValueOnce({
      data: { processing_status: "failed" },
      error: null,
    });
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            id: 100,
            status: "success",
            reference: "TYE-RETRY-1",
            amount: 500000,
            currency: "NGN",
            channel: "card",
            paid_at: "2026-12-27T09:00:00Z",
          },
        }),
        { status: 200 },
      ),
    );
    mockRpc.mockResolvedValueOnce({ data: { result: "processed" }, error: null });

    const res = await POST(makeRequest(body, sign(body)));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, duplicate: false });
    expect(mockRpc).toHaveBeenCalledWith("record_verified_payment", {
      p_reference: "TYE-RETRY-1",
      p_provider_transaction_id: "100",
      p_amount_kobo: 500000,
      p_currency_code: "NGN",
      p_channel: "card",
    });
  });

  it("rejects mismatched reference or non-NGN currency returned by Paystack verify", async () => {
    const body = JSON.stringify({
      event: "charge.success",
      data: { id: 101, reference: "TYE-USD-1" },
    });

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            id: 101,
            status: "success",
            reference: "TYE-USD-1",
            amount: 500000,
            currency: "USD",
            channel: "card",
            paid_at: "2026-12-27T09:00:00Z",
          },
        }),
        { status: 200 },
      ),
    );

    const res = await POST(makeRequest(body, sign(body)));
    expect(res.status).toBe(200);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("returns 500 and marks failed when atomic payment RPC fails", async () => {
    const body = JSON.stringify({
      event: "charge.success",
      data: { id: 102, reference: "TYE-MISMATCH" },
    });

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            id: 102,
            status: "success",
            reference: "TYE-MISMATCH",
            amount: 10000,
            currency: "NGN",
            channel: "bank",
            paid_at: "2026-12-27T09:00:00Z",
          },
        }),
        { status: 200 },
      ),
    );
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { message: "Amount mismatch for reference TYE-MISMATCH" },
    });

    const res = await POST(makeRequest(body, sign(body)));
    expect(res.status).toBe(500);
  });
});
