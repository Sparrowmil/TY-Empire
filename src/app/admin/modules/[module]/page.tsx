import Link from "next/link";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import {
  adjustInventoryAction,
  createCategoryAction,
  createProductAction,
  createShipmentAction,
  createSupplierAction,
  createWarehouseAction,
  importProductsCsvAction,
  updateBusinessContactAction,
  updateCategoryAction,
} from "@/app/admin/modules/actions";
import {
  AdminCard,
  AdminField,
  AdminModuleHeader,
  AdminNotice,
  AdminTable,
  StatusPill,
  adminButtonClass,
  adminGhostButtonClass,
  adminInputClass,
  formatDateTime,
  statusTone,
} from "@/components/admin/admin-ui";
import { AdminShell } from "@/components/layout/admin-shell";
import { formatNgn } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

export const instant = false;

const MODULE_META: Record<string, { title: string; description: string }> = {
  orders: {
    title: "Orders",
    description:
      "Unified ready-stock, import-on-demand and hybrid orders with payment status, fulfilment milestones and customer delivery details.",
  },
  products: {
    title: "Products",
    description:
      "Catalogue records, product types, gallery media, variants, pricing and public publishing controls.",
  },
  categories: {
    title: "Categories",
    description:
      "Storefront departments used across the homepage category strip, navigation and catalogue filters.",
  },
  inventory: {
    title: "Inventory",
    description:
      "TY-held stock balances, reservations, reorder thresholds and append-only inventory movement history.",
  },
  customers: {
    title: "Customers",
    description:
      "Registered customer profiles, account status, contact details, roles and order history.",
  },
  "import-requests": {
    title: "Import Requests",
    description:
      "Import-for-Me sourcing briefs submitted by customers, from initial review through quotation and delivery.",
  },
  quotations: {
    title: "Quotations",
    description:
      "Customer-facing landed-cost quotations with versioning, expiry, deposit terms and acceptance tracking.",
  },
  procurement: {
    title: "Procurement",
    description:
      "Supplier ordering and fulfilment preparation for accepted import quotations and ready-stock purchase orders.",
  },
  suppliers: {
    title: "Suppliers",
    description:
      "Confidential supplier directory, marketplace references, lead times and internal sourcing notes.",
  },
  shipments: {
    title: "Shipments",
    description:
      "International dispatch, customs clearance, arrival in Nigeria and local delivery tracking with customer-visible events.",
  },
  warehouses: {
    title: "Warehouses",
    description:
      "TY-held warehouse reference records used to indicate where ready-stock inventory is physically stored.",
  },
  "delivery-returns": {
    title: "Delivery & Returns",
    description:
      "Delivery methods, return policies and after-sales handling across active markets.",
  },
  promotions: {
    title: "Promotions",
    description: "Storefront merchandising controls for featured products and seasonal edits.",
  },
  campaigns: {
    title: "Advertising & Campaigns",
    description: "Campaign planning for storefront merchandising and product launches.",
  },
  analytics: {
    title: "Analytics & Reports",
    description:
      "Live operational reporting based on order, sourcing request, inventory and payment records.",
  },
  finance: {
    title: "Finance",
    description:
      "Payment records, settlement currencies and reconciliation references. Payment status is only changed by server-side verification, never from this screen.",
  },
  refunds: {
    title: "Refunds",
    description:
      "Requested, approved and processed refunds linked to verified payments and orders.",
  },
  settings: {
    title: "Settings",
    description:
      "Configurable business identity, contact details, policy parameters and operational thresholds.",
  },
  "audit-logs": {
    title: "Audit Logs",
    description:
      "Append-only audit trail of sensitive operational actions across quotes, payments, roles and catalogue data.",
  },
  markets: {
    title: "Markets",
    description: "Configure currencies, payment providers, shipping and readiness per market.",
  },
  "sourcing-hub": {
    title: "Global Supplier Hub",
    description:
      "Central sourcing workspace for international marketplaces. Product import requests are managed through Import-for-Me.",
  },
  "1688-sourcing": {
    title: "1688 Sourcing",
    description:
      "Sourcing workflow view for 1688 product requests. Customer briefs and supplier research are tracked as import requests.",
  },
  "alibaba-sourcing": {
    title: "Alibaba Sourcing",
    description:
      "Sourcing workflow view for Alibaba.com product requests. Customer briefs and supplier research are tracked as import requests.",
  },
  "product-import-centre": {
    title: "Product Import Centre",
    description:
      "Import-on-demand catalogue listings and sourcing requests ready to convert into products.",
  },
};

function textField(value: Json | undefined): string {
  return typeof value === "string" ? value : "";
}

