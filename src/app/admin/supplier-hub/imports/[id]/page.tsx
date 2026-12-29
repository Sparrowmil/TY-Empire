import { io } from "next/cache";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  approveStagingAction,
  priceStagingAction,
  publishStagingAction,
  rejectStagingAction,
  saveStagingReviewAction,
  updateSupplierPriceAction,
} from "@/app/admin/supplier-hub/actions";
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
import {
  formatMoney,
  minorUnitsToDecimalString,
  type CurrencyMeta,
} from "@/lib/currency";
import { getAuthenticatedUser } from "@/lib/server/auth";
import {
  getLatestExchangeRate,
  getReportingCurrency,
  loadSourceVariants,
  previewFromSource,
  type PricingPreview,
  type SourceRow,
} from "@/lib/server/services/supplier-hub";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return value?.trim() ?? "";
}

function toneFor(status: string): "green" | "amber" | "blue" | "red" | "neutral" | "purple" {
  if (status === "published") return "green";
  if (status === "approved") return "green";
  if (status === "priced") return "blue";
  if (status === "staged" || status === "in_review" || status === "translated") return "amber";
  if (status === "rejected" || status === "archived") return "red";
  return "neutral";
}

function parseImages(value: unknown): Array<{ url: string; alt?: string; rightsBasis?: string; rightsNotes?: string }> {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object" && typeof (item as { url?: unknown }).url === "string",
    )
    .map((item) => ({
      url: String(item.url),
      alt: item.alt ? String(item.alt) : undefined,
      rightsBasis: item.rightsBasis ? String(item.rightsBasis) : undefined,
      rightsNotes: item.rightsNotes ? String(item.rightsNotes) : undefined,
    }));
}

function prefillFromInputs(
  inputs: Record<string, string | number> | undefined,
  key: string,
  exponent: number,
): string {
  const raw = inputs?.[key];
  if (raw === undefined || raw === null) return "0";
  if (typeof raw === "number") return String(raw);
  if (/^\d+$/.test(raw)) {
    return minorUnitsToDecimalString(BigInt(raw), exponent);
  }
  return raw;
}

