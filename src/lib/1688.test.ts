import { describe, expect, it } from "vitest";
import {
  canonical1688OfferUrl,
  extract1688OfferId,
  isAllowedImportImageHost,
  normalizeTmapiItemDetail,
  slugify1688Title,
  TmapiNormalizeError,
} from "./1688";
import {
  calculateLandedNgn,
  formatNgnAmount,
  isNonNegativeDecimalString,
  isPositiveDecimalString,
  ngnToKobo,
  PricingInputError,
} from "./1688-pricing";

const FULL_SNAKE_FIXTURE = {
  code: 200,
  msg: "success",
  data: {
    title: "<b>Whitening</b> Body Lotion 250ml",
    description: "<p>Hydrating body lotion for daily use.</p>",
    shop_name: "Guangzhou Beauty Trading Co.",
    price: "12.50-18.80",
    priceRanges: [
      { beginAmount: 10, price: "11.00" },
      { beginAmount: 2, price: "12.50" },
    ],
    item_imgs: [
      { url: "//cbu01.alicdn.com/img/one.jpg" },
      { url: "https://cbu01.alicdn.com/img/two.jpg" },
      { url: "https://cbu01.alicdn.com/img/one.jpg" },
    ],
    sku_props: [
      {
        pid: "1",
        prop_name: "颜色",
        values: [
          { vid: "101", name: "象牙白" },
          { vid: "102", name: "自然色" },
        ],
      },
      {
        pid: "2",
        prop_name: "规格",
        values: [
          { vid: "201", name: "250ml" },
          { vid: "202", name: "500ml" },
        ],
      },
    ],
    sku_items: [
      {
        sku_id: "9001",
        prop_path: "1:101;2:201",
        price: "12.50",
        stock: 120,
        min_order: 2,
        weight: 250,
      },
      {
        sku_id: "9002",
        props_names: "自然色;500ml",
        price_range: [{ beginAmount: 1, price: "18.80" }],
        amount_on_sale: 0,
        weight_kg: 0.48,
      },
    ],
    weight: 250,
    min_order: 2,
  },
};

describe("1688 offer URL parsing", () => {
  it("extracts offer IDs from common 1688 URL shapes", () => {
    expect(extract1688OfferId("https://detail.1688.com/offer/123456789012.html")).toBe("123456789012");
    expect(extract1688OfferId("https://1688.com/offer/987654321098.html?spm=a26352")).toBe("987654321098");
    expect(extract1688OfferId("https://m.1688.com/offer/555666777888.html")).toBe("555666777888");
    expect(extract1688OfferId("1688.com/123456789012.html")).toBe("123456789012");
    expect(extract1688OfferId("https://detail.1688.com/page?offerId=112233445566")).toBe("112233445566");
    expect(extract1688OfferId("123456789012")).toBe("123456789012");
  });

  it("rejects non-1688 hosts and junk input", () => {
    expect(extract1688OfferId("https://evil-1688.com/offer/123456789012.html")).toBeNull();
    expect(extract1688OfferId("https://1688.com.evil.example/offer/123456789012.html")).toBeNull();
    expect(extract1688OfferId("https://detail.1688.com/offer/abc.html")).toBeNull();
    expect(extract1688OfferId("")).toBeNull();
    expect(extract1688OfferId("https://1688.com/offer/12345.html")).toBeNull();
  });

  it("builds canonical offer URLs", () => {
    expect(canonical1688OfferUrl("123456789012")).toBe(
      "https://detail.1688.com/offer/123456789012.html",
    );
  });

  it("suggests URL-safe slugs and falls back for Chinese-only titles", () => {
    expect(slugify1688Title("Vitamin C Brightening Serum 30ml!", "123")).toBe(
      "vitamin-c-brightening-serum-30ml",
    );
    expect(slugify1688Title("美白身体乳", "123456789012")).toBe("ty-123456789012");
  });
});

