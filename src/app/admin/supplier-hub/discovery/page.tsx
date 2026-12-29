import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { stageImportAction, syncProviderAction } from "@/app/admin/supplier-hub/actions";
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
import { formatMoney, decimalStringToMinor, type CurrencyMeta } from "@/lib/currency";
import { getAuthenticatedUser } from "@/lib/server/auth";
import {
  defaultSupplierCurrencyForProvider,
  getReportingCurrency,
} from "@/lib/server/services/supplier-hub";
import { getSupplierProvider } from "@/lib/server/suppliers/connectors";
import { createClient } from "@/lib/supabase/server";
import type { SupplierCapabilityStatus } from "@/lib/suppliers/types";

export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return value?.trim() ?? "";
}

function capabilityTone(status: SupplierCapabilityStatus): "green" | "amber" | "purple" | "neutral" | "red" {
  if (status === "available") return "green";
  if (status === "pending_approval") return "amber";
  if (status === "restricted") return "purple";
  if (status === "not_configured") return "red";
  return "neutral";
}

type SourceListRow = {
  id: string;
  provider_key: string;
  source_marketplace: string;
  supplier_store_identifier: string;
  supplier_store_name: string | null;
  supplier_product_id: string;
  original_url: string;
  original_name: string;
  translated_name: string | null;
  supplier_currency_code: string;
  supplier_unit_price_minor: number;
  moq: number;
  staging_status: string;
  images: unknown;
  variants: unknown;
  pricing_preview: unknown;
  updated_at: string;
  category_id: string | null;
  supplier_id: string | null;
};

