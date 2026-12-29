import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_CATALOG_CSV_ROWS,
  parseCatalogCsv,
  parseCsv,
  slugifyCatalogName,
} from "./catalog-csv";

describe("catalog CSV parsing", () => {
  it("parses quoted fields, escaped quotes, embedded newlines and BOM", () => {
    const csv =
      '\uFEFFname,category,price_ngn,description\r\n' +
      '"Glow, Body Oil",Skincare,"12,500.50","Shea-based oil\nwith vitamin E and ""glow"" finish"\r\n';
    const { rows, errors } = parseCatalogCsv(csv);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Glow, Body Oil",
      slug: "glow-body-oil",
      category: "Skincare",
      priceKobo: 1_250_050,
      description: 'Shea-based oil\nwith vitamin E and "glow" finish',
      productType: "ready_stock",
      status: "draft",
      variantName: "Default",
      stockQuantity: 0,
      isFeatured: false,
    });
  });

  it("supports aliases, optional fields and numeric parsing without floats", () => {
    const csv = [
      "product name,Category Slug,Price (NGN),type,Slug,SKU,compare at ngn,stock,variant,brand,weight,featured,image url,image alt,short description",
      'Rose Lip Balm,cosmetics,2500,import on demand,rose-lip-balm,TY-LIP-01,"3,000.00",12,50g,TY Empire,15,yes,/images/catalog/rose-lip-balm.jpg,Rose lip balm,Soft tinted balm',
    ].join("\n");
    const { rows, errors } = parseCatalogCsv(csv);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({
      name: "Rose Lip Balm",
      slug: "rose-lip-balm",
      category: "cosmetics",
      priceKobo: 250_000,
      compareAtKobo: 300_000,
      sku: "TY-LIP-01",
      productType: "import_on_demand",
      variantName: "50g",
      stockQuantity: 12,
      weightGrams: 15,
      isFeatured: true,
      imageUrl: "/images/catalog/rose-lip-balm.jpg",
      imageAlt: "Rose lip balm",
      shortDescription: "Soft tinted balm",
      description: null,
    });
  });

  it("auto-generates a slug and handles accented names", () => {
    expect(slugifyCatalogName("Café Shea Butter — 250g")).toBe("cafe-shea-butter-250g");
    expect(parseCatalogCsv("name,category,price_ngn\nGlow Serum,skincare,1000\n").rows[0].slug).toBe(
      "glow-serum",
    );
  });

  it("reports header and row validation errors", () => {
    const missing = parseCatalogCsv("name,category\nSerum,skincare\n");
    expect(missing.errors).toEqual(['Missing required column "price_ngn".']);

    const invalid = parseCatalogCsv(
      [
        "name,category,price_ngn,slug,sku,compare_at_ngn,image_url,stock_quantity,product_type,status,is_featured",
        "Serum,skincare,10.999,bad slug,TY BAD,-1,ftp://example.com/a.jpg,1.5,subscription,paid,maybe",
        "Serum Two,skincare,0,same-slug,TY-1,900,,2,ready_stock,unknown,",
        "Serum Three,skincare,500,same-slug,TY-1,400,,0,ready_stock,active,",
      ].join("\n"),
    );
    expect(invalid.errors).toEqual(
      expect.arrayContaining([
        "Row 2: price_ngn must be a valid Naira amount (e.g. 12500 or 12,500.50).",
        'Row 2: slug must use lowercase letters, numbers and hyphens (max 80).',
        "Row 2: sku must use uppercase letters, numbers, dots, underscores or hyphens (max 64).",
        "Row 2: compare_at_ngn must be a valid Naira amount (e.g. 12500 or 12,500.50).",
        'Row 2: image_url must be an http(s) URL or a path starting with "/".',
        "Row 2: stock_quantity must be a whole number.",
        "Row 2: product_type must be ready_stock or import_on_demand.",
        "Row 2: status must be draft, active or archived.",
        "Row 2: is_featured must be true or false.",
        "Row 3: price_ngn must be greater than zero.",
        "Row 3: status must be draft, active or archived.",
        "Row 4: compare_at_ngn cannot be lower than price_ngn.",
        'Row 4: duplicate slug "same-slug" (already used in row 3).',
        'Row 4: duplicate SKU "TY-1" (already used in row 3).',
      ]),
    );
    expect(parseCatalogCsv("name,category,price_ngn\nSerum,skincare,\n").errors).toEqual([
      "Row 2: price_ngn is required.",
    ]);
  });

  it("rejects empty files, unknown columns, duplicate columns and unterminated quotes", () => {
    expect(parseCatalogCsv("").errors).toEqual(["The CSV file is empty."]);
    expect(parseCatalogCsv("name,category,price_ngn\n").errors).toEqual([
      "The CSV file has no product rows.",
    ]);
    expect(parseCatalogCsv("name,category,price_ngn,color\nA,skincare,100,red\n").errors).toEqual([
      'Unrecognized CSV column "color".',
    ]);
    expect(parseCatalogCsv("name,name,category,price_ngn\nA,A,skincare,100\n").errors).toEqual([
      'Duplicate CSV column for "name".',
    ]);
    expect(parseCsv('name,category\n"A,skincare\n')).toEqual({
      rows: [],
      error: "Unterminated quoted field starting on line 2.",
    });
  });

  it("ships a valid downloadable template header and example CSV", () => {
    const template = readFileSync("public/templates/product-import-template.csv", "utf8");
    expect(parseCatalogCsv(`${template}Example,skincare,100\n`).errors).toEqual([]);

    const example = readFileSync("public/templates/product-import-example.csv", "utf8");
    const parsed = parseCatalogCsv(example);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.map((row) => row.slug)).toEqual([
      "radiance-vitamin-c-serum",
      "cloud-musk-eau-de-parfum",
    ]);
    expect(parsed.rows[0]).toMatchObject({
      priceKobo: 1_850_000,
      compareAtKobo: 2_200_000,
      stockQuantity: 12,
      status: "active",
      isFeatured: true,
    });
    expect(parsed.rows[1]).toMatchObject({
      productType: "import_on_demand",
      status: "draft",
      sku: null,
    });
  });

  it("enforces the row limit and skips blank rows", () => {
    const header = "name,category,price_ngn";
    const rows = Array.from({ length: MAX_CATALOG_CSV_ROWS + 1 }, (_, i) => `Product ${i},skincare,100`);
    const result = parseCatalogCsv([header, "", ...rows, "  ,  ,  "].join("\n"));
    expect(result.errors[0]).toContain(`the limit is ${MAX_CATALOG_CSV_ROWS} products per import`);
  });
});
