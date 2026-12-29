import Decimal from "decimal.js";

export const MAX_1688_IMAGES = 12;
export const MAX_1688_VARIANTS = 200;

export const DEFAULT_1688_IMAGE_HOST_SUFFIXES = ["alicdn.com", "1688.com"] as const;

export type TmapiPreviewImage = {
  url: string;
};

export type TmapiPreviewVariant = {
  key: string;
  label: string;
  sku_chinese_label: string;
  sku_id_1688: string;
  cost_cny: string;
  domestic_cny: string;
  weight_kg: string;
  moq: number;
  in_stock: boolean;
};

export type TmapiPreview = {
  offerId: string;
  sourceUrl: string;
  storeName: string;
  title: string;
  description: string;
  images: TmapiPreviewImage[];
  variants: TmapiPreviewVariant[];
  warnings: string[];
};

export class TmapiNormalizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TmapiNormalizeError";
  }
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (isRecord(value)) return Object.values(value);
  return [];
}

function recordValue(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "bigint") return value.toString();
  return "";
}

function firstValue(source: JsonRecord, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

function firstText(source: JsonRecord, keys: readonly string[]): string {
  for (const key of keys) {
    const value = recordValue(source[key]);
    if (value) return value;
  }
  return "";
}

export function stripHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanTitle(value: string): string {
  return stripHtml(value).slice(0, 240);
}

export function extract1688OfferId(input: unknown): string | null {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw) return null;
  if (/^\d{6,18}$/.test(raw)) return raw;

  let url: URL;
  try {
    url = new URL(raw.includes("://") ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (host !== "1688.com" && !host.endsWith(".1688.com")) return null;

  const pathMatch =
    url.pathname.match(/\/offer\/(\d{6,18})\.html/i) ??
    url.pathname.match(/\/(\d{6,18})\.html/i);
  if (pathMatch) return pathMatch[1];

  const queryId = url.searchParams.get("offerId");
  if (queryId && /^\d{6,18}$/.test(queryId.trim())) return queryId.trim();
  return null;
}

export function canonical1688OfferUrl(offerId: string): string {
  return `https://detail.1688.com/offer/${offerId}.html`;
}

export function slugify1688Title(title: string, fallbackSuffix: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70)
    .replace(/-+$/g, "");
  if (base.length >= 3) return base;
  const safeSuffix = fallbackSuffix.replace(/[^a-z0-9]+/gi, "-").toLowerCase().replace(/^-+|-+$/g, "");
  return `ty-${safeSuffix || "product"}`.slice(0, 72);
}

function normalizeHostSuffix(value: string): string {
  return value.trim().toLowerCase().replace(/^\.+/, "");
}

export function isAllowedImportImageHost(hostname: string, extraHosts?: readonly string[]): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  const suffixes = DEFAULT_1688_IMAGE_HOST_SUFFIXES;
  if (suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
    return true;
  }
  const extras = extraHosts ?? [];
  return extras.some((entry) => normalizeHostSuffix(entry) === host);
}

function toCanonicalDecimal(value: string | number, decimalPlaces: number): string {
  return new Decimal(value).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP).toFixed(decimalPlaces);
}

function trimDecimalZeros(value: string): string {
  if (!value.includes(".")) return value;
  return value.replace(/0+$/, "").replace(/\.$/, "");
}

function parseNumericPrice(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return toCanonicalDecimal(raw, 2);
  }
  if (typeof raw === "string") {
    const match = raw.trim().replace(/,/g, "").match(/\d+(?:\.\d+)?/);
    if (!match) return null;
    const value = new Decimal(match[0]);
    if (!value.isFinite() || value.isNegative()) return null;
    return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  }
  return null;
}

type PriceSelection = { price: string | null; beginAmount: number | null };

