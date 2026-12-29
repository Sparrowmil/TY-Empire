export const SUPPLIER_CAPABILITIES = [
  "search_products",
  "search_by_url",
  "search_by_image",
  "product_details",
  "supplier_store_info",
  "variants",
  "pricing_tiers",
  "moq",
  "availability",
  "product_updates",
  "status_sync",
  "translation",
  "cross_border_listing",
  "orders",
  "logistics",
  "manual_url_import",
  "affiliate_product_discovery",
  "sourcing_procurement",
  "merchant_store_management",
] as const;

export type SupplierCapability = (typeof SUPPLIER_CAPABILITIES)[number];

export type SupplierCapabilityStatus =
  | "available"
  | "pending_approval"
  | "restricted"
  | "not_supported"
  | "not_configured";

export type SupplierCapabilityReportEntry = {
  capability: SupplierCapability;
  status: SupplierCapabilityStatus;
  requiredPermission: string | null;
  notes: string;
};

export type SupplierIntegrationStatus =
  | "pending_approval"
  | "awaiting_credentials"
  | "sandbox"
  | "connected"
  | "disabled"
  | "error";

export type SupplierProviderStatus = {
  providerKey: string;
  displayName: string;
  marketplace: string;
  status: SupplierIntegrationStatus;
  connectionHealth:
    | "unknown"
    | "healthy"
    | "degraded"
    | "unreachable"
    | "pending_approval";
  credentialsPresent: boolean;
  configuredCredentialVars: string[];
  missingCredentialVars: string[];
  documentationUrl: string | null;
  notes: string;
};

export type SupplierProductImage = {
  url: string;
  alt?: string;
  rightsBasis?:
    | "supplier_authorized"
    | "ty_owned"
    | "pending_verification"
    | "unknown";
  rightsNotes?: string;
};

export type SupplierVariantCandidate = {
  supplierSku: string;
  name: string;
  attributes?: Record<string, string>;
  supplierPriceMinor?: number;
  currencyCode?: string;
  moq?: number;
  isAvailable?: boolean;
};

export type SupplierProductCandidate = {
  providerKey: string;
  marketplace: string;
  storeIdentifier: string;
  storeName: string | null;
  productId: string;
  originalUrl: string;
  originalName: string;
  originalDescription: string | null;
  images: SupplierProductImage[];
  variants: SupplierVariantCandidate[];
  currencyCode: string;
  unitPriceMinor: number;
  moq: number;
  priceTiers: Array<{ minQuantity: number; unitPriceMinor: number }>;
  priceRetrievedAt: string;
  availability: "in_stock" | "out_of_stock" | "unknown";
  translation?: { translatedName: string | null } | null;
};

export type SupplierUrlImportDescriptor = {
  providerKey: string;
  marketplace: string;
  productId: string;
  canonicalUrl: string;
  storeIdentifier: string;
  storeName: string | null;
};

export class SupplierCapabilityError extends Error {
  readonly providerKey: string;
  readonly capability: SupplierCapability;
  readonly status: SupplierCapabilityStatus;

  constructor(input: {
    providerKey: string;
    capability: SupplierCapability;
    status: SupplierCapabilityStatus;
    message: string;
  }) {
    super(input.message);
    this.name = "SupplierCapabilityError";
    this.providerKey = input.providerKey;
    this.capability = input.capability;
    this.status = input.status;
  }
}