describe("TMAPI normalization", () => {
  it("normalizes snake_case item detail with SKU props, prices, MOQ, weights and images", () => {
    const preview = normalizeTmapiItemDetail(FULL_SNAKE_FIXTURE, {
      offerId: "123456789012",
      sourceUrl: canonical1688OfferUrl("123456789012"),
    });

    expect(preview.title).toBe("Whitening Body Lotion 250ml");
    expect(preview.description).toBe("Hydrating body lotion for daily use.");
    expect(preview.storeName).toBe("Guangzhou Beauty Trading Co.");
    expect(preview.images).toEqual([
      { url: "https://cbu01.alicdn.com/img/one.jpg" },
      { url: "https://cbu01.alicdn.com/img/two.jpg" },
    ]);
    expect(preview.warnings).toEqual([]);
    expect(preview.variants).toHaveLength(2);

    expect(preview.variants[0]).toMatchObject({
      key: "9001",
      label: "颜色: 象牙白 / 规格: 250ml",
      sku_chinese_label: "颜色: 象牙白 / 规格: 250ml",
      sku_id_1688: "9001",
      cost_cny: "12.50",
      domestic_cny: "0.00",
      weight_kg: "0.25",
      moq: 2,
      in_stock: true,
    });

    expect(preview.variants[1]).toMatchObject({
      key: "9002",
      label: "自然色;500ml",
      sku_chinese_label: "自然色;500ml",
      cost_cny: "18.80",
      weight_kg: "0.48",
      moq: 2,
      in_stock: false,
    });
  });

  it("normalizes camelCase payloads and nested item wrappers", () => {
    const preview = normalizeTmapiItemDetail(
      {
        code: 0,
        data: {
          item: {
            subject: "Camel Case Cream",
            shopInfo: { shopName: "Camel Store" },
            imageList: ["https://cbu01.alicdn.com/a.jpg"],
            priceRange: [{ startAmount: 1, price: "9.90" }],
            skuProps: [
              {
                propName: "Color",
                values: [{ name: "Pink" }],
              },
            ],
            skuItems: [
              {
                skuId: 77,
                propsNames: "Pink",
                price: "10.00",
                quantity: 5,
                weightG: 120,
              },
            ],
            minOrderQuantity: 3,
            weight: 120,
          },
        },
      },
      { offerId: "222333444555" },
    );

    expect(preview.title).toBe("Camel Case Cream");
    expect(preview.storeName).toBe("Camel Store");
    expect(preview.sourceUrl).toBe("https://detail.1688.com/offer/222333444555.html");
    expect(preview.variants).toEqual([
      {
        key: "77",
        label: "Pink",
        sku_chinese_label: "Pink",
        sku_id_1688: "77",
        cost_cny: "10.00",
        domestic_cny: "0.00",
        weight_kg: "0.12",
        moq: 3,
        in_stock: true,
      },
    ]);
  });

  it("creates a single default variant when no SKU breakdown is returned", () => {
    const preview = normalizeTmapiItemDetail(
      {
        data: {
          title: "Simple Item",
          price: 15,
          weight: 30,
          moq: 2,
          item_imgs: [],
        },
      },
      { offerId: "333444555666" },
    );
    expect(preview.variants).toHaveLength(1);
    expect(preview.variants[0]).toMatchObject({
      key: "default",
      label: "Simple Item",
      sku_chinese_label: "Simple Item",
      cost_cny: "15.00",
      weight_kg: "0.03",
      moq: 2,
    });
    expect(preview.warnings.join(" ")).toMatch(/no SKU breakdown/i);
    expect(preview.warnings.join(" ")).toMatch(/product images/i);
    expect(preview.warnings.join(" ")).toMatch(/supplier store name/i);
  });

  it("flags missing weight and does not fabricate a weight", () => {
    const preview = normalizeTmapiItemDetail(
      { data: { title: "No Weight Item", price: "8.00" } },
      { offerId: "444555666777" },
    );
    expect(preview.variants[0].weight_kg).toBe("0");
    expect(preview.warnings.join(" ")).toMatch(/weight was not supplied/i);
  });

  it("throws when TMAPI returns an error payload without data", () => {
    expect(() =>
      normalizeTmapiItemDetail(
        { code: 401, msg: "Invalid apikey" },
        { offerId: "555666777888" },
      ),
    ).toThrow(TmapiNormalizeError);
    expect(() =>
      normalizeTmapiItemDetail(
        { code: 401, msg: "Invalid apikey" },
        { offerId: "555666777888" },
      ),
    ).toThrow(/Invalid apikey/);
  });

  it("throws when no CNY price can be found", () => {
    expect(() =>
      normalizeTmapiItemDetail(
        { data: { title: "Unpriced Item", item_imgs: [] } },
        { offerId: "666777888999" },
      ),
    ).toThrow(/CNY price/);
  });
});

