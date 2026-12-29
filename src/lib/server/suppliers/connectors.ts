import "server-only";

import {
  SupplierCapabilityError,
  type SupplierCapability,
  type SupplierCapabilityReportEntry,
  type SupplierCapabilityStatus,
  type SupplierProductCandidate,
  type SupplierProviderStatus,
  type SupplierVariantCandidate,
} from "@/lib/suppliers/types";

type CapabilityDefinition = {
  capability: SupplierCapability;
  status: SupplierCapabilityStatus;
  requiredPermission: string | null;
  notes: string;
};

export type SupplierSearchInput = {
  query: string;
  page?: number;
  filters?: {
    category?: string;
    minPrice?: string;
    maxPrice?: string;
    supplier?: string;
    maxMoq?: number;
  };
};

export type SupplierImageSearchInput = {
  imageUrl: string;
  page?: number;
};

export type SupplierProductUpdate = {
  productId: string;
  changedFields: string[];
  observedAt: string;
  candidate?: SupplierProductCandidate;
};

export interface SupplierProvider {
  readonly providerKey: string;
  readonly displayName: string;
  readonly marketplace: string;
  readonly documentationUrl: string | null;
  readonly credentialEnvVars: readonly string[];
  readonly notes: string;
  getCapabilityReport(): SupplierCapabilityReportEntry[];
  getCapability(capability: SupplierCapability): SupplierCapabilityReportEntry | null;
  getStatus(): SupplierProviderStatus;
  searchProducts(input: SupplierSearchInput): Promise<SupplierProductCandidate[]>;
  searchByImage(input: SupplierImageSearchInput): Promise<SupplierProductCandidate[]>;
  getProductDetails(productId: string): Promise<SupplierProductCandidate>;
  getSupplierStore(storeIdentifier: string): Promise<{ identifier: string; name: string | null }>;
  getVariants(productId: string): Promise<SupplierVariantCandidate[]>;
  getPricingTiers(
    productId: string,
  ): Promise<Array<{ minQuantity: number; unitPriceMinor: number; currencyCode: string }>>;
  getMoq(productId: string): Promise<number>;
  getAvailability(productId: string): Promise<"in_stock" | "out_of_stock" | "unknown">;
  getProductUpdates(productId: string): Promise<SupplierProductUpdate[]>;
  syncProductStatus(productId: string): Promise<{ productId: string; status: "active" | "discontinued" | "unknown"; observedAt: string }>;
}

function capabilityMap(definitions: CapabilityDefinition[]) {
  const map = new Map<SupplierCapability, SupplierCapabilityReportEntry>();
  for (const entry of definitions) {
    map.set(entry.capability, {
      capability: entry.capability,
      status: entry.status,
      requiredPermission: entry.requiredPermission,
      notes: entry.notes,
    });
  }
  return map;
}