function selectPriceFromRange(raw: unknown): PriceSelection {
  if (Array.isArray(raw)) {
    let best: { price: string; begin: number } | null = null;
    for (const entry of raw) {
      const selected = selectPriceFromRange(entry);
      if (!selected.price) continue;
      const begin = selected.beginAmount ?? 1;
      if (!best || begin < best.begin) {
        best = { price: selected.price, begin };
      }
    }
    return best ? { price: best.price, beginAmount: best.begin } : { price: null, beginAmount: null };
  }
  if (isRecord(raw)) {
    const beginRaw = firstValue(raw, ["beginAmount", "begin_amount", "startAmount", "start_amount"]);
    const beginNumber = Number.parseInt(recordValue(beginRaw), 10);
    const beginAmount = Number.isFinite(beginNumber) && beginNumber > 0 ? beginNumber : null;
    for (const key of [
      "price",
      "discount_price",
      "discountPrice",
      "promotion_price",
      "promotionPrice",
      "sale_price",
      "salePrice",
      "trade_price",
      "tradePrice",
      "sku_price",
      "value",
    ]) {
      const price = parseNumericPrice(raw[key]);
      if (price) return { price, beginAmount };
    }
    return { price: null, beginAmount };
  }
  const direct = parseNumericPrice(raw);
  return { price: direct, beginAmount: null };
}

const SKU_PRICE_KEYS = [
  "discount_price",
  "discountPrice",
  "promotion_price",
  "promotionPrice",
  "sale_price",
  "salePrice",
  "price",
  "sku_price",
  "trade_price",
  "price_range",
  "priceRange",
  "price_ranges",
  "priceRanges",
  "price_info",
  "priceInfo",
] as const;

const BASE_PRICE_KEYS = [
  "price",
  "discount_price",
  "discountPrice",
  "sale_price",
  "salePrice",
  "promotion_price",
  "promotionPrice",
  "trade_price",
  "tradePrice",
  "price_range",
  "priceRange",
  "price_ranges",
  "priceRanges",
  "price_info",
  "priceInfo",
  "sale_price_range",
] as const;

function extractPriceFromRecord(source: JsonRecord, keys: readonly string[]): PriceSelection {
  for (const key of keys) {
    const raw = source[key];
    if (raw === undefined || raw === null) continue;
    const selected = selectPriceFromRange(raw);
    if (selected.price) return selected;
  }
  return { price: null, beginAmount: null };
}

