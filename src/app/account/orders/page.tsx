import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountShell } from "@/components/layout/account-shell";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/constants";
import { formatNgn } from "@/lib/money";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AccountOrdersPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/account/orders");

  const supabase = await createClient();
  const { data: orders } = await supabase
    .from("orders")
    .select("id, order_number, order_type, status, payment_status, total_kobo, amount_paid_kobo, created_at")
    .eq("customer_id", user.id)
    .order("created_at", { ascending: false });

  return (
    <AccountShell>
      <h1 className="font-serif text-4xl font-medium text-charcoal">My Orders</h1>
      <p className="mt-2 text-sm text-stone">
        Unified order history covering ready-stock and import-on-demand purchases.
      </p>

      <div className="mt-8">
        {!orders || orders.length === 0 ? (
          <EmptyState
            title="No orders yet"
            description="Once you place an order, you can review payment status, balances, and delivery milestones here."
            actionLabel="Browse Shop"
            actionHref="/shop"
          />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-pure">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/60 text-[11px] font-semibold tracking-[0.14em] text-stone uppercase">
                <tr>
                  <th className="px-5 py-3">Order</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Payment</th>
                  <th className="px-5 py-3 text-right">Total</th>
                  <th className="px-5 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="px-5 py-4">
                      <p className="font-medium text-charcoal">{order.order_number}</p>
                      <p className="mt-0.5 text-[11px] text-stone">
                        {new Date(order.created_at).toLocaleDateString("en-NG", { dateStyle: "medium" })}
                      </p>
                    </td>
                    <td className="px-5 py-4 capitalize text-stone">{order.order_type.replaceAll("_", " ")}</td>
                    <td className="px-5 py-4">
                      <Badge>{ORDER_STATUS_LABELS[order.status] ?? order.status}</Badge>
                    </td>
                    <td className="px-5 py-4">
                      <Badge variant={order.payment_status === "paid" ? "ready" : "warning"}>
                        {PAYMENT_STATUS_LABELS[order.payment_status] ?? order.payment_status}
                      </Badge>
                    </td>
                    <td className="px-5 py-4 text-right font-semibold text-charcoal">
                      {formatNgn(order.total_kobo)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        href={`/account/orders/${order.id}`}
                        className="text-xs font-semibold text-bronze underline underline-offset-2 hover:text-charcoal"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AccountShell>
  );
}