export default async function SupplierImportDetailPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  await io();
  const user = await getAuthenticatedUser();
  const { id } = await params;
  if (!user) redirect(`/admin/login?next=/admin/supplier-hub/imports/${id}`);
  if (!UUID_RE.test(id)) notFound();

  const query = await searchParams;
  const notice = first(query.notice);
  const error = first(query.error);

  const supabase = await createClient();
  const { data: sourceData } = await supabase
    .from("supplier_product_sources")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (!sourceData) notFound();
  const source = sourceData as unknown as SourceRow;

  const [
    variantSourcesRes,
    historyRes,
    costCalcsRes,
    alertsRes,
    marketsRes,
    marketCurrenciesRes,
    rulesRes,
    categoriesRes,
    currenciesRes,
    reporting,
  ] = await Promise.all([
    supabase
      .from("supplier_variant_sources")
      .select("*")
      .eq("product_source_id", id)
      .order("created_at", { ascending: true }),
    supabase
      .from("supplier_price_history")
      .select("*")
      .eq("product_source_id", id)
      .order("observed_at", { ascending: false })
      .limit(10),
    supabase
      .from("product_cost_calculations")
      .select(
        "id, cost_version, supplier_unit_price_minor, supplier_currency_code, supplier_fx_rate_to_reporting, supplier_fx_source, reporting_currency_code, quantity, total_landed_cost_minor, breakdown, calculated_at",
      )
      .eq("product_source_id", id)
      .order("calculated_at", { ascending: false })
      .limit(10),
    supabase
      .from("pricing_alerts")
      .select("*")
      .eq("product_source_id", id)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("markets").select("id, code, name, base_currency_code, status").order("name"),
    supabase
      .from("market_currencies")
      .select("market_id, currency_code, is_default, display_order")
      .eq("is_active", true)
      .order("display_order"),
    supabase
      .from("pricing_rule_versions")
      .select("*")
      .eq("is_active", true)
      .order("version", { ascending: false }),
    supabase.from("categories").select("id, name").eq("is_active", true).order("name"),
    supabase
      .from("currencies")
      .select("code, name, symbol, minor_unit_exponent")
      .eq("is_active", true)
      .order("code"),
    getReportingCurrency(supabase),
  ]);

  const { data: importedProduct } = source.imported_product_id
    ? await supabase
        .from("products")
        .select("id, name, slug, status")
        .eq("id", source.imported_product_id)
        .maybeSingle()
    : { data: null };

  const currencyMetaByCode = new Map<string, CurrencyMeta>(
    (currenciesRes.data ?? []).map((row) => [
      row.code,
      {
        code: row.code,
        name: row.name,
        symbol: row.symbol,
        minorUnitExponent: row.minor_unit_exponent,
      },
    ]),
  );
  const supplierCurrencyMeta = currencyMetaByCode.get(source.supplier_currency_code);
  const marketCurrenciesByMarket = new Map<string, string[]>();
  for (const row of marketCurrenciesRes.data ?? []) {
    const list = marketCurrenciesByMarket.get(row.market_id) ?? [];
    list.push(row.currency_code);
    marketCurrenciesByMarket.set(row.market_id, list);
  }
  const markets = (marketsRes.data ?? []).filter((market) => market.status === "active" || market.status === "testing" || market.status === "configuration_required");
  const preview: PricingPreview | null = previewFromSource(source);
  const variants = await loadSourceVariants(supabase, source);
  const mappedBySku = new Map(
    (variantSourcesRes.data ?? []).map((row) => [row.supplier_sku, row.mapped_variant_id]),
  );
  const images = parseImages(source.images);
  const reportingExp = reporting.minorUnitExponent;
  const supplierFx = await getLatestExchangeRate(
    supabase,
    source.supplier_currency_code,
    reporting.code,
  );
  const marketCurrencyMeta = preview ? currencyMetaByCode.get(preview.currencyCode) : null;
  const isClosed = source.staging_status === "rejected" || source.staging_status === "archived";

  const previewInputs = preview?.inputs;
  const defaultMarketCurrency = preview
    ? `${preview.marketId}|${preview.currencyCode}`
    : markets[0]
      ? `${markets[0].id}|${markets[0].base_currency_code}`
      : "";
  const hasMarginWarning =
    preview?.variants.some(
      (variant) => variant.belowMinimumMargin || variant.belowAlertThreshold,
    ) ?? false;

  return (
    <div className="space-y-6">
      <AdminModuleHeader
        eyebrow="Global Supplier Hub · Import Staging"
        title={source.translated_name?.trim() || source.original_name}
        description={`${source.source_marketplace} · store ${source.supplier_store_name || source.supplier_store_identifier} · product ${source.supplier_product_id}. Staged imports never publish automatically.`}
        actions={
          <>
            <Link href="/admin/supplier-hub/discovery" className={adminGhostButtonClass}>
              Back to discovery
            </Link>
            <Link href="/admin/supplier-hub/imports" className={adminGhostButtonClass}>
              All imports
            </Link>
          </>
        }
      />
      <AdminNotice notice={notice} error={error} />

      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={source.staging_status} tone={toneFor(source.staging_status)} />
        <StatusPill
          status={
            source.image_rights_basis === "supplier_authorized" || source.image_rights_basis === "ty_owned"
              ? `image rights: ${source.image_rights_basis.replaceAll("_", " ")}`
              : `image rights pending: ${source.image_rights_basis.replaceAll("_", " ")}`
          }
          tone={
            source.image_rights_basis === "supplier_authorized" || source.image_rights_basis === "ty_owned"
              ? "green"
              : "amber"
          }
        />
        <StatusPill status={`product: ${source.product_status}`} tone={toneFor(source.product_status)} />
        {source.imported_product_id ? (
          <Link
            href={`/admin/modules/products`}
            className="text-[11px] text-goldlight underline underline-offset-2"
          >
            Linked product {importedProduct ? `"${importedProduct.name}"` : source.imported_product_id}
            {importedProduct ? ` (${importedProduct.status})` : ""}
          </Link>
        ) : null}
        {importedProduct?.status === "active" ? (
          <Link
            href={`/product/${importedProduct.slug}`}
            target="_blank"
            className="text-[11px] text-goldlight underline underline-offset-2"
          >
            View published product
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <AdminCard
          title="Source record & supplier details"
          description="Original supplier data is preserved. Supplier price is a purchasing cost, never shown to customers."
        >
          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Source marketplace</dt>
              <dd className="mt-1 text-pure/85">{source.source_marketplace}</dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Provider key</dt>
              <dd className="mt-1 font-mono text-[11px] text-pure/85">{source.provider_key}</dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Supplier store</dt>
              <dd className="mt-1 text-pure/85">
                {source.supplier_store_name || "—"}
                <span className="block text-[10px] break-all text-pure/45">
                  {source.supplier_store_identifier}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Supplier product ID</dt>
              <dd className="mt-1 font-mono text-[11px] text-pure/85">{source.supplier_product_id}</dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Original product URL</dt>
              <dd className="mt-1">
                <a
                  href={source.original_url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="break-all text-goldlight underline underline-offset-2"
                >
                  {source.original_url}
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Supplier price</dt>
              <dd className="mt-1 text-pure/85">
                {supplierCurrencyMeta
                  ? formatMoney(BigInt(source.supplier_unit_price_minor), supplierCurrencyMeta)
                  : `${source.supplier_currency_code} ${source.supplier_unit_price_minor}`}{" "}
                <span className="text-pure/45">MOQ {source.moq}</span>
                <span className="block text-[10px] text-pure/45">
                  Retrieved {formatDateTime(source.price_retrieved_at)}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Product type</dt>
              <dd className="mt-1 text-pure/85">{source.product_type.replaceAll("_", " ")}</dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Staged</dt>
              <dd className="mt-1 text-pure/85">{formatDateTime(source.created_at)}</dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Approved</dt>
              <dd className="mt-1 text-pure/85">{formatDateTime(source.approved_at)}</dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-[0.12em] text-pure/40 uppercase">Published</dt>
              <dd className="mt-1 text-pure/85">{formatDateTime(source.published_at)}</dd>
            </div>
          </dl>
          <p className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] leading-5 text-pure/55">
            Provider API status: pending approval / manual staging fallback. No remote supplier
            fetch was performed for this record, and supplier stock is never represented as stock
            physically held by TY Empire.
          </p>
          <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
            <p className="text-[10px] font-semibold tracking-[0.12em] text-pure/40 uppercase">
              Original supplier name
            </p>
            <p className="mt-1 text-xs text-pure/80">{source.original_name}</p>
            <p className="mt-3 text-[10px] font-semibold tracking-[0.12em] text-pure/40 uppercase">
              Original supplier description
            </p>
            <p className="mt-1 text-xs leading-5 whitespace-pre-line text-pure/70">
              {source.original_description || "Not provided."}
            </p>
          </div>
          <div className="mt-4">
            <p className="text-[10px] font-semibold tracking-[0.12em] text-pure/40 uppercase">
              Images & rights metadata ({images.length})
            </p>
            {images.length === 0 ? (
              <p className="mt-1 text-xs text-pure/45">No images staged yet.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {images.map((image) => (
                  <li
                    key={image.url}
                    className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2 text-[11px]"
                  >
                    <a
                      href={image.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="block truncate text-goldlight underline underline-offset-2"
                    >
                      {image.url}
                    </a>
                    <p className="mt-1 text-pure/50">
                      Alt: {image.alt || "—"} · Rights: {image.rightsBasis || source.image_rights_basis}
                      {image.rightsNotes ? ` — ${image.rightsNotes}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="mt-4 text-[11px] leading-5 text-pure/40">
            Supplier availability information from marketplaces is advisory and is never treated as
            stock physically held by TY Empire.
          </p>
        </AdminCard>

        <div className="space-y-6">
          <AdminCard
            title="Translate & review customer-facing details"
            description="No machine translation provider is configured, so translations are entered and reviewed by staff. Nothing becomes customer-visible until explicit approval and publish."
          >
            {isClosed ? (
              <p className="text-xs text-pure/50">
                This import is {source.staging_status.replaceAll("_", " ")} and can no longer be edited.
              </p>
            ) : (
              <form action={saveStagingReviewAction} className="space-y-3">
                <input type="hidden" name="sourceId" value={source.id} />
                <AdminField label="Translated / customer product name" hint="Required before approval.">
                  <input
                    name="translatedName"
                    defaultValue={source.translated_name ?? ""}
                    maxLength={200}
                    className={adminInputClass}
                    placeholder="Customer-facing product name"
                  />
                </AdminField>
                <AdminField label="Customer-facing description (edited)">
                  <textarea
                    name="editedDescription"
                    rows={4}
                    defaultValue={source.edited_description ?? source.original_description ?? ""}
                    className={adminInputClass}
                  />
                </AdminField>
                <div className="grid gap-3 sm:grid-cols-2">
                  <AdminField label="Catalogue category" hint="Required before approval.">
                    <select
                      name="categoryId"
                      defaultValue={source.category_id ?? ""}
                      className={adminInputClass}
                    >
                      <option value="">Choose category</option>
                      {(categoriesRes.data ?? []).map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </AdminField>
                  <AdminField label="Product type">
                    <select
                      name="productType"
                      defaultValue={source.product_type}
                      className={adminInputClass}
                    >
                      <option value="import_on_demand">Import on demand</option>
                      <option value="ready_stock">Ready stock</option>
                    </select>
                  </AdminField>
                  <AdminField label="Image rights basis">
                    <select
                      name="imageRightsBasis"
                      defaultValue={source.image_rights_basis}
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
                      defaultValue={source.image_rights_notes ?? ""}
                      maxLength={500}
                      className={adminInputClass}
                    />
                  </AdminField>
                </div>
                <AdminField
                  label="Image URLs & alt text (one per line)"
                  hint="Format: https://image-url | alt text. https only."
                >
                  <textarea
                    name="imageUrls"
                    rows={4}
                    defaultValue={images
                      .map((image) => (image.alt ? `${image.url} | ${image.alt}` : image.url))
                      .join("\n")}
                    className={adminInputClass}
                  />
                </AdminField>
                <button type="submit" className={adminButtonClass}>
                  Save review
                </button>
              </form>
            )}
          </AdminCard>

          <AdminCard
            title="Supplier price observation"
            description="Record an observed supplier price/MOQ change. Approved retail prices are never overwritten; affected margins are flagged for review."
          >
            {isClosed ? (
              <p className="text-xs text-pure/50">No further updates for closed imports.</p>
            ) : (
              <form action={updateSupplierPriceAction} className="space-y-3">
                <input type="hidden" name="sourceId" value={source.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <AdminField
                    label={`Supplier unit price (${source.supplier_currency_code} major units)`}
                  >
                    <input
                      name="supplierUnitPrice"
                      required
                      inputMode="decimal"
                      defaultValue={minorUnitsToDecimalString(
                        BigInt(source.supplier_unit_price_minor),
                        supplierCurrencyMeta?.minorUnitExponent ?? 2,
                      )}
                      className={adminInputClass}
                    />
                  </AdminField>
                  <AdminField label="MOQ">
                    <input
                      name="moq"
                      required
                      inputMode="numeric"
                      defaultValue={source.moq}
                      className={adminInputClass}
                    />
                  </AdminField>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="submit" className={adminGhostButtonClass}>
                    Record supplier price
                  </button>
                  <span className="text-[10px] text-pure/45">
                    Latest {supplierCurrencyMeta ? `${supplierCurrencyMeta.code}→${reporting.code}` : "FX"}:{" "}
                    {supplierFx
                      ? `${supplierFx.rate} (${supplierFx.source})`
                      : "no exchange rate recorded yet"}
                  </span>
                </div>
              </form>
            )}
            {(historyRes.data ?? []).length > 0 ? (
              <div className="mt-4">
                <AdminTable
                  headers={["Observed", "Price (minor)", "Currency", "MOQ", "Changed", "Source"]}
                  minWidthClass="min-w-[480px]"
                >
                  {(historyRes.data ?? []).map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2 whitespace-nowrap text-pure/55">
                        {formatDateTime(row.observed_at)}
                      </td>
                      <td className="px-3 py-2 text-pure/80">{row.unit_price_minor}</td>
                      <td className="px-3 py-2 text-pure/70">{row.currency_code}</td>
                      <td className="px-3 py-2 text-pure/70">{row.moq ?? "—"}</td>
                      <td className="px-3 py-2 text-pure/70">{row.changed ? "Yes" : "No"}</td>
                      <td className="px-3 py-2 text-pure/50">{row.source}</td>
                    </tr>
                  ))}
                </AdminTable>
              </div>
            ) : null}
          </AdminCard>
        </div>
      </div>

      <AdminCard
        title="Variants & SKU mapping"
        description="Duplicate prevention matches source marketplace + supplier product ID and maps each supplier SKU to a platform variant on approval."
      >
        <AdminTable
          headers={["Supplier SKU", "Variant name", "Supplier price (minor)", "MOQ", "Mapped variant"]}
          minWidthClass="min-w-[620px]"
        >
          {variants.map((variant) => (
            <tr key={variant.supplierSku}>
              <td className="px-4 py-3 font-mono text-[11px] text-pure/80">{variant.supplierSku}</td>
              <td className="px-4 py-3 text-pure/80">{variant.supplierVariantName}</td>
              <td className="px-4 py-3 text-pure/75">
                {variant.supplierPriceMinor.toString()} ({source.supplier_currency_code})
              </td>
              <td className="px-4 py-3 text-pure/75">{variant.moq}</td>
              <td className="px-4 py-3">
                {mappedBySku.get(variant.supplierSku) ? (
                  <StatusPill status="mapped" tone="green" />
                ) : (
                  <StatusPill status="not mapped yet" tone="neutral" />
                )}
              </td>
            </tr>
          ))}
        </AdminTable>
      </AdminCard>

      <AdminCard
        title="Global pricing calculator"
        description="Decimal-safe landed-cost and selling-price calculation. Enter cost components in reporting-currency major units. Full cost breakdowns and margins are internal-only and never exposed to customers."
      >
        {isClosed ? (
          <p className="text-xs text-pure/50">Pricing is unavailable for closed imports.</p>
        ) : (
          <form action={priceStagingAction} className="space-y-4">
            <input type="hidden" name="sourceId" value={source.id} />
            <div className="grid gap-3 md:grid-cols-3">
              <AdminField label="Market & price currency">
                <select name="marketCurrency" defaultValue={defaultMarketCurrency} className={adminInputClass}>
                  {markets.map((market) => {
                    const codes = marketCurrenciesByMarket.get(market.id) ?? [market.base_currency_code];
                    return (
                      <optgroup key={market.id} label={`${market.name} (${market.status})`}>
                        {codes.map((code) => (
                          <option key={`${market.id}|${code}`} value={`${market.id}|${code}`}>
                            {market.name} — {code}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </AdminField>
              <AdminField label="Pricing rule" hint="Leave on auto to resolve most-specific active rule (variant > product > category > market > global).">
                <select name="ruleId" defaultValue={preview?.rule.id ?? ""} className={adminInputClass}>
                  <option value="">Auto-resolve active rule</option>
                  {(rulesRes.data ?? []).map((rule) => (
                    <option key={rule.id} value={rule.id}>
                      #{rule.version} {rule.name} ({rule.scope} · {rule.method.replaceAll("_", " ")})
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label={`Quantity (MOQ ${source.moq})`}>
                <input
                  name="quantity"
                  required
                  inputMode="numeric"
                  defaultValue={previewInputs?.quantity ?? source.moq}
                  className={adminInputClass}
                />
              </AdminField>
            </div>
            <p className="text-[11px] text-pure/45">
              Amounts below are in {reporting.code} major units. Basis points: 100 bps = 1%. Duty/tax
              rates must reflect real configured obligations — never invent legal rates. Freight and
              shipping values must be real quotations or verified estimates.
            </p>
            <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-4">
              <AdminField label="China domestic shipping">
                <input
                  name="chinaDomesticShipping"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "chinaDomesticShippingMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="International freight">
                <input
                  name="internationalFreight"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "internationalFreightMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Volumetric shipping">
                <input
                  name="volumetricShipping"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "volumetricShippingMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Insurance fixed">
                <input
                  name="insuranceFixed"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "insuranceMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Insurance bps">
                <input
                  name="insuranceBps"
                  inputMode="numeric"
                  defaultValue={previewInputs?.insuranceBasisPoints ?? 0}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Duties/taxes fixed">
                <input
                  name="dutiesFixed"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "dutiesTaxesMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Duties/taxes bps">
                <input
                  name="dutiesBps"
                  inputMode="numeric"
                  defaultValue={previewInputs?.dutiesTaxesBasisPoints ?? 0}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Clearing costs">
                <input
                  name="clearingCosts"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "clearingCostsMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Local last-mile delivery">
                <input
                  name="localLastMile"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "localLastMileMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Payment processing fee bps">
                <input
                  name="paymentFeeBps"
                  inputMode="numeric"
                  defaultValue={previewInputs?.paymentProcessingFeeBasisPoints ?? 0}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Payment processing fixed">
                <input
                  name="paymentFeeFixed"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "paymentProcessingFixedMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Service fee bps">
                <input
                  name="serviceFeeBps"
                  inputMode="numeric"
                  defaultValue={previewInputs?.serviceFeeBasisPoints ?? 0}
                  className={adminInputClass}
                />
              </AdminField>
              <AdminField label="Service fee fixed">
                <input
                  name="serviceFeeFixed"
                  inputMode="decimal"
                  defaultValue={prefillFromInputs(previewInputs, "serviceFeeFixedMinor", reportingExp)}
                  className={adminInputClass}
                />
              </AdminField>
            </div>
            <button type="submit" className={adminButtonClass}>
              Calculate landed cost & selling price
            </button>
          </form>
        )}

        {preview ? (
          <div className="mt-6 space-y-4 border-t border-white/[0.07] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-pure">
                Pricing preview · {preview.marketName} ({preview.currencyCode})
              </h3>
              <span className="text-[11px] text-pure/45">
                Calculated {formatDateTime(preview.calculatedAt)} · Rule #{preview.rule.version}{" "}
                {preview.rule.name} ({preview.rule.method.replaceAll("_", " ")})
              </span>
            </div>
            <div className="grid gap-3 text-[11px] sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="text-pure/40 uppercase">Supplier → {preview.reportingCurrencyCode}</p>
                <p className="mt-1 text-pure/85">
                  {preview.fx.supplierToReporting.rawRate} · buffer{" "}
                  {preview.fx.supplierToReporting.bufferBasisPoints} bps
                </p>
                <p className="text-pure/45">
                  {preview.fx.supplierToReporting.source} ·{" "}
                  {formatDateTime(preview.fx.supplierToReporting.effectiveAt)}
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="text-pure/40 uppercase">
                  {preview.reportingCurrencyCode} → {preview.currencyCode}
                </p>
                <p className="mt-1 text-pure/85">
                  {preview.fx.reportingToMarket.rawRate} · buffer{" "}
                  {preview.fx.reportingToMarket.bufferBasisPoints} bps
                </p>
                <p className="text-pure/45">
                  {preview.fx.reportingToMarket.source} ·{" "}
                  {formatDateTime(preview.fx.reportingToMarket.effectiveAt)}
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="text-pure/40 uppercase">Margin protection</p>
                <p className="mt-1 text-pure/85">
                  Alert below {preview.rule.marginAlertThresholdBasisPoints} bps (
                  {(preview.rule.marginAlertThresholdBasisPoints / 100).toFixed(2)}%)
                </p>
                <p className="text-pure/45">
                  Minimum margin:{" "}
                  {preview.rule.minimumMarginBasisPoints === null
                    ? "not set"
                    : `${preview.rule.minimumMarginBasisPoints} bps`}
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="text-pure/40 uppercase">Quantity</p>
                <p className="mt-1 text-pure/85">{String(previewInputs?.quantity ?? "—")} units</p>
                <p className="text-pure/45">
                  Promo discount: {preview.rule.promotionalDiscountBasisPoints} bps
                </p>
              </div>
            </div>

            <AdminTable
              headers={[
                "Supplier SKU",
                "Supplier unit",
                "Landed cost",
                "Cost in market ccy",
                "Selling price",
                "Compare-at",
                "Gross margin",
                "Markup",
                "Flags",
              ]}
              minWidthClass="min-w-[980px]"
            >
              {preview.variants.map((variant) => (
                <tr key={variant.supplierSku}>
                  <td className="px-4 py-3 font-mono text-[11px] text-pure/80">
                    {variant.supplierSku}
                    <span className="block text-[10px] text-pure/45">
                      {variant.supplierVariantName} · v{variant.costVersion}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-pure/80">
                    {supplierCurrencyMeta
                      ? formatMoney(BigInt(variant.supplierPriceMinor), supplierCurrencyMeta)
                      : variant.supplierPriceMinor}
                  </td>
                  <td className="px-4 py-3 text-pure/80">
                    {formatMoney(BigInt(variant.landedCost.totalLandedCostMinor), reporting)}
                  </td>
                  <td className="px-4 py-3 text-pure/80">
                    {marketCurrencyMeta
                      ? formatMoney(BigInt(variant.costInMarketCurrencyMinor), marketCurrencyMeta)
                      : variant.costInMarketCurrencyMinor}
                  </td>
                  <td className="px-4 py-3 font-semibold text-pure">
                    {marketCurrencyMeta
                      ? formatMoney(BigInt(variant.sellingPriceMinor), marketCurrencyMeta)
                      : variant.sellingPriceMinor}
                  </td>
                  <td className="px-4 py-3 text-pure/65">
                    {variant.compareAtPriceMinor && marketCurrencyMeta
                      ? formatMoney(BigInt(variant.compareAtPriceMinor), marketCurrencyMeta)
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-pure/85">
                    {(variant.marginBasisPoints / 100).toFixed(2)}%
                  </td>
                  <td className="px-4 py-3 text-pure/75">
                    {(variant.markupBasisPoints / 100).toFixed(2)}%
                  </td>
                  <td className="max-w-[240px] px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {variant.belowMinimumMargin ? (
                        <StatusPill status="below minimum margin" tone="red" />
                      ) : null}
                      {variant.belowAlertThreshold ? (
                        <StatusPill status="below alert threshold" tone="amber" />
                      ) : null}
                      {(variant.warnings ?? []).length === 0 && !variant.belowMinimumMargin && !variant.belowAlertThreshold ? (
                        <StatusPill status="within thresholds" tone="green" />
                      ) : null}
                    </div>
                    {(variant.warnings ?? []).length > 0 ? (
                      <p className="mt-1 text-[10px] leading-4 text-amber-200/80">
                        {variant.warnings.join(" ")}
                      </p>
                    ) : null}
                  </td>
                </tr>
              ))}
            </AdminTable>

            <details className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <summary className="cursor-pointer text-xs font-semibold text-goldlight">
                Private landed-cost breakdown (internal only)
              </summary>
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                {preview.variants.map((variant) => (
                  <div key={variant.supplierSku}>
                    <p className="mb-2 font-mono text-[11px] text-pure/60">{variant.supplierSku}</p>
                    <div className="space-y-1">
                      {variant.landedCost.lines.map((line) => (
                        <div
                          key={line.key}
                          className="flex items-center justify-between gap-3 text-[11px]"
                        >
                          <span className="text-pure/60">{line.label}</span>
                          <span className="text-pure/85">
                            {formatMoney(BigInt(line.amountMinor), reporting)}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-1 text-[11px] font-semibold">
                        <span className="text-pure/75">Total landed cost</span>
                        <span className="text-pure">
                          {formatMoney(BigInt(variant.landedCost.totalLandedCostMinor), reporting)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          </div>
        ) : null}
      </AdminCard>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <AdminCard
          title="Approval & publication"
          description="Approval creates/updates a draft product with inactive market prices and explicit price snapshots. Publishing is a separate, deliberate action."
        >
          {["priced", "approved", "published"].includes(source.staging_status) && preview ? (
            <div className="space-y-4">
              {hasMarginWarning ? (
                <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-100">
                  One or more variants are below the configured margin alert threshold or minimum
                  margin. Approval requires explicit confirmation and a short note. Prices and
                  thresholds are not changed automatically.
                </p>
              ) : null}
              <form action={approveStagingAction} className="space-y-3">
                <input type="hidden" name="sourceId" value={source.id} />
                <label className="flex items-start gap-2 text-[11px] text-pure/70">
                  <input type="checkbox" name="confirmBelowThreshold" className="mt-0.5" />
                  <span>
                    Confirm approval even if margins are below threshold (only needed when flagged
                    above).
                  </span>
                </label>
                <AdminField label="Approval note (required for margin exceptions)">
                  <input
                    name="approvalNote"
                    maxLength={500}
                    className={adminInputClass}
                    placeholder="Reason / approval reference"
                  />
                </AdminField>
                <button type="submit" className={adminButtonClass}>
                  {source.staging_status === "published"
                    ? "Approve explicit price revision"
                    : source.imported_product_id
                      ? "Re-approve & refresh price snapshot"
                      : "Approve product & price snapshot"}
                </button>
                <p className="text-[11px] leading-5 text-pure/45">
                  {source.staging_status === "published"
                    ? "This import is already published. Approval explicitly writes the newly calculated price snapshot to the active market price; nothing changes until you submit."
                    : "Approval creates or updates the draft product and maps variants/SKUs. Market prices stay inactive and the product stays unpublished until you publish separately."}
                </p>
              </form>

              {source.staging_status === "approved" && source.imported_product_id ? (
                <form action={publishStagingAction} className="border-t border-white/[0.07] pt-4">
                  <input type="hidden" name="sourceId" value={source.id} />
                  <button type="submit" className={adminButtonClass}>
                    Publish approved product to storefront
                  </button>
                  <p className="mt-2 text-[11px] leading-5 text-pure/45">
                    Publishing sets the product active and activates this market&apos;s approved
                    prices. Other markets remain unaffected until separately priced and approved.
                  </p>
                </form>
              ) : null}
              {source.staging_status === "published" ? (
                <p className="text-[11px] text-emerald-300">
                  Published {formatDateTime(source.published_at)}. The approved market price snapshot
                  is active for {preview.marketName} ({preview.currencyCode}).
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-xs leading-5 text-pure/50">
              Run and review the pricing calculator before approval. Current status:{" "}
              {source.staging_status.replaceAll("_", " ")}.
            </p>
          )}

          {!isClosed && source.staging_status !== "published" ? (
            <form action={rejectStagingAction} className="mt-5 border-t border-white/[0.07] pt-4">
              <input type="hidden" name="sourceId" value={source.id} />
              <AdminField label="Rejection reason (optional)">
                <input name="reason" maxLength={500} className={adminInputClass} />
              </AdminField>
              <button type="submit" className={`${adminGhostButtonClass} mt-3`}>
                Reject import
              </button>
            </form>
          ) : null}
        </AdminCard>

        <AdminCard
          title="Margin alerts & calculation history"
          description="Alerts are created when FX or supplier-price changes reduce estimated margin below configured thresholds. Approved retail prices are never silently changed."
        >
          <AdminTable
            headers={["Raised", "Currency", "Current / estimate", "Margin vs threshold", "Status"]}
            empty="No margin alerts for this import."
            minWidthClass="min-w-[520px]"
          >
            {(alertsRes.data ?? []).map((alert) => {
              const meta = currencyMetaByCode.get(alert.currency_code);
              return (
                <tr key={alert.id}>
                  <td className="px-3 py-2 align-top text-pure/55">
                    {formatDateTime(alert.created_at)}
                    <span className="mt-1 block max-w-[260px] text-[10px] leading-4 text-pure/45">
                      {alert.reason}
                    </span>
                  </td>
                  <td className="px-3 py-2 align-top text-pure/70">{alert.currency_code}</td>
                  <td className="px-3 py-2 align-top text-pure/75">
                    {meta && alert.current_price_minor !== null
                      ? formatMoney(BigInt(alert.current_price_minor), meta)
                      : (alert.current_price_minor ?? "—")}
                    <span className="block text-[10px] text-pure/45">
                      est.{" "}
                      {meta && alert.estimated_price_minor !== null
                        ? formatMoney(BigInt(alert.estimated_price_minor), meta)
                        : (alert.estimated_price_minor ?? "—")}
                    </span>
                  </td>
                  <td className="px-3 py-2 align-top text-pure/75">
                    {(alert.margin_basis_points / 100).toFixed(2)}% /{" "}
                    {(alert.threshold_basis_points / 100).toFixed(2)}%
                  </td>
                  <td className="px-3 py-2 align-top">
                    <StatusPill
                      status={alert.status}
                      tone={alert.status === "open" ? "amber" : alert.status === "resolved" ? "green" : "neutral"}
                    />
                  </td>
                </tr>
              );
            })}
          </AdminTable>

          <div className="mt-4">
            <AdminTable
              headers={["Version", "Quantity", "Supplier price", "FX", "Landed total", "Calculated"]}
              empty="No cost calculations stored yet."
              minWidthClass="min-w-[560px]"
            >
              {(costCalcsRes.data ?? []).map((calc) => (
                <tr key={calc.id}>
                  <td className="px-3 py-2 text-pure/75">v{calc.cost_version}</td>
                  <td className="px-3 py-2 text-pure/70">{calc.quantity}</td>
                  <td className="px-3 py-2 text-pure/75">
                    {calc.supplier_currency_code} {calc.supplier_unit_price_minor} (minor)
                  </td>
                  <td className="px-3 py-2 text-pure/70">
                    {String(calc.supplier_fx_rate_to_reporting)}
                    <span className="block text-[10px] text-pure/40">{calc.supplier_fx_source}</span>
                  </td>
                  <td className="px-3 py-2 text-pure/75">
                    {formatMoney(BigInt(calc.total_landed_cost_minor), reporting)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-pure/50">
                    {formatDateTime(calc.calculated_at)}
                  </td>
                </tr>
              ))}
            </AdminTable>
          </div>
        </AdminCard>
      </div>
    </div>
  );
}