function parsePositiveInteger(raw: unknown): number | null {
  const text = recordValue(raw);
  if (!text) return null;
  const match = text.match(/\d+/);
  if (!match) return null;
  const parsed = Number.parseInt(match[0], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

const MOQ_KEYS = [
  "moq",
  "min_order",
  "minOrder",
  "min_order_quantity",
  "minOrderQuantity",
  "minimum_order",
  "minimumOrder",
  "min_quantity",
  "minQuantity",
  "min_order_count",
  "begin_amount",
  "beginAmount",
  "start_amount",
  "startAmount",
] as const;

function extractMoq(source: JsonRecord, fallback: number | null): number | null {
  for (const key of MOQ_KEYS) {
    const parsed = parsePositiveInteger(source[key]);
    if (parsed) return parsed;
  }
  return fallback;
}

function extractInStock(source: JsonRecord): boolean | null {
  for (const key of ["sold_out", "soldOut", "is_sold_out", "isSoldOut", "offline", "is_offline", "isOffline"]) {
    const value = source[key];
    if (value === true || value === "true" || value === 1 || value === "1") return false;
  }
  const stockRaw = firstValue(source, [
    "stock",
    "amount_on_sale",
    "amountOnSale",
    "can_book_count",
    "canBookCount",
    "quantity",
    "inventory",
    "total_stock",
    "totalStock",
    "sellable_quantity",
  ]);
  if (stockRaw !== undefined) {
    const stock = Number.parseInt(recordValue(stockRaw), 10);
    if (Number.isFinite(stock)) return stock > 0;
  }
  for (const key of ["in_stock", "inStock", "available", "is_available"]) {
    const value = source[key];
    if (typeof value === "boolean") return value;
    if (value === "false" || value === "0") return false;
    if (value === "true" || value === "1") return true;
  }
  return null;
}

function extractWeightKg(source: JsonRecord): string | null {
  const directKg = firstText(source, ["weight_kg", "weightKg", "item_weight_kg", "itemWeightKg"]);
  if (directKg) {
    const parsed = parseNumericPrice(directKg);
    if (parsed && new Decimal(parsed).greaterThan(0)) return trimDecimalZeros(parsed);
  }
  const explicitGrams = firstText(source, [
    "weight_g",
    "weightG",
    "weight_grams",
    "weightGrams",
    "weight_gram",
    "item_weight_g",
    "itemWeightG",
  ]);
  if (explicitGrams) {
    const parsed = parseNumericPrice(explicitGrams);
    if (parsed && new Decimal(parsed).greaterThan(0)) {
      return trimDecimalZeros(
        new Decimal(parsed).div(1000).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3),
      );
    }
  }
  const genericRaw = firstValue(source, [
    "weight",
    "item_weight",
    "itemWeight",
    "gross_weight",
    "grossWeight",
    "package_weight",
  ]);
  const generic = parseNumericPrice(recordValue(genericRaw));
  if (!generic || !new Decimal(generic).greaterThan(0)) return null;
  const unit = firstText(source, ["weight_unit", "weightUnit", "weight_unit_name"]).toLowerCase();
  const value = new Decimal(generic);
  const isGrams =
    unit.includes("gram") || unit === "g" || (!unit && value.greaterThan(20));
  const kg = isGrams ? value.div(1000) : value;
  if (kg.greaterThan(1000)) return null;
  return trimDecimalZeros(kg.toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3));
}

function isSuccessfulTmapiCode(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  const normalized = recordValue(value);
  return normalized === "0" || normalized === "200" || normalized === "20000";
}

export function unwrapTmapiItemData(payload: unknown): JsonRecord {
  if (!isRecord(payload)) {
    throw new TmapiNormalizeError("TMAPI returned an unexpected response.");
  }
  const code = firstValue(payload, ["code", "status_code", "statusCode", "errcode"]);
  let root: JsonRecord = payload;
  if (isRecord(payload.data)) {
    root = payload.data;
  } else if (isRecord(payload.result)) {
    root = payload.result;
  }
  const hasCore = (record: JsonRecord) =>
    ["title", "subject", "item_title", "item_imgs", "itemImgs", "sku_items", "skuItems", "skuProps", "sku_props", "price"].some(
      (key) => record[key] !== undefined,
    );
  if (!hasCore(root)) {
    for (const key of ["item", "item_detail", "itemDetail", "item_info", "itemInfo", "result", "data"]) {
      if (isRecord(root[key]) && hasCore(root[key] as JsonRecord)) {
        root = root[key] as JsonRecord;
        break;
      }
    }
  }
  if (code !== undefined && code !== null && !isSuccessfulTmapiCode(code) && !hasCore(root)) {
    const message = firstText(payload, ["msg", "message", "error", "error_message"]) || "TMAPI request failed.";
    throw new TmapiNormalizeError(message);
  }
  if (!hasCore(root)) {
    throw new TmapiNormalizeError("TMAPI response did not contain item detail fields.");
  }
  return root;
}

type SkuPropDefinition = {
  pid: string;
  name: string;
  valuesByVid: Map<string, string>;
  valuesByName: Map<string, string>;
};

