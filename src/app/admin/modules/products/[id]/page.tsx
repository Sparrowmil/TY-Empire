import Link from "next/link";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import {
  deleteProductImageAction,
  saveProductImageAction,
  saveVariantAction,
  updateProductAction,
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
} from "@/components/admin/admin-ui";
import { AdminShell } from "@/components/layout/admin-shell";
import { minorUnitsToDecimalString } from "@/lib/currency";
import { formatNgn } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AdminProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { id } = await params;
  const { notice, error } = await searchParams;
  await io();
  const supabase = await createClient();
  const { data: product } = await supabase
    .from("products")
    .select(
      "id, category_id, name, slug, sku, brand, short_description, description, product_type, status, is_featured, estimated_lead_days_min, estimated_lead_days_max, created_at, updated_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (!product) notFound();

  const [{ data: categories }, { data: variants }, { data: images }] = await Promise.all([
    supabase.from("categories").select("id, name").order("sort_order").order("name"),
    supabase
      .from("product_variants")
      .select("id, sku, name, unit_price_kobo, compare_at_price_kobo, weight_grams, is_active, sort_order")
      .eq("product_id", id)
      .order("sort_order")
      .order("created_at"),
    supabase
      .from("product_images")
      .select("id, url, alt_text, is_primary, created_at")
      .eq("product_id", id)
      .order("is_primary", { ascending: false })
      .order("created_at"),
  ]);

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl space-y-5">
        <AdminModuleHeader
          eyebrow="Product Management"
          title={product.name}
          description={`Product ID ${product.id} · created ${formatDateTime(product.created_at)}`}
          actions={
            <>
              <Link href="/admin/modules/products" className={adminGhostButtonClass}>
                Back to Products
              </Link>
              {product.status === "active" ? (
                <Link href={`/product/${product.slug}`} className={adminButtonClass}>
                  View Storefront
                </Link>
              ) : null}
            </>
          }
        />
        <AdminNotice notice={notice} error={error} />

        <AdminCard title="Product Details">
          <form action={updateProductAction} className="grid gap-4 md:grid-cols-3">
            <input type="hidden" name="productId" value={product.id} />
            <AdminField label="Name">
              <input name="name" required defaultValue={product.name} className={adminInputClass} />
            </AdminField>
            <AdminField label="Slug">
              <input name="slug" required defaultValue={product.slug} className={adminInputClass} />
            </AdminField>
            <AdminField label="Brand">
              <input name="brand" defaultValue={product.brand ?? ""} className={adminInputClass} />
            </AdminField>
            <AdminField label="Category">
              <select name="categoryId" required defaultValue={product.category_id} className={adminInputClass}>
                {(categories ?? []).map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </AdminField>
            <AdminField label="Product Type">
              <select name="productType" defaultValue={product.product_type} className={adminInputClass}>
                <option value="ready_stock">Ready Stock</option>
                <option value="import_on_demand">Import on Demand</option>
              </select>
            </AdminField>
            <AdminField label="Status">
              <select name="status" defaultValue={product.status} className={adminInputClass}>
                <option value="draft">Draft</option>
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
            </AdminField>
            <AdminField label="Lead Days Min">
              <input
                name="leadDaysMin"
                inputMode="numeric"
                defaultValue={product.estimated_lead_days_min ?? ""}
                className={adminInputClass}
              />
            </AdminField>
            <AdminField label="Lead Days Max">
              <input
                name="leadDaysMax"
                inputMode="numeric"
                defaultValue={product.estimated_lead_days_max ?? ""}
                className={adminInputClass}
              />
            </AdminField>
            <label className="flex items-center gap-2 self-end pb-2 text-xs text-pure/70">
              <input type="checkbox" name="isFeatured" defaultChecked={product.is_featured} className="h-4 w-4 accent-goldlight" />
              Featured on storefront
            </label>
            <div className="md:col-span-3">
              <AdminField label="Short Description">
                <input name="shortDescription" defaultValue={product.short_description ?? ""} className={adminInputClass} />
              </AdminField>
            </div>
            <div className="md:col-span-3">
              <AdminField label="Description">
                <textarea name="description" rows={4} defaultValue={product.description ?? ""} className={adminInputClass} />
              </AdminField>
            </div>
            <div className="md:col-span-3">
              <button type="submit" className={adminButtonClass}>
                Save Product
              </button>
            </div>
          </form>
        </AdminCard>

        <AdminCard
          title={`Variants (${variants?.length ?? 0})`}
          description="Pricing is stored in integer kobo. Compare-at price must be at or above the selling price."
        >
          <div className="space-y-3">
            {(variants ?? []).map((variant) => (
              <details key={variant.id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-pure">
                    {variant.name}
                    <span className="ml-2 font-normal text-pure/45">{variant.sku}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-semibold text-pure">{formatNgn(variant.unit_price_kobo)}</span>
                    <StatusPill status={variant.is_active ? "active" : "inactive"} tone={variant.is_active ? "green" : "neutral"} />
                  </span>
                </summary>
                <form action={saveVariantAction} className="mt-4 grid gap-3 md:grid-cols-3">
                  <input type="hidden" name="productId" value={product.id} />
                  <input type="hidden" name="variantId" value={variant.id} />
                  <AdminField label="Name">
                    <input name="name" required defaultValue={variant.name} className={adminInputClass} />
                  </AdminField>
                  <AdminField label="SKU">
                    <input name="sku" required defaultValue={variant.sku} className={adminInputClass} />
                  </AdminField>
                  <AdminField label="Price (NGN)">
                    <input
                      name="priceNaira"
                      required
                      inputMode="decimal"
                      defaultValue={minorUnitsToDecimalString(BigInt(variant.unit_price_kobo), 2)}
                      className={adminInputClass}
                    />
                  </AdminField>
                  <AdminField label="Compare-at (NGN)">
                    <input
                      name="compareAtNaira"
                      inputMode="decimal"
                      defaultValue={
                        variant.compare_at_price_kobo !== null
                          ? minorUnitsToDecimalString(BigInt(variant.compare_at_price_kobo), 2)
                          : ""
                      }
                      className={adminInputClass}
                    />
                  </AdminField>
                  <AdminField label="Weight (grams)">
                    <input
                      name="weightGrams"
                      inputMode="numeric"
                      defaultValue={variant.weight_grams ?? ""}
                      className={adminInputClass}
                    />
                  </AdminField>
                  <label className="flex items-center gap-2 self-end pb-2 text-xs text-pure/70">
                    <input type="checkbox" name="isActive" defaultChecked={variant.is_active} className="h-4 w-4 accent-goldlight" />
                    Active
                  </label>
                  <div className="md:col-span-3">
                    <button type="submit" className={adminButtonClass}>
                      Save Variant
                    </button>
                  </div>
                </form>
              </details>
            ))}
            {(variants ?? []).length === 0 ? (
              <p className="py-4 text-xs text-pure/45">No variants yet. Add one below before activating the product.</p>
            ) : null}
          </div>

          <details className="mt-4 rounded-xl border border-dashed border-white/15 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-goldlight">Add Variant</summary>
            <form action={saveVariantAction} className="mt-4 grid gap-3 md:grid-cols-3">
              <input type="hidden" name="productId" value={product.id} />
              <AdminField label="Name">
                <input name="name" required className={adminInputClass} placeholder="e.g. 50ml" />
              </AdminField>
              <AdminField label="SKU">
                <input name="sku" required className={adminInputClass} placeholder="TY-SKU-002" />
              </AdminField>
              <AdminField label="Price (NGN)">
                <input name="priceNaira" required inputMode="decimal" className={adminInputClass} />
              </AdminField>
              <AdminField label="Compare-at (NGN)">
                <input name="compareAtNaira" inputMode="decimal" className={adminInputClass} />
              </AdminField>
              <AdminField label="Weight (grams)">
                <input name="weightGrams" inputMode="numeric" className={adminInputClass} />
              </AdminField>
              <label className="flex items-center gap-2 self-end pb-2 text-xs text-pure/70">
                <input type="checkbox" name="isActive" defaultChecked className="h-4 w-4 accent-goldlight" />
                Active
              </label>
              <div className="md:col-span-3">
                <button type="submit" className={adminButtonClass}>
                  Add Variant
                </button>
              </div>
            </form>
          </details>
        </AdminCard>

        <AdminCard title={`Images (${images?.length ?? 0})`}>
          <AdminTable headers={["Image URL", "Alt Text", "Primary", "Added", "Actions"]} minWidthClass="min-w-[600px]">
            {(images ?? []).map((image) => (
              <tr key={image.id}>
                <td className="max-w-[280px] truncate px-4 py-3 text-pure/70">{image.url}</td>
                <td className="px-4 py-3 text-pure/60">{image.alt_text || "—"}</td>
                <td className="px-4 py-3">
                  {image.is_primary ? <StatusPill status="primary" tone="green" /> : "—"}
                </td>
                <td className="px-4 py-3 text-pure/50">{formatDateTime(image.created_at)}</td>
                <td className="px-4 py-3">
                  <form action={deleteProductImageAction}>
                    <input type="hidden" name="productId" value={product.id} />
                    <input type="hidden" name="imageId" value={image.id} />
                    <button type="submit" className="text-red-300 underline">
                      Remove
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </AdminTable>
          <details className="mt-4 rounded-xl border border-dashed border-white/15 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-goldlight">Add Image</summary>
            <form action={saveProductImageAction} className="mt-4 grid gap-3 md:grid-cols-3">
              <input type="hidden" name="productId" value={product.id} />
              <div className="md:col-span-2">
                <AdminField label="Image URL" hint="Use https://... or a local /path asset.">
                  <input name="url" required className={adminInputClass} />
                </AdminField>
              </div>
              <AdminField label="Alt Text">
                <input name="altText" className={adminInputClass} />
              </AdminField>
              <label className="flex items-center gap-2 text-xs text-pure/70">
                <input type="checkbox" name="isPrimary" className="h-4 w-4 accent-goldlight" />
                Set as primary image
              </label>
              <div>
                <button type="submit" className={adminButtonClass}>
                  Add Image
                </button>
              </div>
            </form>
          </details>
        </AdminCard>
      </div>
    </AdminShell>
  );
}