function buildProvider(config: {
  providerKey: string;
  displayName: string;
  marketplace: string;
  documentationUrl: string | null;
  credentialEnvVars: readonly string[];
  notes: string;
  capabilityDefinitions: CapabilityDefinition[];
  restrictedMessage?: Partial<Record<SupplierCapability, string>>;
}): SupplierProvider {
  const capabilities = capabilityMap(config.capabilityDefinitions);

  function capabilityReport(): SupplierCapabilityReportEntry[] {
    return [...capabilities.values()];
  }

  function capabilityEntry(capability: SupplierCapability): SupplierCapabilityReportEntry | null {
    return capabilities.get(capability) ?? null;
  }

  function status(): SupplierProviderStatus {
    const configured = config.credentialEnvVars.filter(
      (name) => Boolean(process.env[name]?.trim()),
    );
    const missing = config.credentialEnvVars.filter(
      (name) => !process.env[name]?.trim(),
    );
    return {
      providerKey: config.providerKey,
      displayName: config.displayName,
      marketplace: config.marketplace,
      // Live provider calls remain disabled until written approval, approved
      // endpoints and credentials are all in place. Credentials alone never
      // mark a connector as connected.
      status: "pending_approval",
      connectionHealth: "pending_approval",
      credentialsPresent: missing.length === 0 && config.credentialEnvVars.length > 0,
      configuredCredentialVars: configured,
      missingCredentialVars: missing,
      documentationUrl: config.documentationUrl,
      notes: config.notes,
    };
  }

  function assertCapability(capability: SupplierCapability): void {
    const entry = capabilities.get(capability);
    if (entry && entry.status === "available") {
      // Even where a fallback is available, network methods are not part of
      // the fallback path.
      if (capability === "manual_url_import") return;
    }
    const entryStatus = entry?.status ?? "not_supported";
    const message =
      config.restrictedMessage?.[capability] ??
      entry?.notes ??
      `Capability "${capability}" is not available for ${config.displayName}.`;
    throw new SupplierCapabilityError({
      providerKey: config.providerKey,
      capability,
      status: entryStatus,
      message,
    });
  }

  return {
    providerKey: config.providerKey,
    displayName: config.displayName,
    marketplace: config.marketplace,
    documentationUrl: config.documentationUrl,
    credentialEnvVars: config.credentialEnvVars,
    notes: config.notes,
    getCapabilityReport: capabilityReport,
    getCapability: capabilityEntry,
    getStatus: status,
    async searchProducts(input) {
      assertCapability(
        config.providerKey === "pinduoduo" ? "affiliate_product_discovery" : "search_products",
      );
      void input;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "search_products",
        status: capabilities.get("search_products")?.status ?? "not_supported",
        message: "Live provider search is not enabled.",
      });
    },
    async searchByImage(input) {
      assertCapability("search_by_image");
      void input;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "search_by_image",
        status: capabilities.get("search_by_image")?.status ?? "not_supported",
        message: "Live provider image search is not enabled.",
      });
    },
    async getProductDetails(productId) {
      assertCapability("product_details");
      void productId;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "product_details",
        status: capabilities.get("product_details")?.status ?? "not_supported",
        message: "Live provider product details are not enabled.",
      });
    },
    async getSupplierStore(storeIdentifier) {
      assertCapability(config.providerKey === "pinduoduo" ? "merchant_store_management" : "supplier_store_info");
      void storeIdentifier;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "supplier_store_info",
        status: capabilities.get("supplier_store_info")?.status ?? "not_supported",
        message: "Live provider store details are not enabled.",
      });
    },
    async getVariants(productId) {
      assertCapability("variants");
      void productId;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "variants",
        status: capabilities.get("variants")?.status ?? "not_supported",
        message: "Live provider variant retrieval is not enabled.",
      });
    },
    async getPricingTiers(productId) {
      assertCapability("pricing_tiers");
      void productId;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "pricing_tiers",
        status: capabilities.get("pricing_tiers")?.status ?? "not_supported",
        message: "Live provider pricing tiers are not enabled.",
      });
    },
    async getMoq(productId) {
      assertCapability("moq");
      void productId;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "moq",
        status: capabilities.get("moq")?.status ?? "not_supported",
        message: "Live provider MOQ retrieval is not enabled.",
      });
    },
    async getAvailability(productId) {
      assertCapability("availability");
      void productId;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "availability",
        status: capabilities.get("availability")?.status ?? "not_supported",
        message: "Live provider availability retrieval is not enabled.",
      });
    },
    async getProductUpdates(productId) {
      assertCapability("product_updates");
      void productId;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "product_updates",
        status: capabilities.get("product_updates")?.status ?? "not_supported",
        message: "Live provider product updates are not enabled.",
      });
    },
    async syncProductStatus(productId) {
      assertCapability("status_sync");
      void productId;
      throw new SupplierCapabilityError({
        providerKey: config.providerKey,
        capability: "status_sync",
        status: capabilities.get("status_sync")?.status ?? "not_supported",
        message: "Live provider status synchronization is not enabled.",
      });
    },
  };
}

const pendingCapability = (capability: SupplierCapability, approval: string, note: string): CapabilityDefinition => ({
  capability,
  status: "pending_approval",
  requiredPermission: approval,
  notes: note,
});

