import { redirect } from "next/navigation";
import { updateProfileAction } from "@/app/account/actions";
import { AccountShell } from "@/components/layout/account-shell";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { getActiveMarkets } from "@/lib/server/services/markets";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

const inputClass =
  "w-full rounded-xl border border-line bg-white/70 px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none";
const labelClass =
  "mb-1.5 block text-[11px] font-semibold tracking-[0.12em] text-charcoal uppercase";

export default async function AccountProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/account/profile");
  const { notice, error } = await searchParams;

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("customer_profiles")
    .select("first_name, last_name, full_name, email, phone, account_status, marketing_consent, preferred_market_id")
    .eq("id", user.id)
    .maybeSingle();
  const markets = await getActiveMarkets();

  const fullName =
    profile?.full_name ||
    `${profile?.first_name ?? ""} ${profile?.last_name ?? ""}`.trim();
  const fallbackName = fullName.split(/\s+/);
  const firstName = profile?.first_name || fallbackName[0] || "";
  const lastName = profile?.last_name || fallbackName.slice(1).join(" ") || "";

  return (
    <AccountShell>
      <h1 className="font-serif text-4xl font-medium text-charcoal">Profile</h1>
      <p className="mt-2 text-sm text-stone">
        Update your contact details and communication preferences.
      </p>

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

      <form action={updateProfileAction} className="mt-8 space-y-5 rounded-2xl border border-line bg-pure p-6">
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>First Name *</span>
            <input name="firstName" required defaultValue={firstName} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Last Name *</span>
            <input name="lastName" required defaultValue={lastName} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Email</span>
            <input value={user.email ?? ""} disabled className={`${inputClass} opacity-60`} />
          </label>
          <label className="block">
            <span className={labelClass}>Phone</span>
            <input
              name="phone"
              defaultValue={profile?.phone ?? ""}
              placeholder="+2348012345678"
              className={inputClass}
            />
          </label>
        </div>
        <label className="block">
          <span className={labelClass}>Shopping Market Preference</span>
          <select
            name="preferredMarketId"
            defaultValue={profile?.preferred_market_id ?? ""}
            className={inputClass}
          >
            <option value="">No saved preference (use site selection)</option>
            {markets.map((market) => (
              <option key={market.id} value={market.id}>
                {market.name} · {market.baseCurrencyCode}
              </option>
            ))}
          </select>
          <span className="mt-1.5 block text-[11px] leading-5 text-stone">
            Used to set your default display currency and prices. Checkout delivery destination still determines shipping, tax and available payment methods. Network-based country hints are advisory only.
          </span>
        </label>
        <label className="flex items-start gap-2.5 text-xs leading-5 text-charcoal">
          <input
            type="checkbox"
            name="marketingConsent"
            defaultChecked={profile?.marketing_consent ?? false}
            className="mt-0.5 h-4 w-4 accent-espresso"
          />
          Send me new arrivals, seasonal edits, and international sourcing dispatches.
        </label>
        <dl className="grid gap-4 border-t border-line pt-5 text-xs sm:grid-cols-2">
          <div>
            <dt className="font-semibold tracking-[0.1em] text-stone uppercase">Account Status</dt>
            <dd className="mt-1 capitalize text-charcoal">{profile?.account_status ?? "active"}</dd>
          </div>
          <div>
            <dt className="font-semibold tracking-[0.1em] text-stone uppercase">Email Verification</dt>
            <dd className="mt-1 text-charcoal">
              {user.email_confirmed_at ? "Verified" : "Pending verification"}
            </dd>
          </div>
        </dl>
        <button
          type="submit"
          className="inline-flex items-center justify-center rounded-full bg-espresso px-6 py-2.5 text-xs font-semibold text-pure transition-colors hover:bg-charcoal"
        >
          Save Profile
        </button>
      </form>
    </AccountShell>
  );
}
