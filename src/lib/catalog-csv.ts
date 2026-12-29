import { nairaStringToKobo } from "@/lib/money";

export const CATALOG_CSV_TEMPLATE_COLUMNS = [
  "name",
  "category",
  "price_ngn",
  "slug",
  "brand",
  "product_type",
  "status",
  "variant_name",
  "sku",
  "compare_at_ngn",
  "stock_quantity",
  "weight_grams",
  "image_url",
  "image_alt",
  "short_description",
  "description",
  "is_featured",
] as const;

export const MAX_CATALOG_CSV_ROWS = 200;
export const MAX_CATALOG_CSV_BYTES = 512 * 1024;

export type CatalogCsvProductType = "ready_stock" | "import_on_demand";
export type CatalogCsvProductStatus = "draft" | "active" | "archived";

export type CatalogCsvRow = {
  rowNumber: number;
  name: string;
  slug: string;
  category: string;
  brand: string | null;
  productType: CatalogCsvProductType;
  status: CatalogCsvProductStatus;
  variantName: string;
  sku: string | null;
  priceKobo: number;
  compareAtKobo: number | null;
  stockQuantity: number;
  weightGrams: number | null;
  imageUrl: string | null;
  imageAlt: string;
  shortDescription: string | null;
  description: string | null;
  isFeatured: boolean;
};

export type CatalogCsvParseResult = {
  rows: CatalogCsvRow[];
  errors: string[];
};

const HEADER_ALIASES: Record<string, string[]> = {
  name: ["name", "product_name", "product name"],
  category: ["category", "category_slug", "category slug", "category_name", "category name"],
  price_ngn: ["price_ngn", "price", "price ngn", "price (ngn)"],
  slug: ["slug", "product_slug", "product slug"],
  brand: ["brand"],
  product_type: ["product_type", "product type", "type"],
  status: ["status"],
  variant_name: ["variant_name", "variant name", "variant"],
  sku: ["sku", "variant_sku", "variant sku"],
  compare_at_ngn: ["compare_at_ngn", "compare at ngn", "compare_at", "compare at", "compare_at_price_ngn"],
  stock_quantity: ["stock_quantity", "stock quantity", "stock", "quantity"],
  weight_grams: ["weight_grams", "weight grams", "weight"],
  image_url: ["image_url", "image url", "image"],
  image_alt: ["image_alt", "image alt"],
  short_description: ["short_description", "short description"],
  description: ["description"],
  is_featured: ["is_featured", "is featured", "featured"],
};

const HEADER_LOOKUP = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
  for (const alias of aliases) HEADER_LOOKUP.set(alias, canonical);
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,63}$/;
const MAX_PRICE_KOBO = BigInt(100_000_000_000);
const MAX_STOCK_QUANTITY = 1_000_000;

export function slugifyCatalogName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export function parseCsv(input: string): { rows: string[][]; error?: string } {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let quoteStartLine = 1;
  let i = 0;

  while (i < text.length) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      if (char === "\n") line += 1;
      field += char;
      i += 1;
      continue;
    }
    if (char === '"' && field.length === 0) {
      inQuotes = true;
      quoteStartLine = line;
      i += 1;
      continue;
    }
    if (char === ",") {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
      line += 1;
      i += 1;
      continue;
    }
    field += char;
    i += 1;
  }

  if (inQuotes) {
    return { rows: [], error: `Unterminated quoted field starting on line ${quoteStartLine}.` };
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  while (rows.length > 0 && rows[rows.length - 1].every((cell) => cell.trim() === "")) {
    rows.pop();
  }
  return { rows };
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^\uFEFF/, "")
    .replace(/\s+/g, " ");
}

function parseMoney(
  raw: string,
  rowNumber: number,
  label: string,
  errors: string[],
): bigint | null {
  if (!raw) return null;
  try {
    const kobo = nairaStringToKobo(raw);
    if (kobo < BigInt(0)) {
      errors.push(`Row ${rowNumber}: ${label} cannot be negative.`);
      return null;
    }
    if (kobo > MAX_PRICE_KOBO) {
      errors.push(`Row ${rowNumber}: ${label} is too large.`);
      return null;
    }
    return kobo;
  } catch {
    errors.push(`Row ${rowNumber}: ${label} must be a valid Naira amount (e.g. 12500 or 12,500.50).`);
    return null;
  }
}