const unsupportedCapability = (capability: SupplierCapability, note: string): CapabilityDefinition => ({
  capability,
  status: "not_supported",
  requiredPermission: null,
  notes: note,
});

const manualOnly = (marketplace: string): CapabilityDefinition => ({
  capability: "manual_url_import",
  status: "available",
  requiredPermission: null,
  notes: `Secure manual URL/data staging fallback for ${marketplace} while live API access is unavailable.`,
});

export const provider1688 = buildProvider({
  providerKey: "1688",
  displayName: "1688.com — Official Cross-Border API",
  marketplace: "1688.com",
  documentationUrl: "https://open.1688.com",
  credentialEnvVars: ["TY_1688_CLIENT_ID", "TY_1688_CLIENT_SECRET", "TY_1688_ACCESS_TOKEN"],
  notes:
    "Official 1688 cross-border access requires business registration, an approved developer account, partner authorization and per-API permission approval. Live calls remain disabled until those approvals and documented endpoints are configured.",
  capabilityDefinitions: [
    manualOnly("1688.com"),
    pendingCapability("search_products", "1688 keyword product search permission", "Official keyword product search, pending API approval."),
    pendingCapability("search_by_url", "1688 product detail permission", "Official product URL lookup, pending API approval."),
    pendingCapability("search_by_image", "1688 image search permission", "Official image-based product search, pending API approval."),
    pendingCapability("product_details", "1688 product detail permission", "Official product detail retrieval, pending API approval."),
    pendingCapability("supplier_store_info", "1688 supplier/store permission", "Official supplier and store information, pending API approval."),
    pendingCapability("variants", "1688 SKU permission", "Official SKU/variant retrieval, pending API approval."),
    pendingCapability("pricing_tiers", "1688 pricing permission", "Official pricing tier retrieval, pending API approval."),
    pendingCapability("moq", "1688 product detail permission", "Official MOQ retrieval, pending API approval."),
    pendingCapability("availability", "1688 availability permission", "Supplier availability is advisory and never TY-held stock."),
    pendingCapability("product_updates", "1688 product update permission", "Official product update retrieval, pending API approval."),
    pendingCapability("status_sync", "1688 product status permission", "Official product status synchronization, pending API approval."),
    pendingCapability("translation", "1688 approved translation permission", "Official translation capability where approved."),
    pendingCapability("cross_border_listing", "1688 cross-border listing permission", "Approved cross-border listing functions."),
    pendingCapability("orders", "1688 order permission", "Supported order functions where approved."),
    pendingCapability("logistics", "1688 logistics permission", "Supported logistics functions where approved."),
  ],
});

