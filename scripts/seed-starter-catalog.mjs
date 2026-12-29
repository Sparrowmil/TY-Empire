import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvFile(filePath) {
  const env = {};
  let contents = "";
  try {
    contents = fs.readFileSync(filePath, "utf8");
  } catch {
    return env;
  }
  for (const line of contents.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    env[trimmed.slice(0, separator)] = trimmed.slice(separator + 1);
  }
  return env;
}

const fileEnv = loadEnvFile(path.join(process.cwd(), ".env.local"));
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  fileEnv.NEXT_PUBLIC_SUPABASE_URL ??
  "http://127.0.0.1:54321";
const serviceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? fileEnv.SUPABASE_SERVICE_ROLE_KEY;

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(supabaseUrl)) {
  console.error(
    `Refusing to seed the starter catalogue against non-local Supabase URL: ${supabaseUrl}`,
  );
  process.exit(1);
}

if (!serviceRoleKey) {
  console.error(
    "Missing SUPABASE_SERVICE_ROLE_KEY. Run `npx supabase status -o env` and add it to .env.local.",
  );
  process.exit(1);
}

const service = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const STARTER_PRODUCTS = [
  {
    slug: "radiance-vitamin-c-serum",
    name: "Radiance Vitamin C Serum",
    categorySlug: "skincare",
    brand: "TY Empire",
    productType: "ready_stock",
    status: "active",
    isFeatured: true,
    shortDescription:
      "A silky daily brightening serum with vitamin C and hyaluronic acid for a fresh, luminous complexion.",
    description:
      "A lightweight everyday serum formulated with vitamin C and hyaluronic acid to help hydrate and brighten the look of dull skin. Apply 2-3 drops to cleansed skin morning and evening before moisturiser. Suitable for daily use; discontinue if irritation occurs.",
    variantName: "30ml",
    sku: "TY-STARTER-SERUM-30",
    priceKobo: 1_850_000,
    compareAtKobo: 2_200_000,
    weightGrams: 120,
    stockQuantity: 24,
    imageUrl: "/images/catalog/radiance-serum.jpg",
    imageAlt: "Radiance Vitamin C Serum in an amber dropper bottle",
  },
  {
    slug: "whipped-shea-body-butter",
    name: "Whipped Shea Body Butter",
    categorySlug: "skincare",
    brand: "TY Empire",
    productType: "ready_stock",
    status: "active",
    isFeatured: true,
    shortDescription:
      "Rich, whipped shea butter that melts into skin for lasting comfort and a soft natural glow.",
    description:
      "A cushiony, whipped shea body butter for dry skin on the body, elbows, knees and heels. Massage a small amount into clean skin after bathing to seal in moisture. Store in a cool, dry place away from direct sunlight.",
    variantName: "250g",
    sku: "TY-STARTER-BUTTER-250",
    priceKobo: 1_200_000,
    compareAtKobo: null,
    weightGrams: 300,
    stockQuantity: 32,
    imageUrl: "/images/catalog/shea-body-butter.jpg",
    imageAlt: "Whipped Shea Body Butter in a frosted glass jar",
  },
  {
    slug: "rose-dew-hydrating-toner",
    name: "Rose Dew Hydrating Toner",
    categorySlug: "skincare",
    brand: "TY Empire",
    productType: "ready_stock",
    status: "active",
    isFeatured: false,
    shortDescription:
      "A gentle rose-infused toner that refreshes and preps skin for serum and moisturiser.",
    description:
      "A refreshing toner with rose extract and glycerin to help soften and hydrate skin after cleansing. Sweep over the face with a cotton pad or press in with clean hands, morning and evening. Follow with your favourite serum and moisturiser.",
    variantName: "150ml",
    sku: "TY-STARTER-TONER-150",
    priceKobo: 950_000,
    compareAtKobo: null,
    weightGrams: 200,
    stockQuantity: 28,
    imageUrl: "/images/catalog/rose-dew-toner.jpg",
    imageAlt: "Rose Dew Hydrating Toner in a clear glass bottle with rose petals",
  },
  {
    slug: "silk-repair-hair-growth-oil",
    name: "Silk Repair Hair Growth Oil",
    categorySlug: "haircare",
    brand: "TY Empire",
    productType: "ready_stock",
    status: "active",
    isFeatured: true,
    shortDescription:
      "A lightweight botanical scalp and hair oil for softer lengths and a healthy-looking scalp.",
    description:
      "A nourishing blend of botanical oils to condition the scalp and add shine to dry, brittle hair. Massage a few drops into the scalp and through the ends 2-3 times weekly. For external use only; avoid contact with eyes.",
    variantName: "100ml",
    sku: "TY-STARTER-HAIROIL-100",
    priceKobo: 1_400_000,
    compareAtKobo: null,
    weightGrams: 150,
    stockQuantity: 20,
    imageUrl: "/images/catalog/hair-growth-oil.jpg",
    imageAlt: "Silk Repair Hair Growth Oil in an amber dropper bottle with rosemary",
  },
  {
    slug: "botanical-strength-shampoo",
    name: "Botanical Strength Shampoo",
    categorySlug: "haircare",
    brand: "TY Empire",
    productType: "ready_stock",
    status: "active",
    isFeatured: false,
    shortDescription:
      "A gentle botanical cleanser that lifts product build-up while leaving hair soft and manageable.",
    description:
      "A sulphate-free shampoo with botanical extracts to gently cleanse the scalp without stripping hair. Massage into wet hair, lather, and rinse thoroughly. Repeat if needed and follow with conditioner. Suitable for relaxed and natural hair.",
    variantName: "300ml",
    sku: "TY-STARTER-SHAMPOO-300",
    priceKobo: 1_150_000,
    compareAtKobo: null,
    weightGrams: 350,
    stockQuantity: 26,
    imageUrl: "/images/catalog/botanical-shampoo.jpg",
    imageAlt: "Botanical Strength Shampoo in a forest-green pump bottle",
  },
  {
    slug: "velvet-matte-lip-color",
    name: "Velvet Matte Lip Color",
    categorySlug: "cosmetics",
    brand: "TY Empire",
    productType: "ready_stock",
    status: "active",
    isFeatured: false,
    shortDescription:
      "A creamy, long-wearing matte lipstick in a rich rose-berry shade.",
    description:
      "A smooth, full-coverage matte lipstick in a flattering rose-berry hue. Glide onto clean lips straight from the bullet or use a lip brush for a precise finish. For best wear, line lips first and blot gently after application.",
    variantName: "Rosewood",
    sku: "TY-STARTER-LIP-ROSE",
    priceKobo: 750_000,
    compareAtKobo: null,
    weightGrams: 40,
    stockQuantity: 40,
    imageUrl: "/images/catalog/velvet-lip-color.jpg",
    imageAlt: "Velvet Matte Lip Color lipstick in a gold tube with a berry swatch",
  },
  {
    slug: "midnight-oud-eau-de-parfum",
    name: "Midnight Oud Eau de Parfum",
    categorySlug: "fragrances",
    brand: "TY Empire",
    productType: "import_on_demand",
    status: "active",
    isFeatured: true,
    shortDescription:
      "A warm evening fragrance with oud, amber and soft spice. Sourced to order from an approved supplier.",
    description:
      "An evening eau de parfum featuring oud, amber and warm spice notes for a confident, lasting trail. This item is imported to order: place your order and our sourcing team will confirm availability and delivery timing before dispatch. Spray onto pulse points; avoid broken skin.",
    variantName: "50ml",
    sku: "TY-STARTER-OUD-50",
    priceKobo: 2_800_000,
    compareAtKobo: null,
    weightGrams: 350,
    stockQuantity: 0,
    imageUrl: "/images/catalog/midnight-oud.jpg",
    imageAlt: "Midnight Oud Eau de Parfum in a dark glass bottle with a gold cap",
  },
  {
    slug: "satin-heatless-curl-set",
    name: "Satin Heatless Curl Set",
    categorySlug: "accessories",
    brand: "TY Empire",
    productType: "ready_stock",
    status: "active",
    isFeatured: false,
    shortDescription:
      "A champagne satin curling rod and matching scrunchies for soft, heat-free waves overnight.",
    description:
      "Create bouncy, heat-free waves by wrapping damp or dry hair around the satin rod before bed and securing with the matching scrunchies. The smooth satin helps reduce friction and creasing while you sleep. Hand wash cold and air dry.",
    variantName: "Champagne",
    sku: "TY-STARTER-CURL-ROD",
    priceKobo: 850_000,
    compareAtKobo: null,
    weightGrams: 180,
    stockQuantity: 18,
    imageUrl: "/images/catalog/heatless-curl-set.jpg",
    imageAlt: "Satin Heatless Curl Set in champagne with matching scrunchies",
  },
];

