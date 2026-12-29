import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AdminCard,
  AdminModuleHeader,
  AdminNotice,
  AdminTable,
  StatusPill,
  adminButtonClass,
  adminGhostButtonClass,
  formatDateTime,
  statusTone,
} from "@/components/admin/admin-ui";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return value?.trim() ?? "";
}

export default async function SupplierImportsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await io();
  const user = await getAuthenticatedUser();
  if (!user) redirect("/admin/login?next=/admin/supplier-hub/imports");

  const params = await searchParams;
  const notice = first(params.notice);
  const error = first(params.error);
  const providerFilter = first(params.provider);
  const statusFilter = first(params.status);

  const supabase = await createClient();
  let query = supabase
    .from("supplier_product_sources")
    .select(
      "id, provider_key, source_marketplace, supplier_store_identifier, supplier_store_name, supplier_product_id, original_name, translated_name, supplier_currency_code, supplier_unit_price_minor, moq, staging_status, imported_product_id, updated_at",
    )
    .order("updated_at", { ascending: false })
    .limit(200);
  if (providerFilter) query = query.eq("provider_key", providerFilter);
  if (statusFilter) {
    query = query.eq(
      "staging_status",
      statusFilter as "staged" | "in_review" | "translated" | "priced" | "approved" | "published" | "rejected" | "archived",
    );
  }

  const [{ data: sources }, { data: integrations }] = await Promise.all([
    query,
    supabase.from("supplier_integrations").select("provider_key, display_name").order("provider_key"),
  ]);

  const rows = sources ?? [];
  const counts = rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.staging_status] = (acc[row.staging_status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <AdminModuleHeader
        eyebrow="Global Supplier Hub"
        title="Import Staging"
        description="Every imported supplier product stays staged until reviewed, translated, priced, approved and explicitly published. Duplicate marketplace product/store combinations are prevented."
        actions={
          <Link href="/admin/supplier-hub/discovery" className={adminButtonClass}>
            New discovery / URL import
          </Link>
        }
      />
      <AdminNotice notice={notice} error={error} />

      <AdminCard
        title="Staging pipeline"
        description={`${rows.length} record(s) shown. ${Object.entries(counts)
          .map(([status, count]) => `${count} ${status.replaceAll("_", " ")}`)
          .join(" · ") || "No staged imports yet."}`}
      >
        <form
          method="get"
          action="/admin/supplier-hub/imports"
          className="mb-4 flex flex-wrap items-end gap-3"
        >
          <label className="block">
            <span className="block text-[10px] font-semibold tracking-[0.14em] text-pure/50 uppercase">
              Marketplace
            </span>
            <select
              name="provider"
              defaultValue={providerFilter}
              className="mt-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-pure focus:border-goldlight/60 focus:outline-none"
            >
              <option value="">All marketplaces</option>
              {(integrations ?? []).map((row) => (
                <option key={row.provider_key} value={row.provider_key}>
                  {row.display_name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-[10px] font-semibold tracking-[0.14em] text-pure/50 uppercase">
              Status
            </span>
            <select
              name="status"
              defaultValue={statusFilter}
              className="mt-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-pure focus:border-goldlight/60 focus:outline-none"
            >
              <option value="">All statuses</option>
              {["staged", "in_review", "priced", "approved", "published", "rejected", "archived"].map(
                (status) => (
                  <option key={status} value={status}>
                    {status.replaceAll("_", " ")}
                  </option>
                ),
              )}
            </select>
          </label>
          <button type="submit" className={adminButtonClass}>
            Filter
          </button>
          <Link href="/admin/supplier-hub/imports" className={adminGhostButtonClass}>
            Reset
          </Link>
        </form>

        <AdminTable
          headers={[
            "Product",
            "Marketplace / store",
            "Product ID",
            "Supplier price / MOQ",
            "Status",
            "Updated",
            "",
          ]}
          empty="No staged imports yet. Use Product Discovery to stage a supplier URL."
        >
          {rows.map((row) => (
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
                <p className="text-[10px] text-pure/45">
                  {row.supplier_store_name || row.supplier_store_identifier}
                </p>
              </td>
              <td className="px-4 py-3 align-top font-mono text-[11px] text-pure/70">
                {row.supplier_product_id}
              </td>
              <td className="px-4 py-3 align-top">
                <p className="text-pure/85">
                  {row.supplier_currency_code} {row.supplier_unit_price_minor} (minor)
                </p>
                <p className="text-[10px] text-pure/45">MOQ {row.moq}</p>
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