export default async function AdminModulePage({
  params,
  searchParams,
}: {
  params: Promise<{ module: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { module } = await params;
  const { notice, error } = await searchParams;
  const meta = MODULE_META[module];
  if (!meta) notFound();

  await io();
  const supabase = await createClient();

  const body = await (async () => {
    switch (module) {
      case "products": {
        const [{ data: products }, { data: categories }, { data: variants }] = await Promise.all([
          supabase
            .from("products")
            .select("id, name, slug, sku, brand, status, product_type, is_featured, category_id, created_at")
            .order("created_at", { ascending: false })
            .limit(200),
          supabase.from("categories").select("id, name").order("sort_order").order("name"),
          supabase.from("product_variants").select("id, product_id, sku, unit_price_kobo, is_active").limit(1000),
        ]);
        const categoryMap = new Map((categories ?? []).map((c) => [c.id, c.name]));
        const variantCounts = new Map<string, { total: number; active: number }>();
        for (const variant of variants ?? []) {
          const current = variantCounts.get(variant.product_id) ?? { total: 0, active: 0 };
          current.total += 1;
          if (variant.is_active) current.active += 1;
          variantCounts.set(variant.product_id, current);
        }
        return (
          <div className="space-y-5">
            <details className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
              <summary className="cursor-pointer text-sm font-semibold text-goldlight">
                Bulk Import Products (CSV)
              </summary>
              <div className="mt-5 space-y-4">
                <p className="text-xs leading-6 text-pure/60">
                  Upload up to 200 products in one CSV. Required columns:{" "}
                  <code className="text-pure/80">name</code>,{" "}
                  <code className="text-pure/80">category</code> (name or slug) and{" "}
                  <code className="text-pure/80">price_ngn</code>. Optional columns cover slug, brand,
                  product_type, status, variant_name, sku, compare_at_ngn, stock_quantity, weight_grams,
                  image_url, image_alt, short_description, description and is_featured. Rows default to
                  draft; set status to active to publish immediately. Existing product slugs or SKUs are
                  skipped instead of duplicated.
                </p>
                <div className="flex flex-wrap gap-4 text-xs font-semibold">
                  <a
                    href="/templates/product-import-template.csv"
                    download
                    className="text-goldlight underline"
                  >
                    Download CSV template
                  </a>
                  <a
                    href="/templates/product-import-example.csv"
                    download
                    className="text-goldlight underline"
                  >
                    Download example CSV
                  </a>
                </div>
                <form action={importProductsCsvAction} className="grid gap-4 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <AdminField label="CSV File" hint="Maximum 512 KB, .csv only.">
                      <input
                        type="file"
                        name="csvFile"
                        accept=".csv,text/csv"
                        required
                        className={adminInputClass}
                      />
                    </AdminField>
                  </div>
                  <div className="flex items-end">
                    <button type="submit" className={adminButtonClass}>
                      Import CSV
                    </button>
                  </div>
                </form>
              </div>
            </details>
            <details className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
              <summary className="cursor-pointer text-sm font-semibold text-goldlight">
                Add Product
              </summary>
              <form action={createProductAction} className="mt-5 grid gap-4 md:grid-cols-3">
                <AdminField label="Product Name">
                  <input name="name" required className={adminInputClass} placeholder="e.g. Shea Butter Body Cream" />
                </AdminField>
                <AdminField label="Slug (optional)">
                  <input name="slug" className={adminInputClass} placeholder="auto-generated from name" />
                </AdminField>
                <AdminField label="Brand">
                  <input name="brand" className={adminInputClass} />
                </AdminField>
                <AdminField label="Category">
                  <select name="categoryId" required className={adminInputClass} defaultValue="">
                    <option value="" disabled>
                      Select category
                    </option>
                    {(categories ?? []).map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </AdminField>
                <AdminField label="Product Type">
                  <select name="productType" className={adminInputClass} defaultValue="ready_stock">
                    <option value="ready_stock">Ready Stock</option>
                    <option value="import_on_demand">Import on Demand</option>
                  </select>
                </AdminField>
                <AdminField label="Status">
                  <select name="status" className={adminInputClass} defaultValue="draft">
                    <option value="draft">Draft</option>
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </select>
                </AdminField>
                <AdminField label="Variant Name">
                  <input name="variantName" className={adminInputClass} defaultValue="Default" />
                </AdminField>
                <AdminField label="SKU (optional)">
                  <input name="sku" className={adminInputClass} placeholder="Auto-generated if blank" />
                </AdminField>
                <AdminField label="Price (NGN)">
                  <input name="priceNaira" required inputMode="decimal" className={adminInputClass} placeholder="15000" />
                </AdminField>
                <AdminField label="Compare-at Price (NGN)">
                  <input name="compareAtNaira" inputMode="decimal" className={adminInputClass} placeholder="Optional" />
                </AdminField>
                <AdminField label="Opening Stock" hint="Creates an inventory receipt movement.">
                  <input name="stockQuantity" inputMode="numeric" className={adminInputClass} placeholder="0" />
                </AdminField>
                <AdminField label="Image URL (optional)">
                  <input name="imageUrl" className={adminInputClass} placeholder="https://... or /uploads/..." />
                </AdminField>
                <div className="md:col-span-3">
                  <AdminField label="Short Description">
                    <input name="shortDescription" className={adminInputClass} />
                  </AdminField>
                </div>
                <div className="md:col-span-3">
                  <AdminField label="Description">
                    <textarea name="description" rows={3} className={adminInputClass} />
                  </AdminField>
                </div>
                <label className="flex items-center gap-2 text-xs text-pure/70">
                  <input type="checkbox" name="isFeatured" className="h-4 w-4 accent-goldlight" />
                  Feature on storefront
                </label>
                <div className="md:col-span-3">
                  <button type="submit" className={adminButtonClass}>
                    Create Product
                  </button>
                </div>
              </form>
            </details>
            <AdminCard>
              <AdminTable
                headers={["Product", "Category", "Type", "Status", "Featured", "Variants", "Actions"]}
              >
                {(products ?? []).map((product) => {
                  const counts = variantCounts.get(product.id) ?? { total: 0, active: 0 };
                  return (
                    <tr key={product.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-pure">{product.name}</p>
                        <p className="text-[11px] text-pure/45">{product.slug}</p>
                      </td>
                      <td className="px-4 py-3 text-pure/70">
                        {categoryMap.get(product.category_id) ?? "—"}
                      </td>
                      <td className="px-4 py-3 capitalize text-pure/70">
                        {product.product_type.replaceAll("_", " ")}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={product.status} tone={statusTone(product.status)} />
                      </td>
                      <td className="px-4 py-3 text-pure/70">{product.is_featured ? "Yes" : "No"}</td>
                      <td className="px-4 py-3 text-pure/70">
                        {counts.active}/{counts.total} active
                      </td>
                      <td className="px-4 py-3">
                        <Link href={`/admin/modules/products/${product.id}`} className="text-goldlight underline">
                          Manage
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "categories": {
        const { data: categories } = await supabase
          .from("categories")
          .select("id, name, slug, description, image_url, sort_order, is_active, created_at")
          .order("sort_order")
          .order("name");
        return (
          <div className="space-y-5">
            <AdminCard title="Add Category" description="New categories are visible on the storefront when active.">
              <form action={createCategoryAction} className="grid gap-4 md:grid-cols-3">
                <AdminField label="Name">
                  <input name="name" required className={adminInputClass} />
                </AdminField>
                <AdminField label="Slug (optional)">
                  <input name="slug" className={adminInputClass} />
                </AdminField>
                <AdminField label="Sort Order">
                  <input name="sortOrder" inputMode="numeric" defaultValue="0" className={adminInputClass} />
                </AdminField>
                <AdminField label="Image URL (optional)">
                  <input name="imageUrl" className={adminInputClass} />
                </AdminField>
                <div className="md:col-span-2">
                  <AdminField label="Description">
                    <input name="description" className={adminInputClass} />
                  </AdminField>
                </div>
                <label className="flex items-center gap-2 text-xs text-pure/70">
                  <input type="checkbox" name="isActive" defaultChecked className="h-4 w-4 accent-goldlight" />
                  Active
                </label>
                <div>
                  <button type="submit" className={adminButtonClass}>
                    Create Category
                  </button>
                </div>
              </form>
            </AdminCard>
            <AdminCard title={`Categories (${categories?.length ?? 0})`}>
              <div className="space-y-3">
                {(categories ?? []).map((category) => (
                  <details key={category.id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-pure">
                        {category.name}
                        <span className="ml-2 font-normal text-pure/45">/{category.slug}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-pure/40">Order {category.sort_order}</span>
                        <StatusPill status={category.is_active ? "active" : "inactive"} tone={category.is_active ? "green" : "neutral"} />
                      </span>
                    </summary>
                    <form action={updateCategoryAction} className="mt-4 grid gap-3 md:grid-cols-3">
                      <input type="hidden" name="categoryId" value={category.id} />
                      <AdminField label="Name">
                        <input name="name" required defaultValue={category.name} className={adminInputClass} />
                      </AdminField>
                      <AdminField label="Slug">
                        <input name="slug" required defaultValue={category.slug} className={adminInputClass} />
                      </AdminField>
                      <AdminField label="Sort Order">
                        <input name="sortOrder" inputMode="numeric" defaultValue={category.sort_order} className={adminInputClass} />
                      </AdminField>
                      <AdminField label="Image URL">
                        <input name="imageUrl" defaultValue={category.image_url ?? ""} className={adminInputClass} />
                      </AdminField>
                      <div className="md:col-span-2">
                        <AdminField label="Description">
                          <input name="description" defaultValue={category.description ?? ""} className={adminInputClass} />
                        </AdminField>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-pure/70">
                        <input type="checkbox" name="isActive" defaultChecked={category.is_active} className="h-4 w-4 accent-goldlight" />
                        Active
                      </label>
                      <div>
                        <button type="submit" className={adminButtonClass}>
                          Save Category
                        </button>
                      </div>
                    </form>
                  </details>
                ))}
                {(categories ?? []).length === 0 ? (
                  <p className="py-6 text-center text-xs text-pure/45">No categories yet.</p>
                ) : null}
              </div>
            </AdminCard>
          </div>
        );
      }

      case "inventory": {
        const [{ data: inventory }, { data: movements }, { data: variants }, { data: products }] =
          await Promise.all([
            supabase
              .from("inventory")
              .select("variant_id, quantity_on_hand, reserved_quantity, available_quantity, reorder_point, updated_at")
              .order("updated_at", { ascending: false })
              .limit(300),
            supabase
              .from("inventory_movements")
              .select("id, variant_id, movement_type, quantity_delta, note, reference_type, created_at")
              .order("created_at", { ascending: false })
              .limit(60),
            supabase.from("product_variants").select("id, name, sku, product_id, is_active").limit(1000),
            supabase.from("products").select("id, name, product_type").limit(500),
          ]);
        const variantMap = new Map((variants ?? []).map((v) => [v.id, v]));
        const productMap = new Map((products ?? []).map((p) => [p.id, p]));
        const labelFor = (variantId: string) => {
          const variant = variantMap.get(variantId);
          if (!variant) return "Unknown variant";
          const product = productMap.get(variant.product_id);
          return `${product?.name ?? "Product"} · ${variant.name} (${variant.sku})`;
        };
        return (
          <div className="space-y-5">
            <AdminCard
              title="Stock Balances"
              description="Adjustments append inventory movements and update balances through database triggers. Reserved units cannot be removed."
            >
              <AdminTable
                headers={["Variant", "On Hand", "Reserved", "Available", "Reorder Point", "Last Updated"]}
                minWidthClass="min-w-[780px]"
              >
                {(inventory ?? []).map((row) => {
                  const variant = variantMap.get(row.variant_id);
                  const product = variant ? productMap.get(variant.product_id) : undefined;
                  return (
                    <tr key={row.variant_id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-pure">{product?.name ?? "Product"}</p>
                        <p className="text-[11px] text-pure/45">
                          {variant?.name ?? "—"} · {variant?.sku ?? "—"}
                          {product ? ` · ${product.product_type.replaceAll("_", " ")}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-pure/80">{row.quantity_on_hand}</td>
                      <td className="px-4 py-3 text-pure/80">{row.reserved_quantity}</td>
                      <td className="px-4 py-3 font-semibold text-pure">{row.available_quantity}</td>
                      <td className="px-4 py-3 text-pure/60">{row.reorder_point}</td>
                      <td className="px-4 py-3 text-pure/50">{formatDateTime(row.updated_at)}</td>
                    </tr>
                  );
                })}
              </AdminTable>
            </AdminCard>
            <AdminCard title="Adjust Stock" description="Receipts increase stock; damage must be negative.">
              <form action={adjustInventoryAction} className="grid gap-4 md:grid-cols-4">
                <div className="md:col-span-2">
                  <AdminField label="Variant">
                    <select name="variantId" required className={adminInputClass} defaultValue="">
                      <option value="" disabled>
                        Select variant
                      </option>
                      {(inventory ?? []).map((row) => (
                        <option key={row.variant_id} value={row.variant_id}>
                          {labelFor(row.variant_id)} — available {row.available_quantity}
                        </option>
                      ))}
                    </select>
                  </AdminField>
                </div>
                <AdminField label="Movement Type">
                  <select name="movementType" className={adminInputClass} defaultValue="receipt">
                    <option value="receipt">Receipt</option>
                    <option value="adjustment">Adjustment</option>
                    <option value="return">Return</option>
                    <option value="damage">Damage</option>
                  </select>
                </AdminField>
                <AdminField label="Quantity Delta" hint="Positive adds stock; negative removes.">
                  <input name="quantityDelta" required inputMode="numeric" className={adminInputClass} placeholder="10 or -2" />
                </AdminField>
                <div className="md:col-span-3">
                  <AdminField label="Note">
                    <input name="note" className={adminInputClass} placeholder="Reason or reference" />
                  </AdminField>
                </div>
                <div className="flex items-end">
                  <button type="submit" className={adminButtonClass}>
                    Record Movement
                  </button>
                </div>
              </form>
            </AdminCard>
            <AdminCard title="Recent Movements">
              <AdminTable headers={["When", "Variant", "Type", "Qty", "Note"]} minWidthClass="min-w-[640px]">
                {(movements ?? []).map((movement) => (
                  <tr key={movement.id}>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(movement.created_at)}</td>
                    <td className="px-4 py-3 text-pure/80">{labelFor(movement.variant_id)}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={movement.movement_type} tone={movement.quantity_delta < 0 ? "red" : "green"} />
                    </td>
                    <td className="px-4 py-3 font-semibold text-pure">
                      {movement.quantity_delta > 0 ? "+" : ""}
                      {movement.quantity_delta}
                    </td>
                    <td className="px-4 py-3 text-pure/60">{movement.note ?? "—"}</td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "orders": {
        const { data: orders } = await supabase
          .from("orders")
          .select("id, order_number, customer_email, order_type, status, payment_status, total_kobo, currency_code, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        return (
          <AdminCard>
            <AdminTable
              headers={["Order", "Customer", "Type", "Status", "Payment", "Total", "Placed", "Actions"]}
            >
              {(orders ?? []).map((order) => (
                <tr key={order.id}>
                  <td className="px-4 py-3 font-semibold text-pure">{order.order_number}</td>
                  <td className="px-4 py-3 text-pure/70">{order.customer_email}</td>
                  <td className="px-4 py-3 capitalize text-pure/70">{order.order_type.replaceAll("_", " ")}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={order.status} tone={statusTone(order.status)} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={order.payment_status} tone={statusTone(order.payment_status)} />
                  </td>
                  <td className="px-4 py-3 font-semibold text-pure">
                    {order.currency_code === "NGN" ? formatNgn(order.total_kobo) : `${order.currency_code} ${(order.total_kobo / 100).toLocaleString()}`}
                  </td>
                  <td className="px-4 py-3 text-pure/50">{formatDateTime(order.created_at)}</td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/modules/orders/${order.id}`} className="text-goldlight underline">
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        );
      }

      case "customers": {
        const [{ data: profiles }, { data: roles }] = await Promise.all([
          supabase
            .from("customer_profiles")
            .select("id, full_name, email, phone, account_status, marketing_consent, created_at")
            .order("created_at", { ascending: false })
            .limit(200),
          supabase.from("user_roles").select("user_id, role, is_active"),
        ]);
        const roleMap = new Map((roles ?? []).filter((r) => r.is_active).map((r) => [r.user_id, r.role]));
        return (
          <AdminCard title={`Customers (${profiles?.length ?? 0})`}>
            <AdminTable headers={["Customer", "Contact", "Role", "Status", "Marketing", "Joined"]}>
              {(profiles ?? []).map((profile) => (
                <tr key={profile.id}>
                  <td className="px-4 py-3 font-semibold text-pure">{profile.full_name || "Unnamed customer"}</td>
                  <td className="px-4 py-3 text-pure/70">
                    <p>{profile.email ?? "—"}</p>
                    <p className="text-[11px] text-pure/45">{profile.phone ?? "No phone"}</p>
                  </td>
                  <td className="px-4 py-3 capitalize text-pure/70">
                    {(roleMap.get(profile.id) ?? "customer").replaceAll("_", " ")}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={profile.account_status} tone={statusTone(profile.account_status)} />
                  </td>
                  <td className="px-4 py-3 text-pure/60">{profile.marketing_consent ? "Opted in" : "No"}</td>
                  <td className="px-4 py-3 text-pure/50">{formatDateTime(profile.created_at)}</td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        );
      }

      case "import-requests":
      case "sourcing-hub":
      case "1688-sourcing":
      case "alibaba-sourcing": {
        const { data: requests } = await supabase
          .from("sourcing_requests")
          .select("id, request_number, customer_id, product_name, quantity, status, preferred_variant, source_country, supplier_marketplace, product_url, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        const keyword =
          module === "1688-sourcing" ? "1688" : module === "alibaba-sourcing" ? "alibaba" : null;
        const filtered = keyword
          ? (requests ?? []).filter((request) =>
              `${request.supplier_marketplace ?? ""} ${request.product_url ?? ""} ${request.source_country ?? ""}`
                .toLowerCase()
                .includes(keyword),
            )
          : requests ?? [];
        const { data: profiles } = await supabase
          .from("customer_profiles")
          .select("id, full_name, email")
          .limit(1000);
        const profileMap = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
        return (
          <AdminCard title={`Import Requests (${filtered.length})`}>
            <AdminTable
              headers={["Request", "Customer", "Product", "Qty", "Status", "Created", "Actions"]}
            >
              {filtered.map((request) => {
                const customer = profileMap.get(request.customer_id);
                return (
                  <tr key={request.id}>
                    <td className="px-4 py-3 font-semibold text-pure">{request.request_number}</td>
                    <td className="px-4 py-3 text-pure/70">
                      <p>{customer?.full_name || "Customer"}</p>
                      <p className="text-[11px] text-pure/45">{customer?.email ?? request.customer_id}</p>
                    </td>
                    <td className="px-4 py-3 text-pure/80">
                      <p className="font-medium text-pure">{request.product_name}</p>
                      <p className="text-[11px] text-pure/45">
                        {request.preferred_variant ?? "No variant noted"}
                        {request.supplier_marketplace ? ` · ${request.supplier_marketplace}` : ""}
                        {request.source_country ? ` · ${request.source_country}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-pure/70">{request.quantity}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={request.status} tone={statusTone(request.status)} />
                    </td>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(request.created_at)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/modules/import-requests/${request.id}`} className="text-goldlight underline">
                        Manage
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </AdminTable>
          </AdminCard>
        );
      }

      case "quotations": {
        const { data: quotations } = await supabase
          .from("quotations")
          .select("id, quotation_number, sourcing_request_id, customer_id, version, status, total_kobo, deposit_required_kobo, valid_until, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        const { data: requests } = await supabase
          .from("sourcing_requests")
          .select("id, request_number, product_name")
          .limit(500);
        const requestMap = new Map((requests ?? []).map((request) => [request.id, request]));
        return (
          <AdminCard>
            <AdminTable
              headers={["Quotation", "Request", "Version", "Status", "Total", "Deposit", "Valid Until", "Actions"]}
            >
              {(quotations ?? []).map((quotation) => {
                const request = requestMap.get(quotation.sourcing_request_id);
                return (
                  <tr key={quotation.id}>
                    <td className="px-4 py-3 font-semibold text-pure">{quotation.quotation_number}</td>
                    <td className="px-4 py-3 text-pure/70">
                      <p>{request?.product_name ?? "Import request"}</p>
                      <p className="text-[11px] text-pure/45">{request?.request_number ?? quotation.sourcing_request_id}</p>
                    </td>
                    <td className="px-4 py-3 text-pure/60">v{quotation.version}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={quotation.status} tone={statusTone(quotation.status)} />
                    </td>
                    <td className="px-4 py-3 font-semibold text-pure">{formatNgn(quotation.total_kobo)}</td>
                    <td className="px-4 py-3 text-pure/70">{formatNgn(quotation.deposit_required_kobo)}</td>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(quotation.valid_until)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/modules/quotations/${quotation.id}`} className="text-goldlight underline">
                        View
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </AdminTable>
          </AdminCard>
        );
      }

      case "procurement": {
        const [{ data: fulfilments }, { data: orders }] = await Promise.all([
          supabase
            .from("fulfilments")
            .select("id, order_id, fulfilment_type, status, notes, updated_at")
            .order("updated_at", { ascending: false })
            .limit(200),
          supabase.from("orders").select("id, order_number, customer_email").limit(1000),
        ]);
        const orderMap = new Map((orders ?? []).map((order) => [order.id, order]));
        const { data: acceptedRequests } = await supabase
          .from("sourcing_requests")
          .select("id, request_number, product_name, status, updated_at")
          .in("status", ["accepted", "procurement", "in_transit"])
          .order("updated_at", { ascending: false })
          .limit(100);
        return (
          <div className="space-y-5">
            <AdminCard title="Fulfilment Records">
              <AdminTable headers={["Order", "Type", "Status", "Notes", "Updated"]}>
                {(fulfilments ?? []).map((fulfilment) => {
                  const order = orderMap.get(fulfilment.order_id);
                  return (
                    <tr key={fulfilment.id}>
                      <td className="px-4 py-3 font-semibold text-pure">
                        {order?.order_number ?? fulfilment.order_id}
                      </td>
                      <td className="px-4 py-3 capitalize text-pure/70">
                        {fulfilment.fulfilment_type.replaceAll("_", " ")}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={fulfilment.status} tone={statusTone(fulfilment.status)} />
                      </td>
                      <td className="px-4 py-3 text-pure/60">{fulfilment.notes ?? "—"}</td>
                      <td className="px-4 py-3 text-pure/50">{formatDateTime(fulfilment.updated_at)}</td>
                    </tr>
                  );
                })}
              </AdminTable>
            </AdminCard>
            <AdminCard title="Accepted Import Requests in Procurement">
              <AdminTable headers={["Request", "Product", "Status", "Updated", "Actions"]}>
                {(acceptedRequests ?? []).map((request) => (
                  <tr key={request.id}>
                    <td className="px-4 py-3 font-semibold text-pure">{request.request_number}</td>
                    <td className="px-4 py-3 text-pure/70">{request.product_name}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={request.status} tone={statusTone(request.status)} />
                    </td>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(request.updated_at)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/modules/import-requests/${request.id}`} className="text-goldlight underline">
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "suppliers": {
        const { data: suppliers } = await supabase
          .from("suppliers")
          .select("id, name, country_code, contact_name, email, phone, website_url, marketplace, currency_code, lead_time_days, internal_notes, is_active, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        return (
          <div className="space-y-5">
            <AdminCard title="Add Supplier" description="Confidential internal directory. Never exposed to customers.">
              <form action={createSupplierAction} className="grid gap-4 md:grid-cols-3">
                <AdminField label="Supplier Name">
                  <input name="name" required className={adminInputClass} />
                </AdminField>
                <AdminField label="Country Code" hint="2-letter code, e.g. US, CN, AE">
                  <input name="countryCode" required maxLength={2} className={adminInputClass} placeholder="US" />
                </AdminField>
                <AdminField label="Marketplace">
                  <input name="marketplace" className={adminInputClass} placeholder="1688, Alibaba, Sephora..." />
                </AdminField>
                <AdminField label="Contact Name">
                  <input name="contactName" className={adminInputClass} />
                </AdminField>
                <AdminField label="Email">
                  <input name="email" type="email" className={adminInputClass} />
                </AdminField>
                <AdminField label="Phone">
                  <input name="phone" className={adminInputClass} />
                </AdminField>
                <AdminField label="Website">
                  <input name="websiteUrl" className={adminInputClass} placeholder="https://..." />
                </AdminField>
                <AdminField label="Currency">
                  <input name="currencyCode" defaultValue="USD" maxLength={3} className={adminInputClass} />
                </AdminField>
                <AdminField label="Lead Time (days)">
                  <input name="leadTimeDays" inputMode="numeric" className={adminInputClass} />
                </AdminField>
                <div className="md:col-span-3">
                  <AdminField label="Internal Notes">
                    <textarea name="internalNotes" rows={2} className={adminInputClass} />
                  </AdminField>
                </div>
                <div>
                  <button type="submit" className={adminButtonClass}>
                    Add Supplier
                  </button>
                </div>
              </form>
            </AdminCard>
            <AdminCard title={`Suppliers (${suppliers?.length ?? 0})`}>
              <AdminTable
                headers={["Supplier", "Marketplace", "Contact", "Lead Time", "Status", "Internal Notes"]}
              >
                {(suppliers ?? []).map((supplier) => (
                  <tr key={supplier.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-pure">{supplier.name}</p>
                      <p className="text-[11px] text-pure/45">
                        {supplier.country_code} · {supplier.currency_code}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-pure/70">{supplier.marketplace ?? "—"}</td>
                    <td className="px-4 py-3 text-pure/70">
                      <p>{supplier.contact_name ?? "—"}</p>
                      <p className="text-[11px] text-pure/45">{supplier.email ?? supplier.phone ?? "No contact"}</p>
                    </td>
                    <td className="px-4 py-3 text-pure/70">
                      {supplier.lead_time_days !== null ? `${supplier.lead_time_days} days` : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={supplier.is_active ? "active" : "inactive"} tone={supplier.is_active ? "green" : "neutral"} />
                    </td>
                    <td className="max-w-[220px] px-4 py-3 text-pure/55">{supplier.internal_notes ?? "—"}</td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "shipments": {
        const { data: shipments } = await supabase
          .from("shipments")
          .select("id, shipment_number, order_id, sourcing_request_id, carrier, tracking_number, status, origin_country, destination_city, estimated_arrival_at, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        const [{ data: orders }, { data: requests }] = await Promise.all([
          supabase.from("orders").select("id, order_number").limit(1000),
          supabase.from("sourcing_requests").select("id, request_number, product_name").limit(1000),
        ]);
        const orderMap = new Map((orders ?? []).map((order) => [order.id, order.order_number]));
        const requestMap = new Map((requests ?? []).map((request) => [request.id, `${request.request_number} · ${request.product_name}`]));
        return (
          <div className="space-y-5">
            <details className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
              <summary className="cursor-pointer text-sm font-semibold text-goldlight">Create Shipment</summary>
              <form action={createShipmentAction} className="mt-5 grid gap-4 md:grid-cols-3">
                <AdminField label="Linked Order (optional)">
                  <select name="orderId" className={adminInputClass} defaultValue="">
                    <option value="">None</option>
                    {(orders ?? []).map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.order_number}
                      </option>
                    ))}
                  </select>
                </AdminField>
                <AdminField label="Linked Import Request (optional)">
                  <select name="sourcingRequestId" className={adminInputClass} defaultValue="">
                    <option value="">None</option>
                    {(requests ?? []).map((request) => (
                      <option key={request.id} value={request.id}>
                        {request.request_number} · {request.product_name}
                      </option>
                    ))}
                  </select>
                </AdminField>
                <AdminField label="Initial Status">
                  <select name="status" className={adminInputClass} defaultValue="preparing">
                    {["preparing", "supplier_dispatched", "in_transit", "customs_processing", "arrived_nigeria", "out_for_delivery", "delivered", "delayed", "returned"].map((status) => (
                      <option key={status} value={status}>
                        {status.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </AdminField>
                <AdminField label="Carrier">
                  <input name="carrier" className={adminInputClass} />
                </AdminField>
                <AdminField label="Shipping Method">
                  <input name="shippingMethod" className={adminInputClass} />
                </AdminField>
                <AdminField label="Tracking Number">
                  <input name="trackingNumber" className={adminInputClass} />
                </AdminField>
                <AdminField label="Origin Country">
                  <input name="originCountry" className={adminInputClass} placeholder="e.g. United States" />
                </AdminField>
                <AdminField label="Destination City">
                  <input name="destinationCity" className={adminInputClass} placeholder="Lagos" />
                </AdminField>
                <AdminField label="Estimated Arrival">
                  <input name="estimatedArrivalAt" type="datetime-local" className={adminInputClass} />
                </AdminField>
                <div className="md:col-span-3">
                  <AdminField label="Internal Notes">
                    <textarea name="internalNotes" rows={2} className={adminInputClass} />
                  </AdminField>
                </div>
                <div>
                  <button type="submit" className={adminButtonClass}>
                    Create Shipment
                  </button>
                </div>
              </form>
            </details>
            <AdminCard>
              <AdminTable
                headers={["Shipment", "Linked To", "Carrier / Tracking", "Route", "Status", "ETA", "Actions"]}
              >
                {(shipments ?? []).map((shipment) => (
                  <tr key={shipment.id}>
                    <td className="px-4 py-3 font-semibold text-pure">{shipment.shipment_number}</td>
                    <td className="px-4 py-3 text-pure/70">
                      {shipment.order_id
                        ? `Order ${orderMap.get(shipment.order_id) ?? shipment.order_id}`
                        : shipment.sourcing_request_id
                          ? requestMap.get(shipment.sourcing_request_id) ?? shipment.sourcing_request_id
                          : "—"}
                    </td>
                    <td className="px-4 py-3 text-pure/70">
                      <p>{shipment.carrier ?? "—"}</p>
                      <p className="text-[11px] text-pure/45">{shipment.tracking_number ?? "No tracking number"}</p>
                    </td>
                    <td className="px-4 py-3 text-pure/70">
                      {shipment.origin_country ?? "—"} → {shipment.destination_city ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={shipment.status} tone={statusTone(shipment.status)} />
                    </td>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(shipment.estimated_arrival_at)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/modules/shipments/${shipment.id}`} className="text-goldlight underline">
                        Track / Update
                      </Link>
                    </td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "warehouses": {
        const [{ data: warehouses }, { data: markets }] = await Promise.all([
          supabase
            .from("warehouses")
            .select("id, code, name, market_id, country_code, city, address_line, is_active, created_at")
            .order("created_at", { ascending: false })
            .limit(100),
          supabase.from("markets").select("id, name").order("name"),
        ]);
        const marketMap = new Map((markets ?? []).map((market) => [market.id, market.name]));
        return (
          <div className="space-y-5">
            <AdminCard title="Add Warehouse">
              <form action={createWarehouseAction} className="grid gap-4 md:grid-cols-3">
                <AdminField label="Code" hint="Lowercase letters, numbers, hyphens">
                  <input name="code" required className={adminInputClass} placeholder="lagos-main" />
                </AdminField>
                <AdminField label="Name">
                  <input name="name" required className={adminInputClass} />
                </AdminField>
                <AdminField label="Market">
                  <select name="marketId" required className={adminInputClass} defaultValue="">
                    <option value="" disabled>
                      Select market
                    </option>
                    {(markets ?? []).map((market) => (
                      <option key={market.id} value={market.id}>
                        {market.name}
                      </option>
                    ))}
                  </select>
                </AdminField>
                <AdminField label="Country Code">
                  <input name="countryCode" required maxLength={2} defaultValue="NG" className={adminInputClass} />
                </AdminField>
                <AdminField label="City">
                  <input name="city" className={adminInputClass} />
                </AdminField>
                <AdminField label="Address Line">
                  <input name="addressLine" className={adminInputClass} />
                </AdminField>
                <div>
                  <button type="submit" className={adminButtonClass}>
                    Add Warehouse
                  </button>
                </div>
              </form>
            </AdminCard>
            <AdminCard title={`Warehouses (${warehouses?.length ?? 0})`}>
              <AdminTable headers={["Warehouse", "Market", "Location", "Status", "Created"]}>
                {(warehouses ?? []).map((warehouse) => (
                  <tr key={warehouse.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-pure">{warehouse.name}</p>
                      <p className="text-[11px] text-pure/45">{warehouse.code}</p>
                    </td>
                    <td className="px-4 py-3 text-pure/70">{marketMap.get(warehouse.market_id) ?? "—"}</td>
                    <td className="px-4 py-3 text-pure/70">
                      {[warehouse.address_line, warehouse.city, warehouse.country_code].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={warehouse.is_active ? "active" : "inactive"} tone={warehouse.is_active ? "green" : "neutral"} />
                    </td>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(warehouse.created_at)}</td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "delivery-returns": {
        const [{ data: methods }, { data: shipments }] = await Promise.all([
          supabase
            .from("shipping_methods")
            .select("id, name, code, service_level, origin_type, incoterm, is_active")
            .order("name")
            .limit(100),
          supabase
            .from("shipments")
            .select("id, shipment_number, status, created_at")
            .order("created_at", { ascending: false })
            .limit(20),
        ]);
        return (
          <div className="space-y-5">
            <AdminCard
              title={`Configured Shipping Methods (${methods?.length ?? 0})`}
              description="Shipping methods and rate tables are configured in Market Management."
              action={
                <Link href="/admin/markets" className={adminGhostButtonClass}>
                  Open Markets
                </Link>
              }
            >
              <AdminTable headers={["Method", "Code", "Service Level", "Origin", "Incoterm", "Status"]}>
                {(methods ?? []).map((method) => (
                  <tr key={method.id}>
                    <td className="px-4 py-3 font-semibold text-pure">{method.name}</td>
                    <td className="px-4 py-3 text-pure/60">{method.code}</td>
                    <td className="px-4 py-3 text-pure/70">{method.service_level}</td>
                    <td className="px-4 py-3 capitalize text-pure/70">{method.origin_type.replaceAll("_", " ")}</td>
                    <td className="px-4 py-3 text-pure/70">{method.incoterm ?? "—"}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={method.is_active ? "active" : "inactive"} tone={method.is_active ? "green" : "neutral"} />
                    </td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
            <AdminCard
              title="Recent Shipments"
              action={
                <Link href="/admin/modules/shipments" className={adminGhostButtonClass}>
                  All Shipments
                </Link>
              }
            >
              <AdminTable headers={["Shipment", "Status", "Created", "Actions"]}>
                {(shipments ?? []).map((shipment) => (
                  <tr key={shipment.id}>
                    <td className="px-4 py-3 font-semibold text-pure">{shipment.shipment_number}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={shipment.status} tone={statusTone(shipment.status)} />
                    </td>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(shipment.created_at)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/modules/shipments/${shipment.id}`} className="text-goldlight underline">
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "promotions": {
        const { data: featured } = await supabase
          .from("products")
          .select("id, name, slug, status, product_type, created_at")
          .eq("is_featured", true)
          .order("created_at", { ascending: false })
          .limit(100);
        return (
          <AdminCard
            title={`Featured Products (${featured?.length ?? 0})`}
            description="Feature flags are managed from each product's detail page."
          >
            <AdminTable headers={["Product", "Slug", "Type", "Status", "Actions"]}>
              {(featured ?? []).map((product) => (
                <tr key={product.id}>
                  <td className="px-4 py-3 font-semibold text-pure">{product.name}</td>
                  <td className="px-4 py-3 text-pure/60">{product.slug}</td>
                  <td className="px-4 py-3 capitalize text-pure/70">{product.product_type.replaceAll("_", " ")}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={product.status} tone={statusTone(product.status)} />
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/modules/products/${product.id}`} className="text-goldlight underline">
                      Manage
                    </Link>
                  </td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        );
      }

      case "campaigns": {
        return (
          <AdminCard title="Campaign Workspace">
            <p className="text-sm leading-6 text-pure/60">
              No campaign records exist in this local database yet, and this module does not
              fabricate campaign performance. Storefront merchandising currently runs through
              featured products.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/admin/modules/promotions" className={adminButtonClass}>
                Featured Products
              </Link>
              <Link href="/admin/modules/products" className={adminGhostButtonClass}>
                Product Catalogue
              </Link>
            </div>
          </AdminCard>
        );
      }

      case "analytics": {
        const [
          ordersRes,
          requestsRes,
          quotationsRes,
          profilesRes,
          productsRes,
          inventoryRes,
          paymentsRes,
          shipmentsRes,
        ] = await Promise.all([
          supabase.from("orders").select("status, total_kobo"),
          supabase.from("sourcing_requests").select("status"),
          supabase.from("quotations").select("status"),
          supabase.from("customer_profiles").select("id", { count: "exact", head: true }),
          supabase.from("products").select("status, product_type"),
          supabase.from("inventory").select("available_quantity, reorder_point"),
          supabase.from("payments").select("status, amount_kobo, currency_code"),
          supabase.from("shipments").select("status"),
        ]);
        const orderRows = ordersRes.data ?? [];
        const orderValueKobo = orderRows.reduce((sum, order) => sum + BigInt(order.total_kobo), BigInt(0));
        const succeededPayments = (paymentsRes.data ?? []).filter((p) => p.status === "succeeded");
        const succeededTotal = succeededPayments.reduce((sum, p) => sum + BigInt(p.amount_kobo), BigInt(0));
        const lowStock = (inventoryRes.data ?? []).filter((row) => row.available_quantity <= row.reorder_point).length;
        const activeProducts = (productsRes.data ?? []).filter((p) => p.status === "active").length;
        const importProducts = (productsRes.data ?? []).filter((p) => p.product_type === "import_on_demand").length;
        const pendingRequests = (requestsRes.data ?? []).filter((r) =>
          ["submitted", "under_review", "researching", "quotation_ready", "awaiting_customer"].includes(r.status),
        ).length;
        const openQuotations = (quotationsRes.data ?? []).filter((q) => ["draft", "sent"].includes(q.status)).length;
        const activeShipments = (shipmentsRes.data ?? []).filter((s) => !["delivered", "returned"].includes(s.status)).length;
        const statusCounts = new Map<string, number>();
        for (const order of orderRows) statusCounts.set(order.status, (statusCounts.get(order.status) ?? 0) + 1);
        const cards = [
          { label: "Orders (all statuses)", value: orderRows.length, hint: `Order value ${formatNgn(orderValueKobo)}` },
          { label: "Verified payments recorded", value: succeededPayments.length, hint: `Received ${formatNgn(succeededTotal)}` },
          { label: "Customers", value: profilesRes.count ?? 0, hint: "Registered profiles" },
          { label: "Active products", value: activeProducts, hint: `${importProducts} import-on-demand` },
          { label: "Pending import requests", value: pendingRequests, hint: `${openQuotations} open quotations` },
          { label: "Low stock variants", value: lowStock, hint: "At or below reorder point" },
          { label: "Shipments in progress", value: activeShipments, hint: "Not delivered or returned" },
        ];
        return (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {cards.map((card) => (
                <AdminCard key={card.label}>
                  <p className="text-[11px] font-medium text-pure/50">{card.label}</p>
                  <p className="mt-2 text-3xl font-semibold tracking-tight text-pure">{card.value}</p>
                  <p className="mt-2 text-[11px] text-pure/45">{card.hint}</p>
                </AdminCard>
              ))}
            </div>
            <AdminCard title="Orders by Status">
              <AdminTable headers={["Status", "Orders"]}>
                {Array.from(statusCounts.entries()).map(([status, count]) => (
                  <tr key={status}>
                    <td className="px-4 py-3">
                      <StatusPill status={status} tone={statusTone(status)} />
                    </td>
                    <td className="px-4 py-3 font-semibold text-pure">{count}</td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "finance": {
        const { data: payments } = await supabase
          .from("payments")
          .select("id, payment_reference, provider, payment_type, amount_kobo, currency_code, status, order_id, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        const { data: orders } = await supabase.from("orders").select("id, order_number").limit(1000);
        const orderMap = new Map((orders ?? []).map((order) => [order.id, order.order_number]));
        return (
          <AdminCard title={`Payment Records (${payments?.length ?? 0})`}>
            <AdminTable
              headers={["Reference", "Order", "Provider", "Type", "Amount", "Status", "Created"]}
            >
              {(payments ?? []).map((payment) => (
                <tr key={payment.id}>
                  <td className="px-4 py-3 font-semibold text-pure">{payment.payment_reference}</td>
                  <td className="px-4 py-3 text-pure/70">
                    {orderMap.get(payment.order_id) ? (
                      <Link href={`/admin/modules/orders/${payment.order_id}`} className="text-goldlight underline">
                        {orderMap.get(payment.order_id)}
                      </Link>
                    ) : (
                      payment.order_id
                    )}
                  </td>
                  <td className="px-4 py-3 capitalize text-pure/70">{payment.provider.replaceAll("_", " ")}</td>
                  <td className="px-4 py-3 capitalize text-pure/60">{payment.payment_type}</td>
                  <td className="px-4 py-3 font-semibold text-pure">
                    {payment.currency_code === "NGN" ? formatNgn(payment.amount_kobo) : `${payment.currency_code} ${(payment.amount_kobo / 100).toLocaleString()}`}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={payment.status} tone={statusTone(payment.status)} />
                  </td>
                  <td className="px-4 py-3 text-pure/50">{formatDateTime(payment.created_at)}</td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        );
      }

      case "refunds": {
        const { data: refunds } = await supabase
          .from("refunds")
          .select("id, refund_reference, payment_id, order_id, amount_kobo, currency_code, reason, status, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        return (
          <AdminCard title={`Refund Records (${refunds?.length ?? 0})`}>
            <AdminTable
              headers={["Reference", "Order", "Amount", "Reason", "Status", "Requested"]}
            >
              {(refunds ?? []).map((refund) => (
                <tr key={refund.id}>
                  <td className="px-4 py-3 font-semibold text-pure">{refund.refund_reference}</td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/modules/orders/${refund.order_id}`} className="text-goldlight underline">
                      {refund.order_id}
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-semibold text-pure">
                    {refund.currency_code === "NGN" ? formatNgn(refund.amount_kobo) : `${refund.currency_code} ${(refund.amount_kobo / 100).toLocaleString()}`}
                  </td>
                  <td className="max-w-[240px] px-4 py-3 text-pure/60">{refund.reason}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={refund.status} tone={statusTone(refund.status)} />
                  </td>
                  <td className="px-4 py-3 text-pure/50">{formatDateTime(refund.created_at)}</td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        );
      }

      case "settings": {
        const { data: settings } = await supabase
          .from("business_settings")
          .select("key, value, description, is_public, updated_at")
          .order("key");
        const contactRow = (settings ?? []).find((setting) => setting.key === "business.contact");
        const contactValue =
          contactRow?.value && typeof contactRow.value === "object" && !Array.isArray(contactRow.value)
            ? (contactRow.value as Record<string, Json>)
            : {};
        return (
          <div className="space-y-5">
            <AdminCard
              title="Customer Contact Details"
              description="These values power the public contact page and customer support links."
            >
              <form action={updateBusinessContactAction} className="grid gap-4 md:grid-cols-2">
                <AdminField label="Contact Email">
                  <input name="email" type="email" required defaultValue={textField(contactValue.email)} className={adminInputClass} />
                </AdminField>
                <AdminField label="Phone Number">
                  <input name="phone" required defaultValue={textField(contactValue.phone)} className={adminInputClass} />
                </AdminField>
                <AdminField label="WhatsApp Number">
                  <input name="whatsapp" required defaultValue={textField(contactValue.whatsapp)} className={adminInputClass} />
                </AdminField>
                <AdminField label="Address">
                  <input name="address" required defaultValue={textField(contactValue.address)} className={adminInputClass} />
                </AdminField>
                <AdminField label="Service Hours">
                  <input name="hours" required defaultValue={textField(contactValue.hours)} className={adminInputClass} />
                </AdminField>
                <div className="flex items-end">
                  <button type="submit" className={adminButtonClass}>
                    Save Contact Settings
                  </button>
                </div>
              </form>
            </AdminCard>
            <AdminCard title={`Business Settings (${settings?.length ?? 0})`}>
              <AdminTable headers={["Key", "Public", "Description", "Updated"]}>
                {(settings ?? []).map((setting) => (
                  <tr key={setting.key}>
                    <td className="px-4 py-3 font-semibold text-pure">{setting.key}</td>
                    <td className="px-4 py-3 text-pure/60">{setting.is_public ? "Yes" : "Internal"}</td>
                    <td className="max-w-[320px] px-4 py-3 text-pure/55">{setting.description ?? "—"}</td>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(setting.updated_at)}</td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "audit-logs": {
        const { data: logs, error: logsError } = await supabase
          .from("audit_logs")
          .select("id, actor_id, actor_role, action, entity_type, entity_id, created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        return (
          <AdminCard
            title={`Audit Log Records (${logs?.length ?? 0})`}
            description={
              logsError
                ? "Only super admins can read the append-only audit trail."
                : "Append-only records from the live local database."
            }
          >
            <AdminTable headers={["When", "Actor", "Role", "Action", "Entity", "Entity ID"]}>
              {(logs ?? []).map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-3 text-pure/50">{formatDateTime(log.created_at)}</td>
                  <td className="px-4 py-3 text-pure/70">{log.actor_id ?? "System"}</td>
                  <td className="px-4 py-3 capitalize text-pure/60">{log.actor_role?.replaceAll("_", " ") ?? "—"}</td>
                  <td className="px-4 py-3 font-semibold text-pure">{log.action}</td>
                  <td className="px-4 py-3 text-pure/70">{log.entity_type}</td>
                  <td className="px-4 py-3 text-pure/45">{log.entity_id ?? "—"}</td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        );
      }

      case "product-import-centre": {
        const [{ data: importProducts }, { data: requests }] = await Promise.all([
          supabase
            .from("products")
            .select("id, name, slug, status, created_at")
            .eq("product_type", "import_on_demand")
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("sourcing_requests")
            .select("id, request_number, product_name, status, quantity, created_at")
            .in("status", ["quotation_ready", "awaiting_customer", "accepted", "procurement"])
            .order("created_at", { ascending: false })
            .limit(100),
        ]);
        return (
          <div className="space-y-5">
            <AdminCard title={`Import-on-Demand Products (${importProducts?.length ?? 0})`}>
              <AdminTable headers={["Product", "Status", "Created", "Actions"]}>
                {(importProducts ?? []).map((product) => (
                  <tr key={product.id}>
                    <td className="px-4 py-3 font-semibold text-pure">{product.name}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={product.status} tone={statusTone(product.status)} />
                    </td>
                    <td className="px-4 py-3 text-pure/50">{formatDateTime(product.created_at)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/modules/products/${product.id}`} className="text-goldlight underline">
                        Manage
                      </Link>
                    </td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
            <AdminCard title={`Sourcing Requests In Progress (${requests?.length ?? 0})`}>
              <AdminTable headers={["Request", "Product", "Qty", "Status", "Actions"]}>
                {(requests ?? []).map((request) => (
                  <tr key={request.id}>
                    <td className="px-4 py-3 font-semibold text-pure">{request.request_number}</td>
                    <td className="px-4 py-3 text-pure/70">{request.product_name}</td>
                    <td className="px-4 py-3 text-pure/70">{request.quantity}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={request.status} tone={statusTone(request.status)} />
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/modules/import-requests/${request.id}`} className="text-goldlight underline">
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </AdminTable>
            </AdminCard>
          </div>
        );
      }

      case "markets": {
        const { data: markets } = await supabase
          .from("markets")
          .select("id, name, code, status, is_default")
          .order("name");
        return (
          <AdminCard
            title="Market Configuration"
            description="Currencies, payment providers, shipping zones and readiness checks are managed in the dedicated Market Management workspace."
            action={
              <Link href="/admin/markets" className={adminButtonClass}>
                Open Market Management
              </Link>
            }
          >
            <AdminTable headers={["Market", "Code", "Status", "Default"]}>
              {(markets ?? []).map((market) => (
                <tr key={market.id}>
                  <td className="px-4 py-3 font-semibold text-pure">{market.name}</td>
                  <td className="px-4 py-3 text-pure/60">{market.code}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={market.status} tone={statusTone(market.status)} />
                  </td>
                  <td className="px-4 py-3 text-pure/60">{market.is_default ? "Yes" : "No"}</td>
                </tr>
              ))}
            </AdminTable>
          </AdminCard>
        );
      }

      default:
        notFound();
    }
  })();

  return (
    <AdminShell>
      <div className="mx-auto max-w-6xl space-y-5">
        <AdminModuleHeader title={meta.title} description={meta.description} />
        <AdminNotice notice={notice} error={error} />
        {body}
      </div>
    </AdminShell>
  );
}