export const providerPinduoduo = buildProvider({
  providerKey: "pinduoduo",
  displayName: "Pinduoduo — Affiliate & Merchant APIs",
  marketplace: "Pinduoduo",
  documentationUrl: "https://open.pinduoduo.com",
  credentialEnvVars: ["TY_PINDUODUO_CLIENT_ID", "TY_PINDUODUO_CLIENT_SECRET", "TY_PINDUODUO_AFFILIATE_TOKEN"],
  notes:
    "DuoDuo Jinbao affiliate discovery is not wholesale purchasing access. Merchant store APIs apply only to merchant-authorized stores, and no wholesale sourcing/procurement API is assumed. Manual URL import remains available.",
  restrictedMessage: {
    search_products:
      "DuoDuo Jinbao affiliate product discovery is pending approval and is not treated as wholesale purchasing access.",
    supplier_store_info:
      "Supplier store APIs are restricted to merchant-authorized stores; there is no public wholesale supplier endpoint.",
    orders:
      "Pinduoduo order APIs are restricted to merchant-authorized store management and are not sourcing procurement access.",
    logistics:
      "Pinduoduo logistics APIs are restricted to merchant-authorized store management.",
  },
  capabilityDefinitions: [
    manualOnly("Pinduoduo"),
    pendingCapability("affiliate_product_discovery", "DuoDuo Jinbao affiliate credentials", "Affiliate product discovery only; never wholesale purchasing access."),
    pendingCapability("product_details", "DuoDuo Jinbao affiliate credentials", "Affiliate product data only where authorized."),
    pendingCapability("variants", "DuoDuo Jinbao affiliate credentials", "Affiliate variant data only where authorized."),
    pendingCapability("availability", "DuoDuo Jinbao affiliate credentials", "Affiliate availability data only where authorized."),
    pendingCapability("product_updates", "DuoDuo Jinbao affiliate credentials", "Affiliate product updates only where authorized."),
    {
      capability: "supplier_store_info",
      status: "restricted",
      requiredPermission: "Merchant-authorized store API",
      notes: "Only merchant-authorized store management; not a general supplier directory.",
    },
    {
      capability: "merchant_store_management",
      status: "restricted",
      requiredPermission: "Merchant-authorized store API",
      notes: "Merchant-authorized stores only.",
    },
    {
      capability: "orders",
      status: "restricted",
      requiredPermission: "Merchant-authorized store API",
      notes: "Merchant store management only; no sourcing procurement assumed.",
    },
    {
      capability: "logistics",
      status: "restricted",
      requiredPermission: "Merchant-authorized store API",
      notes: "Merchant store management only; no sourcing logistics assumed.",
    },
    {
      capability: "status_sync",
      status: "restricted",
      requiredPermission: "Merchant-authorized store API",
      notes: "No approved sourcing status sync.",
    },
    unsupportedCapability("search_products", "No approved public keyword product search; DuoDuo Jinbao affiliate discovery requires separate approval."),
    unsupportedCapability("search_by_url", "No approved public URL lookup capability."),
    unsupportedCapability("pricing_tiers", "Affiliate data is not wholesale tiered pricing."),
    unsupportedCapability("moq", "Affiliate data does not establish wholesale MOQ."),
    unsupportedCapability("translation", "Not approved."),
    unsupportedCapability("cross_border_listing", "Not approved."),
    unsupportedCapability("sourcing_procurement", "No approved wholesale sourcing/procurement API; use manual URL import and the sourcing workflow."),
  ],
});

export const providerAlibaba = buildProvider({
  providerKey: "alibaba",
  displayName: "Alibaba.com — Future Connector",
  marketplace: "Alibaba.com",
  documentationUrl: null,
  credentialEnvVars: ["TY_ALIBABA_CLIENT_ID", "TY_ALIBABA_CLIENT_SECRET"],
  notes:
    "Future connector. No API access has been requested or approved. Manual URL import fallback is available for staging products.",
  capabilityDefinitions: [
    manualOnly("Alibaba.com"),
    unsupportedCapability("search_products", "Future connector; no API access approved."),
    unsupportedCapability("search_by_url", "Future connector; no API access approved."),
    unsupportedCapability("search_by_image", "Future connector; no API access approved."),
    unsupportedCapability("product_details", "Future connector; no API access approved."),
    unsupportedCapability("supplier_store_info", "Future connector; no API access approved."),
    unsupportedCapability("variants", "Future connector; no API access approved."),
    unsupportedCapability("pricing_tiers", "Future connector; no API access approved."),
    unsupportedCapability("moq", "Future connector; no API access approved."),
    unsupportedCapability("availability", "Future connector; no API access approved."),
    unsupportedCapability("product_updates", "Future connector; no API access approved."),
    unsupportedCapability("status_sync", "Future connector; no API access approved."),
  ],
});

export const SUPPLIER_PROVIDERS: Record<string, SupplierProvider> = {
  "1688": provider1688,
  pinduoduo: providerPinduoduo,
  alibaba: providerAlibaba,
};

export function listSupplierProviders(): SupplierProvider[] {
  return Object.values(SUPPLIER_PROVIDERS);
}

export function getSupplierProvider(providerKey: string): SupplierProvider | null {
  return SUPPLIER_PROVIDERS[providerKey] ?? null;
}

export function isSupplierCapabilityAvailable(
  providerKey: string,
  capability: SupplierCapability,
): boolean {
  return getSupplierProvider(providerKey)?.getCapability(capability)?.status === "available";
}
