import { Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/layout/admin-shell";
import {
  ORDER_STATUS_LABELS,
  SOURCING_STATUS_LABELS,
} from "@/lib/constants";
import { formatNgn } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

function sanitizeTerm(input: string): string {
  return input
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export default async function AdminSearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const term = sanitizeTerm(q);
  const supabase = await createClient();

  let orders: { id: string; order_number: string; customer_email: string; total_kobo: number; status: string }[] = [];
  let products: { id: string; name: string; slug: string; brand: string | null }[] = [];
  let requests: { id: string; request_number: string; product_name: string; status: string }[] = [];
  let customers: { id: string; full_name: string | null; email: string | null }[] = [];
  let suppliers: { id: string; name: string; country_code: string }[] = [];

  if (term) {
    const like = `%${term}%`;
    const [ordersRes, productsRes, requestsRes, customersRes, suppliersRes] =
      await Promise.all([
        supabase
          .from("orders")
          .select("id, order_number, customer_email, total_kobo, status")
          .or(`order_number.ilike.${like},customer_email.ilike.${like}`)
          .order("created_at", { ascending: false })
          .limit(10),
        supabase
          .from("products")
          .select("id, name, slug, brand")
          .or(`name.ilike.${like},brand.ilike.${like}`)
          .order("name", { ascending: true })
          .limit(10),
        supabase
          .from("sourcing_requests")
          .select("id, request_number, product_name, status")
          .or(`request_number.ilike.${like},product_name.ilike.${like}`)
          .order("created_at", { ascending: false })
          .limit(10),
        supabase
          .from("customer_profiles")
          .select("id, full_name, email")
          .or(`full_name.ilike.${like},email.ilike.${like}`)
          .order("created_at", { ascending: false })
          .limit(10),
        supabase
          .from("suppliers")
          .select("id, name, country_code")
          .ilike("name", like)
          .limit(10),
      ]);

    orders = (ordersRes.data ?? []) as typeof orders;
    products = (productsRes.data ?? []) as typeof products;
    requests = (requestsRes.data ?? []) as typeof requests;
    customers = (customersRes.data ?? []) as typeof customers;
    suppliers = (suppliersRes.data ?? []) as typeof suppliers;
  }

  const totalResults =
    orders.length + products.length + requests.length + customers.length + suppliers.length;

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.2em] text-goldlight uppercase">
            Admin Search
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-pure sm:text-[28px]">
            {term ? `Results for “${term}”` : "Search operational records"}
          </h1>
          <p className="mt-1.5 text-sm text-pure/55">
            Search live orders, products, import requests, customers and suppliers.
          </p>
        </div>

        <form
          action="/admin/search"
          role="search"
          className="flex h-12 items-center gap-2.5 rounded-full border border-white/10 bg-[#171412] px-4"
        >
          <Search className="h-4 w-4 shrink-0 text-goldlight" strokeWidth={1.8} />
          <input
            type="search"
            name="q"
            defaultValue={term}
            autoFocus
            placeholder="Search order numbers, products, customers, suppliers..."
            className="w-full bg-transparent text-sm text-pure placeholder:text-pure/35 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-full bg-goldlight px-4 py-2 text-xs font-semibold text-onyx transition-colors hover:bg-champagne"
          >
            Search
          </button>
        </form>

        {!term ? (
          <div className="rounded-2xl border border-dashed border-white/10 bg-[#171412] p-10 text-center text-sm text-pure/50">
            Enter a search term to query live operational records.
          </div>
        ) : totalResults === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 bg-[#171412] p-10 text-center">
            <p className="text-sm font-medium text-pure/70">No matching records</p>
            <p className="mt-1 text-xs text-pure/40">
              No orders, products, import requests, customers or suppliers match this term.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-pure/45">{totalResults} matching record(s)</p>

            <ResultSection title="Orders" count={orders.length} viewHref="/admin/modules/orders">
              {orders.map((order) => (
                <ResultRow
                  key={order.id}
                  primary={order.order_number}
                  secondary={`${order.customer_email} · ${formatNgn(order.total_kobo)}`}
                  badge={ORDER_STATUS_LABELS[order.status] ?? order.status}
                />
              ))}
            </ResultSection>

            <ResultSection title="Products" count={products.length} viewHref="/admin/modules/products">
              {products.map((product) => (
                <ResultRow
                  key={product.id}
                  primary={product.name}
                  secondary={product.brand ?? "TY Curated"}
                  href={`/product/${product.slug}`}
                  linkLabel="View product"
                />
              ))}
            </ResultSection>

            <ResultSection
              title="Import Requests"
              count={requests.length}
              viewHref="/admin/modules/import-requests"
            >
              {requests.map((request) => (
                <ResultRow
                  key={request.id}
                  primary={`${request.request_number} · ${request.product_name}`}
                  badge={SOURCING_STATUS_LABELS[request.status] ?? request.status}
                />
              ))}
            </ResultSection>

            <ResultSection title="Customers" count={customers.length} viewHref="/admin/modules/customers">
              {customers.map((customer) => (
                <ResultRow
                  key={customer.id}
                  primary={customer.full_name ?? "Unnamed customer"}
                  secondary={customer.email ?? "No email on profile"}
                />
              ))}
            </ResultSection>

            <ResultSection title="Suppliers" count={suppliers.length} viewHref="/admin/modules/suppliers">
              {suppliers.map((supplier) => (
                <ResultRow
                  key={supplier.id}
                  primary={supplier.name}
                  secondary={supplier.country_code}
                />
              ))}
            </ResultSection>
          </div>
        )}
      </div>
    </AdminShell>
  );
}

function ResultSection({
  title,
  count,
  viewHref,
  children,
}: {
  title: string;
  count: number;
  viewHref: string;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#171412] p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-pure">
          {title} <span className="font-normal text-pure/40">({count})</span>
        </h2>
        <Link href={viewHref} className="text-[11px] text-goldlight hover:underline">
          Open module
        </Link>
      </div>
      <div className="mt-3 divide-y divide-white/[0.06]">{children}</div>
    </section>
  );
}

function ResultRow({
  primary,
  secondary,
  badge,
  href,
  linkLabel,
}: {
  primary: string;
  secondary?: string;
  badge?: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-pure">{primary}</p>
        {secondary ? <p className="mt-0.5 truncate text-[11px] text-pure/45">{secondary}</p> : null}
      </div>
      {badge ? (
        <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] text-pure/65">
          {badge}
        </span>
      ) : null}
      {href && linkLabel ? (
        <Link href={href} className="shrink-0 text-[11px] text-goldlight hover:underline">
          {linkLabel}
        </Link>
      ) : null}
    </div>
  );
}
