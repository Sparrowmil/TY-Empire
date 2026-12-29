import "server-only";

export type TransactionalEmailInput = {
  to: string;
  subject: string;
  html: string;
  idempotencyKey?: string;
};

export type EmailSendResult =
  | { sent: true; id: string }
  | { sent: false; reason: "not_configured" | "provider_error"; error: string };

/**
 * Transactional email adapter powered by Resend REST API.
 * Designed so WhatsApp delivery can sit alongside it under a unified
 * notifications service without changing calling workflows.
 */
export async function sendTransactionalEmail(
  input: TransactionalEmailInput,
): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;

  if (!apiKey || !from) {
    return {
      sent: false,
      reason: "not_configured",
      error: "RESEND_API_KEY or RESEND_FROM_EMAIL is not configured.",
    };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  if (input.idempotencyKey) {
    headers["Idempotency-Key"] = input.idempotencyKey;
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers,
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      html: input.html,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      sent: false,
      reason: "provider_error",
      error: errorText || `Resend returned HTTP ${response.status}`,
    };
  }

  const data = (await response.json()) as { id: string };
  return { sent: true, id: data.id };
}
