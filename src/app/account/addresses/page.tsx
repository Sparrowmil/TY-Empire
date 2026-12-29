import { redirect } from "next/navigation";
import { AddressForm } from "@/components/account/address-form";
import { AccountShell } from "@/components/layout/account-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { deleteAddressAction, setDefaultAddressAction } from "@/app/account/actions";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AccountAddressesPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/account/addresses");
  const { notice, error } = await searchParams;

  const supabase = await createClient();
  const { data: addresses } = await supabase
    .from("addresses")
    .select("*")
    .eq("user_id", user.id)
    .order("is_default", { ascending: false });

  const rows = addresses ?? [];

  return (
    <AccountShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-medium text-charcoal">
            Saved Addresses
          </h1>
          <p className="mt-2 text-sm text-stone">
            Manage Nigerian delivery addresses used during checkout.
          </p>
        </div>
      </div>

      {notice ? (
        <p className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      <details open={rows.length === 0} className="group mt-8 rounded-2xl border border-line bg-pure">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4">
          <span className="font-serif text-2xl text-charcoal">Add a Delivery Address</span>
          <span className="rounded-full bg-espresso px-4 py-2 text-[11px] font-semibold text-pure transition-colors group-open:bg-charcoal">
            + New Address
          </span>
        </summary>
        <div className="border-t border-line px-5 py-5">
          <AddressForm />
        </div>
      </details>

      <div className="mt-8">
        {rows.length === 0 ? (
          <EmptyState
            title="No saved addresses"
            description="Add your first Nigerian delivery address so it can be selected at checkout."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {rows.map((addr) => (
              <div
                key={addr.id}
                className={`rounded-2xl border p-5 text-sm ${
                  addr.is_default ? "border-charcoal bg-ivory/40" : "border-line bg-pure"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-charcoal">
                      {addr.label || addr.recipient_name}
                    </p>
                    <p className="mt-1 text-stone">{addr.recipient_name}</p>
                    <p className="text-stone">{addr.street_line_1}</p>
                    {addr.street_line_2 ? <p className="text-stone">{addr.street_line_2}</p> : null}
                    {addr.landmark ? <p className="text-xs text-stone">Landmark: {addr.landmark}</p> : null}
                    <p className="text-stone">
                      {addr.city}{addr.lga ? `, ${addr.lga}` : ""}, {addr.state}
                      {addr.postal_code ? ` ${addr.postal_code}` : ""}
                    </p>
                    <p className="mt-1 text-xs text-stone">{addr.phone}</p>
                  </div>
                  {addr.is_default ? (
                    <span className="shrink-0 rounded-full bg-champagne/50 px-2.5 py-1 text-[10px] font-semibold text-espresso uppercase">
                      Default
                    </span>
                  ) : null}
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {!addr.is_default ? (
                    <form action={setDefaultAddressAction}>
                      <input type="hidden" name="addressId" value={addr.id} />
                      <button
                        type="submit"
                        className="rounded-full border border-line px-3 py-1.5 text-[10px] font-semibold tracking-[0.08em] text-charcoal uppercase transition-colors hover:border-charcoal"
                      >
                        Set Default
                      </button>
                    </form>
                  ) : null}
                  <form action={deleteAddressAction}>
                    <input type="hidden" name="addressId" value={addr.id} />
                    <button
                      type="submit"
                      className="rounded-full border border-red-200 px-3 py-1.5 text-[10px] font-semibold tracking-[0.08em] text-red-700 uppercase transition-colors hover:bg-red-50"
                    >
                      Delete
                    </button>
                  </form>
                </div>

                <details className="mt-4 border-t border-line/70 pt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-bronze">
                    Edit address
                  </summary>
                  <div className="mt-4">
                    <AddressForm address={addr} />
                  </div>
                </details>
              </div>
            ))}
          </div>
        )}
      </div>
    </AccountShell>
  );
}