function collectSkuProps(root: JsonRecord): Map<string, SkuPropDefinition> {
  const defs = new Map<string, SkuPropDefinition>();
  const rawProps = asArray(firstValue(root, ["sku_props", "skuProps", "skuProp", "sku_prop"]));
  rawProps.forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const pid = firstText(entry, ["pid", "prop_id", "propId", "id", "fid"]) || String(index);
    const name = firstText(entry, ["prop_name", "propName", "name", "prop"]);
    const def: SkuPropDefinition = {
      pid,
      name,
      valuesByVid: new Map(),
      valuesByName: new Map(),
    };
    const values = asArray(firstValue(entry, ["values", "value", "prop_values", "propValues"]));
    for (const value of values) {
      if (isRecord(value)) {
        const valueName = firstText(value, ["name", "value_name", "valueName", "value", "prop_value", "propValue"]);
        const vid = firstText(value, ["vid", "value_id", "valueId", "id"]) || valueName;
        if (valueName) {
          def.valuesByVid.set(vid, valueName);
          def.valuesByName.set(valueName, valueName);
        }
      } else {
        const valueName = recordValue(value);
        if (valueName) {
          def.valuesByVid.set(valueName, valueName);
          def.valuesByName.set(valueName, valueName);
        }
      }
    }
    defs.set(pid, def);
  });
  return defs;
}

function findPropValue(defs: Map<string, SkuPropDefinition>, pid: string, vidOrName: string): {
  propName: string;
  valueName: string;
} {
  const byPid = defs.get(pid);
  if (byPid) {
    const valueName = byPid.valuesByVid.get(vidOrName) ?? byPid.valuesByName.get(vidOrName) ?? vidOrName;
    return { propName: byPid.name || pid, valueName };
  }
  for (const def of defs.values()) {
    const valueName = def.valuesByVid.get(vidOrName) ?? def.valuesByName.get(vidOrName);
    if (valueName) return { propName: def.name || def.pid, valueName };
  }
  return { propName: pid, valueName: vidOrName };
}