describe("1688 landed-cost pricing", () => {
  it("computes the landed NGN price and rounds to the nearest 100", () => {
    const result = calculateLandedNgn({
      costCny: "100.50",
      domesticCny: "4.50",
      weightKg: "0.5",
      fxRateCnyToNgn: "2200",
      freightPerKgNgn: "18000",
      marginMultiplier: "1.35",
    });
    // (105 * 2200 + 0.5 * 18000) * 1.35 = (231000 + 9000) * 1.35 = 324000
    expect(result.ngnRounded).toBe("324000.00");
    expect(result.rawNgn).toBe("324000.00");
    expect(result.weightGrams).toBe(500);
  });

  it("rounds half-up to the nearest 100 NGN without float drift", () => {
    const result = calculateLandedNgn({
      costCny: "10.10",
      domesticCny: "0",
      weightKg: "0",
      fxRateCnyToNgn: "1000",
      freightPerKgNgn: "0",
      marginMultiplier: "1.00",
    });
    expect(result.rawNgn).toBe("10100.00");
    expect(result.ngnRounded).toBe("10100.00");

    const rounded = calculateLandedNgn({
      costCny: "0.1",
      domesticCny: "0",
      weightKg: "0",
      fxRateCnyToNgn: "1050",
      freightPerKgNgn: "0",
      marginMultiplier: "1.00",
    });
    // 105 -> nearest 100 is 100
    expect(rounded.ngnRounded).toBe("100.00");
  });

  it("rejects invalid pricing inputs", () => {
    expect(() =>
      calculateLandedNgn({
        costCny: "10",
        weightKg: "0.2",
        fxRateCnyToNgn: "0",
        freightPerKgNgn: "1000",
        marginMultiplier: "1.2",
      }),
    ).toThrow(PricingInputError);
    expect(() =>
      calculateLandedNgn({
        costCny: "10",
        weightKg: "0.2",
        fxRateCnyToNgn: "1500",
        freightPerKgNgn: "1000",
        marginMultiplier: "0",
      }),
    ).toThrow(/margin/i);
    expect(() =>
      calculateLandedNgn({
        costCny: "-1",
        weightKg: "0.2",
        fxRateCnyToNgn: "1500",
        freightPerKgNgn: "1000",
        marginMultiplier: "1.2",
      }),
    ).toThrow();
  });

  it("converts NGN to integer kobo and formats amounts", () => {
    expect(ngnToKobo("324000.00")).toBe(BigInt(32_400_000));
    expect(ngnToKobo("123.45")).toBe(BigInt(12_345));
    expect(formatNgnAmount("1234.50")).toContain("1,234.50");
  });

  it("validates decimal strings using Decimal semantics", () => {
    expect(isPositiveDecimalString("1.25", MONEY_PATTERN)).toBe(true);
    expect(isPositiveDecimalString("0", MONEY_PATTERN)).toBe(false);
    expect(isNonNegativeDecimalString("0.00", MONEY_PATTERN)).toBe(true);
    expect(isNonNegativeDecimalString("12.345", MONEY_PATTERN)).toBe(false);
    expect(isPositiveDecimalString("1e3", MONEY_PATTERN)).toBe(false);
    expect(isPositiveDecimalString("NaN", MONEY_PATTERN)).toBe(false);
  });
});

const MONEY_PATTERN = /^\d{1,8}(?:\.\d{1,2})?$/;

describe("approved import image hosts", () => {
  it("accepts AliCDN/1688 suffixes and explicit extras only", () => {
    expect(isAllowedImportImageHost("cbu01.alicdn.com")).toBe(true);
    expect(isAllowedImportImageHost("alicdn.com")).toBe(true);
    expect(isAllowedImportImageHost("img.1688.com")).toBe(true);
    expect(isAllowedImportImageHost("evil-alicdn.com")).toBe(false);
    expect(isAllowedImportImageHost("alicdn.com.evil.example")).toBe(false);
    expect(isAllowedImportImageHost("127.0.0.1")).toBe(false);
    expect(isAllowedImportImageHost("127.0.0.1", ["127.0.0.1"])).toBe(true);
  });
});
