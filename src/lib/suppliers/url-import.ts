import type { SupplierUrlImportDescriptor } from "./types";

export type UrlImportParseResult =
  | { ok: true; descriptor: SupplierUrlImportDescriptor }
  | { ok: false; error: string };

const PROVIDER_HOSTS: Record<string, readonly string[]> = {
  "1688": ["1688.com", "detail.1688.com", "m.1688.com", "www.1688.com"],
  pinduoduo: [
    "pinduoduo.com",
    "www.pinduoduo.com",
    "mobile.yangkeduo.com",
    "yangkeduo.com",
  ],
  alibaba: ["alibaba.com", "www.alibaba.com", "m.alibaba.com"],
};

const PROVIDER_MARKETPLACE: Record<string, string> = {
  "1688": "1688.com",
  pinduoduo: "Pinduoduo",
  alibaba: "Alibaba.com",
};

function hostMatches(hostname: string, allowed: readonly string[]): boolean {
  return allowed.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`),
  );
}

function digitsOnly(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/\d{4,32}/);
  return match ? match[0] : null;
}

function extractProductId(providerKey: string, url: URL): string | null {
  if (providerKey === "1688") {
    const pathMatch = url.pathname.match(/\/offer\/(\d{4,32})\.html/i);
    if (pathMatch) return pathMatch[1];
    return digitsOnly(url.searchParams.get("offerId"));
  }
  if (providerKey === "pinduoduo") {
    const goodsQuery =
      url.searchParams.get("goods_id") ?? url.searchParams.get("goodsId");
    const fromQuery = digitsOnly(goodsQuery);
    if (fromQuery) return fromQuery;
    const pathMatch = url.pathname.match(/\/goods(?:\/|_)?(\d{4,32})/i);
    if (pathMatch) return pathMatch[1];
    return null;
  }
  if (providerKey === "alibaba") {
    const trailing = url.pathname.match(/_(\d{4,32})\.html$/i);
    if (trailing) return trailing[1];
    const pathMatch = url.pathname.match(/product-detail\/[^/]*_(\d{4,32})\.html/i);
    if (pathMatch) return pathMatch[1];
    const idQuery = url.searchParams.get("productId") ?? url.searchParams.get("id");
    return digitsOnly(idQuery);
  }
  return null;
}

/**
 * Validates a supplier product URL without performing any network fetch.
 * The parsed identifier is used for a staged manual/fallback import until an
 * approved provider API is available. This avoids SSRF and scraping.
 */
export function parseSupplierProductUrl(
  providerKey: string,
  rawUrl: string,
): UrlImportParseResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: "Paste a supplier product URL." };
  }
  if (trimmed.length > 2000) {
    return { ok: false, error: "Supplier URL is too long." };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: "Enter a valid absolute supplier URL." };
  }

  if (url.protocol !== "https:") {
    return { ok: false, error: "Supplier URL must use https://." };
  }
  if (url.username || url.password || (url.port && url.port !== "443")) {
    return { ok: false, error: "Supplier URL must not include credentials or a custom port." };
  }

  const allowed = PROVIDER_HOSTS[providerKey];
  if (!allowed) {
    return { ok: false, error: "Choose a supported marketplace." };
  }
  const hostname = url.hostname.toLowerCase();
  if (!hostMatches(hostname, allowed)) {
    return {
      ok: false,
      error: `That URL is not a ${PROVIDER_MARKETPLACE[providerKey] ?? providerKey} product URL.`,
    };
  }

  const productId = extractProductId(providerKey, url);
  if (!productId) {
    return {
      ok: false,
      error: "Could not find a product identifier in that URL. Paste the full product detail URL or enter the product ID manually.",
    };
  }

  const canonicalUrl = `${url.origin}${url.pathname}${url.search}`;
  return {
    ok: true,
    descriptor: {
      providerKey,
      marketplace: PROVIDER_MARKETPLACE[providerKey] ?? providerKey,
      productId,
      canonicalUrl,
      storeIdentifier: hostname,
      storeName: null,
    },
  };
}

export function providerMarketplaceName(providerKey: string): string {
  return PROVIDER_MARKETPLACE[providerKey] ?? providerKey;
}