function extractPropPathLabel(propPath: string, defs: Map<string, SkuPropDefinition>): string {
  const segments = propPath
    .split(/[;|]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (segments.length === 0) return "";
  const parts: string[] = [];
  for (const segment of segments) {
    const tokens = segment.split(":").map((token) => token.trim()).filter(Boolean);
    if (tokens.length >= 2) {
      const { propName, valueName } = findPropValue(defs, tokens[0], tokens[1]);
      parts.push(propName ? `${propName}: ${valueName}` : valueName);
    } else if (tokens.length === 1) {
      parts.push(tokens[0]);
    }
  }
  return parts.join(" / ");
}

function extractVariantLabel(item: JsonRecord, defs: Map<string, SkuPropDefinition>): string {
  const arrayProps = firstValue(item, [
    "sku_props",
    "skuProps",
    "props",
    "prop_list",
    "propList",
    "spec_attrs",
    "specAttrs",
    "attributes",
    "sku_attributes",
  ]);
  const parts: string[] = [];
  if (Array.isArray(arrayProps)) {
    for (const prop of arrayProps) {
      if (!isRecord(prop)) {
        const text = recordValue(prop);
        if (text) parts.push(text);
        continue;
      }
      const propLabel = firstText(prop, ["prop_name", "propName", "prop", "name", "key", "pid"]);
      const valueLabel = firstText(prop, ["value_name", "valueName", "value", "vid", "prop_value", "propValue"]);
      if (propLabel && valueLabel && propLabel !== valueLabel) {
        parts.push(`${propLabel}: ${valueLabel}`);
      } else if (valueLabel || propLabel) {
        parts.push(valueLabel || propLabel);
      }
    }
  } else if (isRecord(arrayProps)) {
    for (const [key, value] of Object.entries(arrayProps)) {
      const valueLabel = recordValue(value);
      if (valueLabel) parts.push(`${key}: ${valueLabel}`);
    }
  }
  if (parts.length === 0) {
    const flat = firstText(item, [
      "props_names",
      "propsNames",
      "prop_names",
      "propNames",
      "sku_name",
      "skuName",
      "spec_name",
      "specName",
      "sku_title",
      "name",
    ]);
    if (flat) {
      return stripHtml(flat);
    }
    const propPath = firstText(item, ["prop_path", "propPath", "spec_attrs_path", "specAttrsPath"]);
    if (propPath) {
      const mapped = extractPropPathLabel(propPath, defs);
      if (mapped) return stripHtml(mapped);
    }
    return "";
  }
  return stripHtml(parts.join(" / "));
}

function extractVariantId(item: JsonRecord): string {
  return firstText(item, ["sku_id", "skuId", "spec_id", "specId", "sku_code", "skuCode", "id"]);
}

function extractImageUrls(root: JsonRecord): { images: TmapiPreviewImage[]; truncated: boolean } {
  const candidates: unknown[] = [];
  for (const key of [
    "item_imgs",
    "itemImgs",
    "images",
    "image_list",
    "imageList",
    "main_images",
    "mainImages",
    "item_images",
    "itemImages",
  ]) {
    const value = root[key];
    if (value !== undefined && value !== null) candidates.push(...asArray(value));
  }
  const seen = new Set<string>();
  const images: TmapiPreviewImage[] = [];
  let truncated = false;

  const pushUrl = (raw: unknown) => {
    let text = recordValue(raw);
    if (!text && isRecord(raw)) {
      text = firstText(raw, ["url", "original", "src", "image_url", "imageUrl", "img"]);
    }
    if (!text) return;
    if (text.startsWith("//")) text = `https:${text}`;
    if (!/^https?:\/\//i.test(text)) return;
    if (seen.has(text)) return;
    seen.add(text);
    if (images.length >= MAX_1688_IMAGES) {
      truncated = true;
      return;
    }
    images.push({ url: text });
  };

  for (const candidate of candidates) {
    pushUrl(candidate);
    if (isRecord(candidate)) {
      for (const nestedKey of ["images", "urls", "list"]) {
        if (Array.isArray(candidate[nestedKey])) {
          for (const nested of candidate[nestedKey] as unknown[]) pushUrl(nested);
        }
      }
    }
  }
  return { images, truncated };
}

function extractStoreName(root: JsonRecord): string {
  const direct = firstText(root, [
    "shop_name",
    "shopName",
    "store_name",
    "storeName",
    "company_name",
    "companyName",
    "seller_name",
    "sellerName",
    "supplier_name",
    "supplierName",
  ]);
  if (direct) return stripHtml(direct);
  for (const key of ["shop_info", "shopInfo", "seller", "supplier", "seller_info", "sellerInfo"]) {
    if (isRecord(root[key])) {
      const nested = firstText(root[key] as JsonRecord, [
        "shop_name",
        "shopName",
        "store_name",
        "storeName",
        "company_name",
        "companyName",
        "title",
        "name",
      ]);
      if (nested) return stripHtml(nested);
    }
  }
  return "";
}

function extractSkuItems(root: JsonRecord): unknown[] {
  for (const key of [
    "sku_items",
    "skuItems",
    "skus",
    "sku_list",
    "skuList",
    "sku_infos",
    "skuInfos",
    "sku_info",
    "skuInfo",
    "variants",
  ]) {
    const value = root[key];
    if (Array.isArray(value) && value.length > 0) return value;
    if (isRecord(value) && Object.keys(value).length > 0 && !("price" in value)) {
      return Object.values(value);
    }
  }
  return [];
}

export type Normalize1688Context = {
  offerId: string;
  sourceUrl?: string;
  fallbackTitle?: string;
};

export function normalizeTmapiItemDetail(
  payload: unknown,
  context: Normalize1688Context,
): TmapiPreview {
  const root = unwrapTmapiItemData(payload);
  const warnings: string[] = [];

  const rawTitle = firstText(root, ["title", "subject", "item_title", "itemTitle", "name"]) || context.fallbackTitle || "";
  const title = cleanTitle(rawTitle);
  if (!title) {
    throw new TmapiNormalizeError("The TMAPI response did not include a product title.");
  }

  const descriptionRaw = firstText(root, [
    "description",
    "desc",
    "detail",
    "item_description",
    "itemDescription",
    "offer_description",
  ]);
  const description = stripHtml(descriptionRaw).slice(0, 4000);

  const storeName = extractStoreName(root);
  if (!storeName) {
    warnings.push("TMAPI did not return a supplier store name; the offer ID remains available for manual purchase.");
  }

  const basePrice = extractPriceFromRecord(root, BASE_PRICE_KEYS);
  const baseWeightKg = extractWeightKg(root);
  const baseMoq = extractMoq(root, basePrice.beginAmount);
  const baseInStock = extractInStock(root) ?? true;

  if (!baseWeightKg) {
    warnings.push("Weight was not supplied by TMAPI; enter the packed weight in kg for every variant before importing.");
  }

  const { images, truncated } = extractImageUrls(root);
  if (truncated) {
    warnings.push(`TMAPI returned more than ${MAX_1688_IMAGES} images; only the first ${MAX_1688_IMAGES} are shown.`);
  }
  if (images.length === 0) {
    warnings.push("TMAPI did not return any product images; you can still import the product without photos.");
  }

  const defs = collectSkuProps(root);
  const skuItems = extractSkuItems(root);
  const defaultDomestic = "0.00";
  const defaultWeight = baseWeightKg ?? "0";

  const variants: TmapiPreviewVariant[] = [];
  const seenKeys = new Set<string>();

  if (skuItems.length > 0) {
    const limited = skuItems.slice(0, MAX_1688_VARIANTS);
    if (skuItems.length > MAX_1688_VARIANTS) {
      warnings.push(`TMAPI returned ${skuItems.length} SKUs; only the first ${MAX_1688_VARIANTS} are included.`);
    }
    limited.forEach((rawItem, index) => {
      if (!isRecord(rawItem)) return;
      const item = rawItem;
      const skuId = extractVariantId(item);
      const chineseLabel = extractVariantLabel(item, defs) || `SKU ${index + 1}`;
      const priceSelection = extractPriceFromRecord(item, SKU_PRICE_KEYS);
      const cost = priceSelection.price ?? basePrice.price;
      if (!cost) {
        throw new TmapiNormalizeError(
          `TMAPI did not return a CNY price for SKU "${chineseLabel}".`,
        );
      }
      const weightKg = extractWeightKg(item) ?? defaultWeight;
      const moq = extractMoq(item, baseMoq ?? priceSelection.beginAmount ?? basePrice.beginAmount ?? 1);
      const inStock = extractInStock(item) ?? true;
      const baseKey = skuId || `sku-${index + 1}`;
      let key = baseKey;
      let suffix = 2;
      while (seenKeys.has(key)) {
        key = `${baseKey}-${suffix}`;
        suffix += 1;
      }
      seenKeys.add(key);
      variants.push({
        key,
        label: chineseLabel.slice(0, 160),
        sku_chinese_label: chineseLabel.slice(0, 200),
        sku_id_1688: skuId.slice(0, 80),
        cost_cny: cost,
        domestic_cny: defaultDomestic,
        weight_kg: weightKg,
        moq: moq ?? 1,
        in_stock: inStock,
      });
    });
  }

  if (variants.length === 0) {
    if (!basePrice.price) {
      throw new TmapiNormalizeError("TMAPI did not return a CNY price for this offer.");
    }
    const singleLabel = title.slice(0, 160);
    variants.push({
      key: "default",
      label: singleLabel,
      sku_chinese_label: title.slice(0, 200),
      sku_id_1688: "",
      cost_cny: basePrice.price,
      domestic_cny: defaultDomestic,
      weight_kg: defaultWeight,
      moq: baseMoq ?? 1,
      in_stock: baseInStock,
    });
    warnings.push("TMAPI returned no SKU breakdown; a single Default variant will be created.");
  }

  const sourceUrl = context.sourceUrl?.trim() || canonical1688OfferUrl(context.offerId);

  return {
    offerId: context.offerId,
    sourceUrl,
    storeName,
    title,
    description,
    images,
    variants,
    warnings,
  };
}
