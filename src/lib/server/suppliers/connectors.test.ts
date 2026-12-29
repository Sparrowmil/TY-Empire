import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  getSupplierProvider,
  listSupplierProviders,
} from "./connectors";
import {
  SupplierCapabilityError,
} from "@/lib/suppliers/types";
import { parseSupplierProductUrl } from "@/lib/suppliers/url-import";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("supplier capability registry", () => {
  it("reports pending approval by default and never marks a provider connected", () => {
    vi.stubEnv("TY_1688_CLIENT_ID", "fixture-client");
    vi.stubEnv("TY_1688_CLIENT_SECRET", "fixture-secret");
    vi.stubEnv("TY_1688_ACCESS_TOKEN", "fixture-token");
    const provider = getSupplierProvider("1688");
    expect(provider).not.toBeNull();
    const status = provider!.getStatus();
    expect(status.status).toBe("pending_approval");
    expect(status.connectionHealth).toBe("pending_approval");
    expect(status.credentialsPresent).toBe(true);
    expect(status.documentationUrl).toBe("https://open.1688.com");
  });

  it("keeps 1688 capabilities pending except secure manual fallback", () => {
    const provider = getSupplierProvider("1688")!;
    expect(provider.getCapability("search_products")?.status).toBe("pending_approval");
    expect(provider.getCapability("search_by_image")?.status).toBe("pending_approval");
    expect(provider.getCapability("cross_border_listing")?.status).toBe("pending_approval");
    expect(provider.getCapability("manual_url_import")?.status).toBe("available");
  });

  it("separates Pinduoduo affiliate discovery, merchant APIs and wholesale sourcing", () => {
    const provider = getSupplierProvider("pinduoduo")!;
    expect(provider.getCapability("affiliate_product_discovery")?.status).toBe("pending_approval");
    expect(provider.getCapability("merchant_store_management")?.status).toBe("restricted");
    expect(provider.getCapability("sourcing_procurement")?.status).toBe("not_supported");
    expect(provider.getCapability("pricing_tiers")?.status).toBe("not_supported");
    expect(provider.getCapability("moq")?.status).toBe("not_supported");
    expect(provider.getCapability("manual_url_import")?.status).toBe("available");
    expect(provider.getCapabilityReport().some((c) => c.capability === "sourcing_procurement")).toBe(true);
  });

  it("exposes Alibaba as a future connector with no approved API capability", () => {
    const provider = getSupplierProvider("alibaba")!;
    expect(provider.getCapability("search_products")?.status).toBe("not_supported");
    expect(provider.getCapability("product_details")?.status).toBe("not_supported");
    expect(provider.getCapability("manual_url_import")?.status).toBe("available");
  });

  it("lists exactly the three registered providers", () => {
    expect(listSupplierProviders().map((p) => p.providerKey)).toEqual([
      "1688",
      "pinduoduo",
      "alibaba",
    ]);
  });
});

describe("supplier connector methods stay honest while approval is pending", () => {
  it("never performs a fabricated network call and reports pending approval", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const provider = getSupplierProvider("1688")!;
    await expect(provider.searchProducts({ query: "serum" })).rejects.toBeInstanceOf(
      SupplierCapabilityError,
    );
    await expect(provider.getProductDetails("1234567890")).rejects.toBeInstanceOf(
      SupplierCapabilityError,
    );
    await expect(provider.searchByImage({ imageUrl: "https://example.com/a.jpg" })).rejects.toMatchObject({
      status: "pending_approval",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects Pinduoduo wholesale procurement capabilities explicitly", async () => {
    const provider = getSupplierProvider("pinduoduo")!;
    await expect(provider.getPricingTiers("987654")).rejects.toMatchObject({
      capability: "pricing_tiers",
      status: "not_supported",
    });
    await expect(provider.getSupplierStore("shop-1")).rejects.toMatchObject({
      status: "restricted",
    });
  });

  it("makes no network call for Alibaba future connector", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const provider = getSupplierProvider("alibaba")!;
    await expect(provider.searchProducts({ query: "beauty" })).rejects.toMatchObject({
      status: "not_supported",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("secure supplier URL/manual import parser", () => {
  it("parses supported 1688, Pinduoduo and Alibaba product URLs", () => {
    const p1688 = parseSupplierProductUrl(
      "1688",
      "https://detail.1688.com/offer/1234567890.html?spm=a26352.b28411319",
    );
    expect(p1688).toMatchObject({
      ok: true,
      descriptor: {
        providerKey: "1688",
        productId: "1234567890",
        storeIdentifier: "detail.1688.com",
      },
    });
    if (p1688.ok) {
      expect(p1688.descriptor.canonicalUrl).toContain("https://detail.1688.com/offer/1234567890.html");
    }

    const pdd = parseSupplierProductUrl(
      "pinduoduo",
      "https://mobile.yangkeduo.com/goods.html?goods_id=987654321",
    );
    expect(pdd).toMatchObject({ ok: true, descriptor: { productId: "987654321", providerKey: "pinduoduo" } });

    const alibaba = parseSupplierProductUrl(
      "alibaba",
      "https://www.alibaba.com/product-detail/Private-Label-Serum_1600123456789.html",
    );
    expect(alibaba).toMatchObject({ ok: true, descriptor: { productId: "1600123456789", providerKey: "alibaba" } });
  });

  it("rejects unsafe, non-matching or malformed URLs", () => {
    expect(parseSupplierProductUrl("1688", "http://detail.1688.com/offer/1234567890.html").ok).toBe(false);
    expect(parseSupplierProductUrl("1688", "https://evil-1688.com/offer/1234567890.html").ok).toBe(false);
    expect(parseSupplierProductUrl("1688", "https://user:pass@detail.1688.com/offer/1234567890.html").ok).toBe(false);
    expect(parseSupplierProductUrl("1688", "https://detail.1688.com/offer/not-an-id.html").ok).toBe(false);
    expect(parseSupplierProductUrl("pinduoduo", "https://www.alibaba.com/product-detail/x_1600123456789.html").ok).toBe(false);
    expect(parseSupplierProductUrl("unknown", "https://example.com/1").ok).toBe(false);
  });
});
