import "server-only";

import crypto from "node:crypto";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

export class PaystackConfigError extends Error {
  constructor() {
    super(
      "Paystack is not configured. Set server-only PAYSTACK_SECRET_KEY in environment variables.",
    );
    this.name = "PaystackConfigError";
  }
}

export function getPaystackSecretKey(): string {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) {
    throw new PaystackConfigError();
  }
  return key;
}

/**
 * Verifies Paystack webhook `x-paystack-signature` using HMAC-SHA512
 * and constant-time comparison to prevent signature forgery or timing attacks.
 */
export function verifyPaystackSignature(
  rawBody: string,
  signatureHeader: string | null,
  secretKey: string,
): boolean {
  if (!signatureHeader || !secretKey) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha512", secretKey)
    .update(rawBody, "utf8")
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const actualBuf = Buffer.from(signatureHeader.trim(), "utf8");

  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function generatePaymentReference(prefix = "TYE"): string {
  const random = crypto.randomBytes(8).toString("hex").toUpperCase();
  return `${prefix}-${Date.now()}-${random}`;
}

export type PaystackInitializeInput = {
  email: string;
  amountMinor: bigint;
  currency: string;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, string | number | boolean>;
};

export type PaystackInitializeResult = {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
};

export async function initializePaystackTransaction(
  input: PaystackInitializeInput,
): Promise<PaystackInitializeResult> {
  const secretKey = getPaystackSecretKey();

  if (input.amountMinor <= BigInt(0)) {
    throw new RangeError("Paystack payment amount must be positive minor units.");
  }

  const currency = input.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new TypeError("Paystack transactions require an ISO 4217 currency code.");
  }

  const response = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: input.email,
      amount: input.amountMinor.toString(),
      currency,
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: input.metadata ?? {},
    }),
  });

  const payload = (await response.json()) as {
    status: boolean;
    message?: string;
    data?: {
      authorization_url: string;
      access_code: string;
      reference: string;
    };
  };

  if (!response.ok || !payload.status || !payload.data) {
    throw new Error(payload.message ?? "Unable to initialize Paystack transaction.");
  }

  return {
    authorizationUrl: payload.data.authorization_url,
    accessCode: payload.data.access_code,
    reference: payload.data.reference,
  };
}

export type PaystackVerificationResult = {
  status: string;
  reference: string;
  amountKobo: bigint;
  currency: string;
  channel: string | null;
  transactionId: string;
  paidAt: string | null;
};

export async function verifyPaystackTransaction(
  reference: string,
): Promise<PaystackVerificationResult> {
  const secretKey = getPaystackSecretKey();

  const response = await fetch(
    `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secretKey}`,
      },
      cache: "no-store",
    },
  );

  const payload = (await response.json()) as {
    status: boolean;
    message?: string;
    data?: {
      id: number;
      status: string;
      reference: string;
      amount: number;
      currency: string;
      channel: string | null;
      paid_at: string | null;
    };
  };

  if (!response.ok || !payload.status || !payload.data) {
    throw new Error(payload.message ?? "Unable to verify Paystack transaction.");
  }

  return {
    status: payload.data.status,
    reference: payload.data.reference,
    amountKobo: BigInt(payload.data.amount),
    currency: payload.data.currency,
    channel: payload.data.channel,
    transactionId: String(payload.data.id),
    paidAt: payload.data.paid_at,
  };
}