function parseInteger(
  raw: string,
  rowNumber: number,
  label: string,
  errors: string[],
  min: number,
  max: number,
): number | null {
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) {
    errors.push(`Row ${rowNumber}: ${label} must be a whole number.`);
    return null;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    errors.push(`Row ${rowNumber}: ${label} must be between ${min} and ${max}.`);
    return null;
  }
  return value;
}

function parseProductType(
  raw: string,
  rowNumber: number,
  errors: string[],
): CatalogCsvProductType {
  const normalized = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!normalized || normalized === "ready_stock" || normalized === "ready") return "ready_stock";
  if (normalized === "import_on_demand" || normalized === "import") return "import_on_demand";
  errors.push(`Row ${rowNumber}: product_type must be ready_stock or import_on_demand.`);
  return "ready_stock";
}

function parseStatus(raw: string, rowNumber: number, errors: string[]): CatalogCsvProductStatus {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return "draft";
  if (normalized === "draft" || normalized === "active" || normalized === "archived") {
    return normalized;
  }
  errors.push(`Row ${rowNumber}: status must be draft, active or archived.`);
  return "draft";
}

function parseBoolean(raw: string, rowNumber: number, errors: string[]): boolean {
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized === "false" || normalized === "no" || normalized === "0") return false;
  if (normalized === "true" || normalized === "yes" || normalized === "1") return true;
  errors.push(`Row ${rowNumber}: is_featured must be true or false.`);
  return false;
}

function normalizeCsvImageUrl(raw: string, rowNumber: number, errors: string[]): string | null {
  if (!raw) return null;
  if (/^\/(?!\/)/.test(raw)) return raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") return raw;
    } catch {
      // fall through to error
    }
  }
  errors.push(`Row ${rowNumber}: image_url must be an http(s) URL or a path starting with "/".`);
  return null;
}