async function seedProduct(product, categoryId) {
  const { data: existing, error: existingError } = await service
    .from("products")
    .select("id")
    .eq("slug", product.slug)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) return "skipped";

  const imageDiskPath = path.join(
    process.cwd(),
    "public",
    product.imageUrl.replace(/^\//, ""),
  );
  if (!fs.existsSync(imageDiskPath)) {
    throw new Error(`Missing local product image: public${product.imageUrl}`);
  }

  const { data: created, error: productError } = await service
    .from("products")
    .insert({
      category_id: categoryId,
      name: product.name,
      slug: product.slug,
      brand: product.brand,
      sku: product.sku,
      short_description: product.shortDescription,
      description: product.description,
      product_type: product.productType,
      status: product.status,
      currency_code: "NGN",
      is_featured: product.isFeatured,
      estimated_lead_days_min: product.productType === "import_on_demand" ? 10 : null,
      estimated_lead_days_max: product.productType === "import_on_demand" ? 21 : null,
    })
    .select("id")
    .single();
  if (productError || !created) {
    throw productError ?? new Error(`Could not create product ${product.slug}`);
  }

  const cleanup = async () => {
    await service.from("products").delete().eq("id", created.id);
  };

  const { data: variant, error: variantError } = await service
    .from("product_variants")
    .insert({
      product_id: created.id,
      sku: product.sku,
      name: product.variantName,
      unit_price_kobo: product.priceKobo,
      compare_at_price_kobo: product.compareAtKobo,
      weight_grams: product.weightGrams,
      is_active: true,
    })
    .select("id")
    .single();
  if (variantError || !variant) {
    await cleanup();
    throw variantError ?? new Error(`Could not create variant for ${product.slug}`);
  }

  const { error: imageError } = await service.from("product_images").insert({
    product_id: created.id,
    url: product.imageUrl,
    alt_text: product.imageAlt,
    is_primary: true,
    sort_order: 0,
  });
  if (imageError) {
    await cleanup();
    throw imageError;
  }

  if (product.stockQuantity > 0) {
    const { error: stockError } = await service.from("inventory_movements").insert({
      variant_id: variant.id,
      movement_type: "receipt",
      quantity_delta: product.stockQuantity,
      reserved_delta: 0,
      reference_type: "starter_catalogue_seed",
      reference_id: created.id,
      note: "Local starter catalogue opening stock.",
      created_by: null,
    });
    if (stockError) {
      await cleanup();
      throw stockError;
    }
  }

  return "inserted";
}

async function main() {
  const { data: categories, error: categoryError } = await service
    .from("categories")
    .select("id, slug");
  if (categoryError) throw categoryError;
  const categoryBySlug = new Map((categories ?? []).map((category) => [category.slug, category.id]));

  const missingCategories = [
    ...new Set(
      STARTER_PRODUCTS.map((product) => product.categorySlug).filter(
        (slug) => !categoryBySlug.has(slug),
      ),
    ),
  ];
  if (missingCategories.length > 0) {
    throw new Error(
      `Missing categories in local database: ${missingCategories.join(", ")}. Run local migrations first.`,
    );
  }

  let inserted = 0;
  let skipped = 0;
  for (const product of STARTER_PRODUCTS) {
    const result = await seedProduct(product, categoryBySlug.get(product.categorySlug));
    if (result === "inserted") inserted += 1;
    else skipped += 1;
    console.log(`  ${result === "inserted" ? "created" : "exists "}  ${product.name}`);
  }
  console.log(
    `Starter catalogue ready on ${supabaseUrl}: ${inserted} created, ${skipped} already existed.`,
  );
}

main().catch((error) => {
  console.error("Starter catalogue seed failed:", error.message ?? error);
  process.exit(1);
});
