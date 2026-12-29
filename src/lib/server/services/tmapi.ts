import "server-only";

const DEFAULT_TMAPI_BASE_URL = "https://api.tmapi.top/1688";

export class TmapiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TmapiError";
  }
}

export class TmapiConfigError extends TmapiError {
  constructor(message: string) {
    super(message);
    this.name = "TmapiConfigError";
  }
}

function resolveBaseUrl(): string {
  const configured = process.env.TMAPI_BASE_URL?.trim() || DEFAULT_TMAPI_BASE_URL;
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new TmapiConfigError("TMAPI_BASE_URL is not a valid URL.");
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) {
    throw new TmapiConfigError("TMAPI_BASE_URL must use HTTPS (HTTP is only allowed for localhost testing).");
  }
  return configured.replace(/\/+$/, "");
}

function extractErrorMessage(payload: unknown): string {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return "";
  const record = payload as Record<string, unknown>;
  for (const key of ["msg", "message", "error", "error_message", "errorMessage"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/**
 * Fetches the raw 1688 item detail payload from TMAPI. The token is read from
 * server-only env and sent only in the `apikey` header; it is never returned to clients.
 */
export async function fetchTmapi1688ItemDetail(
  offerId: string,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<unknown> {
  if (!/^\d{6,18}$/.test(offerId)) {
    throw new TmapiError("Invalid 1688 offer ID.");
  }
  const token = process.env.TMAPI_TOKEN?.trim();
  if (!token) {
    throw new TmapiConfigError(
      "TMAPI_TOKEN is not configured. Add the server-only TMAPI token to preview 1688 offers.",
    );
  }
  const baseUrl = resolveBaseUrl();
  const requestUrl = `${baseUrl}/item_detail?item_id=${encodeURIComponent(offerId)}&language=zh`;
  const fetchImpl = options.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl(requestUrl, {
      method: "GET",
      headers: {
        apikey: token,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    if (isTimeout) {
      throw new TmapiError("TMAPI request timed out. Please try again.");
    }
    throw new TmapiError("Unable to reach the TMAPI service. Check your network connection and try again.");
  }

  let payload: unknown;
  const rawText = await response.text();
  try {
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    throw new TmapiError(
      response.ok
        ? "TMAPI returned a response that was not valid JSON."
        : `TMAPI request failed with HTTP ${response.status}.`,
    );
  }

  if (!response.ok) {
    const message = extractErrorMessage(payload);
    throw new TmapiError(
      message
        ? `TMAPI request failed (${response.status}): ${message}`
        : `TMAPI request failed with HTTP ${response.status}.`,
    );
  }

  return payload;
}