export function parseCatalogCsv(input: string): CatalogCsvParseResult {
  const errors: string[] = [];
  const { rows, error } = parseCsv(input);
  if (error) return { rows: [], errors: [error] };
  if (rows.length === 0) return { rows: [], errors: ["The CSV file is empty."] };

  const headerCells = rows[0].map(normalizeHeader);
  if (headerCells.every((cell) => cell === "")) {
    return { rows: [], errors: ["The CSV file is missing a header row."] };
  }
  if (headerCells.some((cell) => cell === "")) {
    return { rows: [], errors: ["The CSV header row contains an empty column name."] };
  }

  const columnIndex = new Map<string, number>();
  headerCells.forEach((header, index) => {
    const canonical = HEADER_LOOKUP.get(header);
    if (!canonical) {
      errors.push(`Unrecognized CSV column "${rows[0][index]}".`);
      return;
    }
    if (columnIndex.has(canonical)) {
      errors.push(`Duplicate CSV column for "${canonical}".`);
      return;
    }
    columnIndex.set(canonical, index);
  });

  for (const required of ["name", "category", "price_ngn"]) {
    if (!columnIndex.has(required)) errors.push(`Missing required column "${required}".`);
  }
  if (errors.length > 0) return { rows: [], errors };

  const dataRows = rows.slice(1).filter((row) => row.some((cell) => cell.trim() !== ""));
  if (dataRows.length === 0) return { rows: [], errors: ["The CSV file has no product rows."] };
  if (dataRows.length > MAX_CATALOG_CSV_ROWS) {
    return { rows: [], errors: [`The CSV file has ${dataRows.length} rows; the limit is ${MAX_CATALOG_CSV_ROWS} products per import.`] };
  }

  const parsedRows: CatalogCsvRow[] = [];
  const seenSlugs = new Map<string, number>();
  const seenSkus = new Map<string, number>();

  dataRows.forEach((cells, rowIndex) => {
    const rowNumber = rowIndex + 2;
    if (cells.length > headerCells.length && cells.slice(headerCells.length).some((cell) => cell.trim() !== "")) {
      errors.push(`Row ${rowNumber}: has more columns than the header row.`);
      return;
    }
    const get = (canonical: string): string => {
      const index = columnIndex.get(canonical);
      if (index === undefined) return "";
      return (cells[index] ?? "").trim();
    };

    const name = get("name");
    if (name.length < 2 || name.length > 160) {
      errors.push(`Row ${rowNumber}: name is required and must be 2-160 characters.`);
    }
    const category = get("category");
    if (!category) errors.push(`Row ${rowNumber}: category is required.`);
    if (category.length > 80) errors.push(`Row ${rowNumber}: category is too long.`);

    const priceRaw = get("price_ngn");
    const priceKobo = parseMoney(priceRaw, rowNumber, "price_ngn", errors);
    if (!priceRaw) {
      errors.push(`Row ${rowNumber}: price_ngn is required.`);
    } else if (priceKobo !== null && priceKobo <= BigInt(0)) {
      errors.push(`Row ${rowNumber}: price_ngn must be greater than zero.`);
    }

    const compareAtKobo = parseMoney(get("compare_at_ngn"), rowNumber, "compare_at_ngn", errors);
    if (compareAtKobo !== null && priceKobo !== null && compareAtKobo < priceKobo) {
      errors.push(`Row ${rowNumber}: compare_at_ngn cannot be lower than price_ngn.`);
    }

    const rawSlug = get("slug").toLowerCase();
    let slug = rawSlug;
    if (rawSlug) {
      if (!SLUG_PATTERN.test(rawSlug) || rawSlug.length > 80) {
        errors.push(`Row ${rowNumber}: slug must use lowercase letters, numbers and hyphens (max 80).`);
      }
    } else if (name) {
      slug = slugifyCatalogName(name);
      if (!slug) errors.push(`Row ${rowNumber}: name must contain letters or numbers to generate a slug.`);
    }
    if (slug) {
      const previous = seenSlugs.get(slug);
      if (previous) {
        errors.push(`Row ${rowNumber}: duplicate slug "${slug}" (already used in row ${previous}).`);
      } else {
        seenSlugs.set(slug, rowNumber);
      }
    }

    const rawSku = get("sku").toUpperCase();
    if (rawSku && !SKU_PATTERN.test(rawSku)) {
      errors.push(`Row ${rowNumber}: sku must use uppercase letters, numbers, dots, underscores or hyphens (max 64).`);
    } else if (rawSku) {
      const previous = seenSkus.get(rawSku);
      if (previous) {
        errors.push(`Row ${rowNumber}: duplicate SKU "${rawSku}" (already used in row ${previous}).`);
      } else {
        seenSkus.set(rawSku, rowNumber);
      }
    }

    const variantName = get("variant_name") || "Default";
    if (variantName.length > 120) errors.push(`Row ${rowNumber}: variant_name is too long.`);
    const brand = get("brand");
    if (brand.length > 120) errors.push(`Row ${rowNumber}: brand is too long.`);

    const productType = parseProductType(get("product_type"), rowNumber, errors);
    const status = parseStatus(get("status"), rowNumber, errors);
    const isFeatured = parseBoolean(get("is_featured"), rowNumber, errors);
    const stockQuantity = parseInteger(
      get("stock_quantity"),
      rowNumber,
      "stock_quantity",
      errors,
      0,
      MAX_STOCK_QUANTITY,
    );
    const weightGrams = parseInteger(
      get("weight_grams"),
      rowNumber,
      "weight_grams",
      errors,
      0,
      MAX_STOCK_QUANTITY,
    );
    const imageUrl = normalizeCsvImageUrl(get("image_url"), rowNumber, errors);
    const imageAlt = get("image_alt") || name;
    if (imageAlt.length > 240) errors.push(`Row ${rowNumber}: image_alt is too long.`);
    const shortDescription = get("short_description");
    if (shortDescription.length > 500) errors.push(`Row ${rowNumber}: short_description must be 500 characters or fewer.`);
    const description = get("description");
    if (description.length > 10_000) errors.push(`Row ${rowNumber}: description must be 10,000 characters or fewer.`);

    parsedRows.push({
      rowNumber,
      name,
      slug,
      category,
      brand: brand || null,
      productType,
      status,
      variantName,
      sku: rawSku || null,
      priceKobo: priceKobo !== null && priceKobo <= MAX_PRICE_KOBO ? Number(priceKobo) : 0,
      compareAtKobo: compareAtKobo !== null ? Number(compareAtKobo) : null,
      stockQuantity: stockQuantity ?? 0,
      weightGrams,
      imageUrl,
      imageAlt,
      shortDescription: shortDescription || null,
      description: description || null,
      isFeatured,
    });
  });

  return { rows: parsedRows, errors };
}