export default async function SupplierDiscoveryPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await io();
  const user = await getAuthenticatedUser();
  if (!user) redirect("/admin/login?next=/admin/supplier-hub/discovery");

  const params = await searchParams;
  const notice = first(params.notice);
  const error = first(params.error);

  const supabase = await createClient();
  const [
    integrationsRes,
    capabilitiesRes,
    jobsRes,
    syncRes,
    categoriesRes,
    suppliersRes,
    currenciesRes,
  ] = await Promise.all([
    supabase.from("supplier_integrations").select("*").order("provider_key"),
    supabase
      .from("supplier_capabilities")
      .select("*")
      .order("provider_key")
      .order("capability"),
    supabase
      .from("supplier_import_jobs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("supplier_sync_runs")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(8),
    supabase.from("categories").select("id, name").eq("is_active", true).order("name"),
    supabase.from("suppliers").select("id, name").eq("is_active", true).order("name"),
    supabase
      .from("currencies")
      .select("code, name, symbol, minor_unit_exponent")
      .eq("is_active", true)
      .order("code"),
  ]);

  const integrations = integrationsRes.data ?? [];
  const capabilities = capabilitiesRes.data ?? [];
  const categories = categoriesRes.data ?? [];
  const suppliers = suppliersRes.data ?? [];
  const currencies = currenciesRes.data ?? [];

  const currencyMetaByCode = new Map<string, CurrencyMeta>(
    currencies.map((row) => [
      row.code,
      {
        code: row.code,
        name: row.name,
        symbol: row.symbol,
        minorUnitExponent: row.minor_unit_exponent,
      },
    ]),
  );

  const providerFilter = first(params.provider);
  const keyword = first(params.q);
  const categoryFilter = first(params.category);
  const supplierFilter = first(params.supplier);
  const storeFilter = first(params.store);
  const statusFilter = first(params.status);
  const minPriceRaw = first(params.minPrice);
  const maxPriceRaw = first(params.maxPrice);
  const maxMoqRaw = first(params.maxMoq);

  let sourceQuery = supabase
    .from("supplier_product_sources")
    .select(
      "id, provider_key, source_marketplace, supplier_store_identifier, supplier_store_name, supplier_product_id, original_url, original_name, translated_name, supplier_currency_code, supplier_unit_price_minor, moq, staging_status, images, variants, pricing_preview, updated_at, category_id, supplier_id",
    )
    .order("updated_at", { ascending: false })
    .limit(200);

  if (providerFilter) sourceQuery = sourceQuery.eq("provider_key", providerFilter);
  if (categoryFilter) sourceQuery = sourceQuery.eq("category_id", categoryFilter);
  if (supplierFilter) sourceQuery = sourceQuery.eq("supplier_id", supplierFilter);
  if (statusFilter) {
    sourceQuery = sourceQuery.eq(
      "staging_status",
      statusFilter as "staged" | "in_review" | "translated" | "priced" | "approved" | "published" | "rejected" | "archived",
    );
  }
  if (storeFilter) {
    const cleanStore = storeFilter.replace(/[(),]/g, " ").slice(0, 80);
    sourceQuery = sourceQuery.or(
      `supplier_store_name.ilike.%${cleanStore}%,supplier_store_identifier.ilike.%${cleanStore}%`,
    );
  }
  if (keyword) {
    const clean = keyword.replace(/[(),]/g, " ").slice(0, 80);
    sourceQuery = sourceQuery.or(
      `original_name.ilike.%${clean}%,translated_name.ilike.%${clean}%,supplier_product_id.ilike.%${clean}%,supplier_store_identifier.ilike.%${clean}%,supplier_store_name.ilike.%${clean}%`,
    );
  }
  if (maxMoqRaw && /^\d+$/.test(maxMoqRaw)) {
    sourceQuery = sourceQuery.lte("moq", Number(maxMoqRaw));
  }

  const { data: sourceRowsRaw } = await sourceQuery;
  let sourceRows = (sourceRowsRaw ?? []) as unknown as SourceListRow[];
  if (minPriceRaw || maxPriceRaw) {
    const filterPrice = (row: SourceListRow, raw: string, mode: "min" | "max"): boolean => {
      const meta = currencyMetaByCode.get(row.supplier_currency_code);
      if (!meta) return true;
      try {
        const threshold = decimalStringToMinor(raw, meta.minorUnitExponent);
        const price = BigInt(row.supplier_unit_price_minor);
        return mode === "min" ? price >= threshold : price <= threshold;
      } catch {
        return true;
      }
    };
    sourceRows = sourceRows.filter((row) => {
      if (minPriceRaw && !filterPrice(row, minPriceRaw, "min")) return false;
      if (maxPriceRaw && !filterPrice(row, maxPriceRaw, "max")) return false;
      return true;
    });
  }

  const selectedProvider = providerFilter || integrations[0]?.provider_key || "1688";
  const defaultCurrency = defaultSupplierCurrencyForProvider(selectedProvider);
  const reporting = await getReportingCurrency(supabase);

  return (
    <div className="space-y-6">
      <AdminModuleHeader
        eyebrow="Global Supplier Hub"
        title="Product Discovery & Import Staging"
        description="Search staged supplier products, import by approved supplier URL fallback, and send items through Translate → Review → Price → Approve → Publish. Live marketplace APIs stay disabled until credentials and approvals are in place; nothing is auto-published."
        actions={
          <>
            <Link href="/admin/supplier-hub/imports" className={adminGhostButtonClass}>
              Import staging list
            </Link>
            <Link href="/admin/finance/exchange-rates" className={adminGhostButtonClass}>
              Exchange rates & pricing
            </Link>
          </>
        }
      />
      <AdminNotice notice={notice} error={error} />

      <AdminCard
        title="Marketplace connections & capability registry"
        description="Each provider is independent. Capabilities are enabled only when documented and approved; credentials alone never mark a connector connected."
      >
        <div className="grid gap-4 lg:grid-cols-3">
          {integrations.map((integration) => {
            const registry = getSupplierProvider(integration.provider_key);
            const liveStatus = registry?.getStatus();
            const providerCaps = capabilities.filter(
              (cap) => cap.provider_key === integration.provider_key,
            );
            const isSelected = integration.provider_key === selectedProvider;
            return (
              <div
                key={integration.provider_key}
                className={`min-w-0 rounded-xl border p-4 ${
                  isSelected
                    ? "border-goldlight/50 bg-goldlight/[0.06]"
                    : "border-white/[0.08] bg-white/[0.02]"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold tracking-[0.14em] text-pure/40 uppercase">
                      {integration.provider_key}
                    </p>
                    <h3 className="text-sm font-semibold text-pure">
                      {integration.display_name}
                    </h3>
                  </div>
                  <StatusPill status={integration.status} tone="amber" />
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <StatusPill
                    status={`health: ${integration.connection_health}`}
                    tone={integration.connection_health === "healthy" ? "green" : "amber"}
                  />
                  <StatusPill
                    status={
                      liveStatus?.credentialsPresent
                        ? "credentials present (approval pending)"
                        : "credentials missing"
                    }
                    tone={liveStatus?.credentialsPresent ? "purple" : "neutral"}
                  />
                </div>
                <p className="mt-3 text-[11px] leading-5 text-pure/55">{integration.notes}</p>
                <dl className="mt-3 space-y-1 text-[11px] text-pure/55">
                  <div className="flex justify-between gap-3">
                    <dt>Required env vars (names only)</dt>
                    <dd className="text-right font-mono text-[10px] text-pure/70">
                      {(integration.credential_env_vars as string[] | null)?.join(", ") || "—"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Last health check</dt>
                    <dd className="text-right">{formatDateTime(integration.last_health_check_at)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Last sync</dt>
                    <dd className="text-right">{formatDateTime(integration.last_sync_at)}</dd>
                  </div>
                  {integration.documentation_url ? (
                    <div className="flex justify-between gap-3">
                      <dt>Official docs</dt>
                      <dd className="truncate text-right">
                        <a
                          href={integration.documentation_url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="text-goldlight underline underline-offset-2"
                        >
                          {integration.documentation_url.replace(/^https?:\/\//, "")}
                        </a>
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <details className="mt-3">
                  <summary className="cursor-pointer text-[11px] font-semibold text-goldlight">
                    Capabilities ({providerCaps.length})
                  </summary>
                  <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {providerCaps.map((cap) => (
                      <li key={cap.capability} className="text-[11px] leading-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] text-pure/75">
                            {cap.capability}
                          </span>
                          <StatusPill
                            status={cap.status}
                            tone={capabilityTone(cap.status as SupplierCapabilityStatus)}
                          />
                        </div>
                        {cap.required_permission ? (
                          <p className="text-pure/40">{cap.required_permission}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </details>
                <div className="mt-3 flex flex-wrap gap-2">
                  <form action={syncProviderAction}>
                    <input type="hidden" name="providerKey" value={integration.provider_key} />
                    <button type="submit" className={adminGhostButtonClass}>
                      Run sync check
                    </button>
                  </form>
                  <Link
                    href={`/admin/supplier-hub/discovery?provider=${encodeURIComponent(
                      integration.provider_key,
                    )}#stage-import`}
                    className={adminGhostButtonClass}
                  >
                    Select for import
                  </Link>
                </div>
              </div>
            );
          })}
          {integrations.length === 0 ? (
            <p className="text-xs text-pure/45">No provider integrations are registered.</p>
          ) : null}
        </div>
      </AdminCard>

      <AdminCard
        title="Discover staged supplier products"
        description="Marketplace selector, keyword search and filters across imported staging records. Live supplier keyword/image search is pending API approval for 1688, Pinduoduo and Alibaba; use the URL fallback below while approval is pending."
      >
        <form
          method="get"
          action="/admin/supplier-hub/discovery"
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-4"
        >
          <AdminField label="Marketplace">
            <select name="provider" defaultValue={providerFilter} className={adminInputClass}>
              <option value="">All marketplaces</option>
              {integrations.map((row) => (
                <option key={row.provider_key} value={row.provider_key}>
                  {row.display_name}
                </option>
              ))}
            </select>
          </AdminField>
          <AdminField label="Search staged products">
            <input
              name="q"
              defaultValue={keyword}
              placeholder="Name, product ID, store"
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Category">
            <select name="category" defaultValue={categoryFilter} className={adminInputClass}>
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </AdminField>
          <AdminField label="Supplier (directory)">
            <select name="supplier" defaultValue={supplierFilter} className={adminInputClass}>
              <option value="">All suppliers</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </AdminField>
          <AdminField label="Supplier store">
            <input
              name="store"
              defaultValue={storeFilter}
              placeholder="Store name or hostname"
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Min supplier price (major units)">
            <input
              name="minPrice"
              inputMode="decimal"
              defaultValue={minPriceRaw}
              placeholder="e.g. 20"
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Max supplier price (major units)">
            <input
              name="maxPrice"
              inputMode="decimal"
              defaultValue={maxPriceRaw}
              placeholder="e.g. 150"
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Max MOQ">
            <input
              name="maxMoq"
              inputMode="numeric"
              defaultValue={maxMoqRaw}
              placeholder="e.g. 50"
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Staging status">
            <select name="status" defaultValue={statusFilter} className={adminInputClass}>
              <option value="">All statuses</option>
              {[
                "staged",
                "in_review",
                "priced",
                "approved",
                "published",
                "rejected",
                "archived",
              ].map((status) => (
                <option key={status} value={status}>
                  {status.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </AdminField>
          <div className="flex items-end gap-2 md:col-span-2 lg:col-span-3">
            <button type="submit" className={adminButtonClass}>
              Search imports
            </button>
            <Link href="/admin/supplier-hub/discovery" className={adminGhostButtonClass}>
              Reset
            </Link>
          </div>
        </form>

        <p className="mt-4 text-[11px] text-pure/45">
          Live keyword search, image search and product-detail fetch remain pending provider
          approval. This result grid shows locally staged imports and supports supplier URL
          fallback. Reference currency for pricing: {reporting.code}.
        </p>

        <div className="mt-4">
          <AdminTable
            headers={[
              "Product",
              "Source marketplace / store",
              "Supplier product ID",
              "Supplier price & MOQ",
              "Variants / images",
              "Status",
              "Updated",
              "",
            ]}
            empty="No staged imports match these filters yet."
          >
            {sourceRows.map((row) => {
              const meta =
                currencyMetaByCode.get(row.supplier_currency_code) ??
                currencyMetaByCode.get("CNY") ??
                currencyMetaByCode.get("USD");
              const priceLabel = meta
                ? formatMoney(BigInt(row.supplier_unit_price_minor), meta)
                : `${row.supplier_currency_code} ${row.supplier_unit_price_minor} (minor)`;
              const imagesCount = Array.isArray(row.images) ? row.images.length : 0;
              const previewVariants =
                row.pricing_preview &&
                typeof row.pricing_preview === "object" &&
                Array.isArray((row.pricing_preview as { variants?: unknown }).variants)
                  ? ((row.pricing_preview as { variants: unknown[] }).variants.length)
                  : Array.isArray(row.variants)
                    ? row.variants.length
                    : 0;
              return (
                <tr key={row.id}>
                  <td className="max-w-[240px] px-4 py-3 align-top">
                    <p className="font-medium text-pure">
                      {row.translated_name?.trim() || row.original_name}
                    </p>
                    {row.translated_name ? (
                      <p className="mt-0.5 truncate text-[10px] text-pure/40">
                        Original: {row.original_name}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="text-pure/85">{row.source_marketplace}</p>
                    <p className="mt-0.5 text-[10px] text-pure/45">
                      {row.supplier_store_name || row.supplier_store_identifier}
                    </p>
                    <p className="text-[10px] break-all text-pure/35">
                      {row.supplier_store_identifier}
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-[11px] text-pure/70">
                    {row.supplier_product_id}
                    <a
                      href={row.original_url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="mt-1 block max-w-[180px] truncate text-goldlight underline underline-offset-2"
                    >
                      Original URL
                    </a>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="text-pure/85">{priceLabel}</p>
                    <p className="mt-0.5 text-[10px] text-pure/45">
                      {row.supplier_currency_code} · MOQ {row.moq}
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top text-pure/70">
                    {previewVariants} variant{previewVariants === 1 ? "" : "s"} · {imagesCount}{" "}
                    image{imagesCount === 1 ? "" : "s"}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <StatusPill status={row.staging_status} tone={statusTone(row.staging_status)} />
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap text-pure/50">
                    {formatDateTime(row.updated_at)}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <Link
                      href={`/admin/supplier-hub/imports/${row.id}`}
                      className={adminGhostButtonClass}
                    >
                      Open staging
                    </Link>
                  </td>
                </tr>
              );
            })}
          </AdminTable>
        </div>
      </AdminCard>

      <div id="stage-import">
      <AdminCard
        title="Import from supplier URL (secure manual staging fallback)"
        description="Paste an approved https supplier URL. TY extracts and validates the marketplace, store hostname and product identifier without performing any remote fetch or scraping. Review and translate on the staging page before pricing and approval."
      >
        <form action={stageImportAction} className="grid gap-4 lg:grid-cols-2">
          <AdminField label="Supplier marketplace" hint="Only documented providers are available.">
            <select name="providerKey" defaultValue={selectedProvider} className={adminInputClass}>
              {integrations.map((row) => (
                <option key={row.provider_key} value={row.provider_key}>
                  {row.display_name}
                </option>
              ))}
            </select>
          </AdminField>
          <AdminField
            label="Supplier product URL"
            hint="1688: https://detail.1688.com/offer/<id>.html · Pinduoduo: https://mobile.yangkeduo.com/goods.html?goods_id=<id> · Alibaba: https://www.alibaba.com/product-detail/<slug>_<id>.html"
          >
            <input
              name="sourceUrl"
              required
              type="url"
              placeholder="https://detail.1688.com/offer/1234567890.html"
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Original product name (as shown by supplier)">
            <input
              name="originalName"
              required
              maxLength={200}
              placeholder="e.g. 30ml Vitamin C Brightening Serum"
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Supplier store name (optional)">
            <input
              name="supplierStoreName"
              maxLength={160}
              placeholder="e.g. Guangzhou Beauty Trading Co."
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Original description (optional)">
            <textarea
              name="originalDescription"
              rows={3}
              className={adminInputClass}
              placeholder="Paste the supplier description; customer-facing edits happen in Review."
            />
          </AdminField>
          <div className="grid grid-cols-2 gap-3">
            <AdminField label="Supplier currency">
              <select
                name="supplierCurrencyCode"
                defaultValue={defaultCurrency}
                className={adminInputClass}
              >
                {currencies.map((currency) => (
                  <option key={currency.code} value={currency.code}>
                    {currency.code} — {currency.name}
                  </option>
                ))}
              </select>
            </AdminField>
            <AdminField label="Supplier unit price (major units)">
              <input
                name="supplierUnitPrice"
                required
                inputMode="decimal"
                placeholder="e.g. 38.50"
                className={adminInputClass}
              />
            </AdminField>
            <AdminField label="MOQ">
              <input
                name="moq"
                required
                inputMode="numeric"
                defaultValue={1}
                className={adminInputClass}
              />
            </AdminField>
            <AdminField label="Product type">
              <select name="productType" defaultValue="import_on_demand" className={adminInputClass}>
                <option value="import_on_demand">Import on demand</option>
                <option value="ready_stock">Ready stock</option>
              </select>
            </AdminField>
          </div>
          <AdminField
            label="Variants (optional, one per line)"
            hint="Format: Variant name | SUPPLIER-SKU | price | MOQ | key=value,key=value. Leave empty for a single default variant."
          >
            <textarea
              name="variants"
              rows={3}
              className={adminInputClass}
              placeholder={"30ml | SUP-SERUM-30 | 38.50 | 10 | volume=30ml\n50ml | SUP-SERUM-50 | 54.00 | 10 | volume=50ml"}
            />
          </AdminField>
          <AdminField
            label="Image URLs (optional, one per line)"
            hint="Format: https://image-url | alt text. https only. Image rights metadata is stored with every import."
          >
            <textarea
              name="imageUrls"
              rows={3}
              className={adminInputClass}
              placeholder="https://example-supplier-cdn.com/serum.jpg | Serum bottle"
            />
          </AdminField>
          <AdminField label="Image rights basis">
            <select
              name="imageRightsBasis"
              defaultValue="pending_verification"
              className={adminInputClass}
            >
              <option value="pending_verification">Pending verification</option>
              <option value="supplier_authorized">Supplier authorized usage</option>
              <option value="ty_owned">TY owned imagery</option>
              <option value="unknown">Unknown</option>
            </select>
          </AdminField>
          <AdminField label="Image rights notes">
            <input
              name="imageRightsNotes"
              maxLength={500}
              placeholder="Permission reference, supplier authorization, or reason pending"
              className={adminInputClass}
            />
          </AdminField>
          <AdminField label="Catalogue category (can be set later in Review)">
            <select name="categoryId" defaultValue="" className={adminInputClass}>
              <option value="">No category yet</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </AdminField>
          <AdminField label="Backing supplier record (optional)">
            <select name="supplierId" defaultValue="" className={adminInputClass}>
              <option value="">Create/match supplier at approval</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </AdminField>
          <div className="lg:col-span-2">
            <button type="submit" className={adminButtonClass}>
              Stage import (no auto-publish)
            </button>
            <p className="mt-2 text-[11px] leading-5 text-pure/45">
              Staging requires no live provider approval. Credentials and approved API endpoints
              are still required before live marketplace search, image search, or sync can be
              enabled.
            </p>
          </div>
        </form>
      </AdminCard>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <AdminCard
          title="Import history"
          description="Every staged URL/manual import and skipped live request is recorded."
        >
          <AdminTable
            headers={["When", "Provider", "Job", "Status", "Results", "Detail"]}
            empty="No import jobs recorded yet."
            minWidthClass="min-w-[560px]"
          >
            {(jobsRes.data ?? []).map((job) => (
              <tr key={job.id}>
                <td className="px-4 py-3 whitespace-nowrap text-pure/50">
                  {formatDateTime(job.created_at)}
                </td>
                <td className="px-4 py-3 font-mono text-[11px] text-pure/75">
                  {job.provider_key}
                </td>
                <td className="px-4 py-3 text-pure/70">{job.job_type.replaceAll("_", " ")}</td>
                <td className="px-4 py-3">
                  <StatusPill status={job.status} tone={statusTone(job.status)} />
                </td>
                <td className="px-4 py-3 text-pure/70">{job.result_count}</td>
                <td className="max-w-[220px] px-4 py-3 text-pure/45">
                  <span className="line-clamp-2">{job.error_message ?? job.query ?? "—"}</span>
                </td>
              </tr>
            ))}
          </AdminTable>
        </AdminCard>

        <AdminCard
          title="Provider sync checks"
          description="Sync jobs only run against approved provider APIs. While approval is pending, checks are recorded as skipped and approved market prices are never overwritten."
        >
          <AdminTable
            headers={["When", "Provider", "Type", "Status", "Checked / updated / flagged"]}
            empty="No sync runs recorded yet."
            minWidthClass="min-w-[520px]"
          >
            {(syncRes.data ?? []).map((run) => (
              <tr key={run.id}>
                <td className="px-4 py-3 whitespace-nowrap text-pure/50">
                  {formatDateTime(run.started_at)}
                </td>
                <td className="px-4 py-3 font-mono text-[11px] text-pure/75">
                  {run.provider_key}
                </td>
                <td className="px-4 py-3 text-pure/70">{run.run_type.replaceAll("_", " ")}</td>
                <td className="px-4 py-3">
                  <StatusPill status={run.status} tone={statusTone(run.status)} />
                </td>
                <td className="px-4 py-3 text-pure/60">
                  {run.items_checked} / {run.items_updated} / {run.items_flagged}
                </td>
              </tr>
            ))}
          </AdminTable>
        </AdminCard>
      </div>
    </div>
  );
}
