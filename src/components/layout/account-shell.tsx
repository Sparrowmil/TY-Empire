import { Headphones, ShieldCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { logout } from "@/app/account/actions";
import { AccountNav } from "@/components/layout/account-nav";
import { SiteShell } from "@/components/site-shell";
import { BRAND } from "@/lib/constants";
import { isStaffRole, getAuthenticatedUser, getUserRole } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "TY";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export async function AccountShell({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/account");

  const supabase = await createClient();
  const [role, profileRes, unreadRes] = await Promise.all([
    getUserRole(user.id),
    supabase
      .from("customer_profiles")
      .select("full_name, first_name, last_name, avatar_url, account_status")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("is_read", false),
  ]);

  const profile = profileRes.data;
  const displayName =
    profile?.full_name?.trim() ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim() ||
    user.email?.split("@")[0] ||
    "Beauty Lover";
  const email = user.email ?? "";
  const unreadCount = unreadRes.count ?? 0;
  const isVerified =
    Boolean(user.email_confirmed_at) && (profile?.account_status ?? "active") === "active";

  return (
    <SiteShell fullBleed>
      <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* Sidebar */}
          <aside className="overflow-hidden rounded-[24px] border border-line bg-pure shadow-[0_14px_40px_rgba(60,40,25,0.07)] lg:sticky lg:top-[140px] lg:self-start">
            <div className="relative bg-gradient-to-b from-[#2b1e18] via-[#3d2a20] to-[#5a3f2c] px-5 pt-5 pb-16 text-center text-pure">
              <p className="text-left text-[11px] font-semibold tracking-[0.14em] text-pure/85 uppercase">
                My Account
              </p>
              <div className="mx-auto mt-3 grid h-24 w-24 place-items-center overflow-hidden rounded-full border-[4px] border-pure/95 bg-gradient-to-br from-goldlight to-champagne shadow-lg">
                {profile?.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={profile.avatar_url}
                    alt={displayName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="font-serif text-3xl font-semibold text-espresso">
                    {initialsFor(displayName)}
                  </span>
                )}
              </div>
            </div>

            <div className="-mt-9 px-4 pb-4 text-center">
              <p className="font-serif text-[22px] leading-tight text-charcoal">
                Hello, {displayName}
              </p>
              <span
                className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                  isVerified
                    ? "bg-champagne/45 text-espresso"
                    : "bg-ivory text-stone"
                }`}
              >
                <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                {isVerified ? "Verified Customer" : "Customer Account"}
              </span>
              <p className="mt-1.5 truncate text-[11px] text-stone">{email}</p>
            </div>

            <div className="border-t border-line/70 px-3 py-3">
              <AccountNav unreadCount={unreadCount} />
            </div>

            {isStaffRole(role) ? (
              <div className="px-4 pb-3">
                <Link
                  href="/admin"
                  className="flex items-center justify-center gap-2 rounded-xl border border-champagne bg-champagne/25 px-3 py-2.5 text-[11px] font-semibold tracking-[0.12em] text-bronze uppercase transition-colors hover:bg-champagne/40"
                >
                  Admin Console
                </Link>
              </div>
            ) : null}

            <div className="mx-3 mb-3 rounded-2xl bg-[#fbf6ef] p-4">
              <div className="flex items-center gap-2.5">
                <Headphones className="h-5 w-5 text-bronze" strokeWidth={1.7} />
                <h2 className="font-serif text-lg text-charcoal">Need Help?</h2>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-stone">
                Reach our support team for order, sourcing or shipment assistance.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Link
                  href="/contact"
                  className="inline-flex items-center justify-center rounded-full bg-espresso px-2 py-2 text-[10px] font-semibold text-pure transition-colors hover:bg-charcoal"
                >
                  Contact Us
                </Link>
                <a
                  href={BRAND.whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-full bg-[#1f7a54] px-2 py-2 text-[10px] font-semibold text-pure transition-colors hover:bg-[#176042]"
                >
                  WhatsApp
                </a>
                <Link
                  href="/how-it-works"
                  className="col-span-2 inline-flex items-center justify-center rounded-full border border-line bg-pure px-2 py-2 text-[10px] font-semibold text-charcoal transition-colors hover:border-bronze"
                >
                  How It Works
                </Link>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-line/70 px-4 py-3">
              <Link href="/" className="flex items-center gap-2">
                <Image
                  src="/brand/mark.png"
                  alt=""
                  width={167}
                  height={153}
                  className="h-7 w-auto"
                />
                <span className="text-[10px] font-semibold tracking-[0.12em] text-stone uppercase">
                  TY Empire
                </span>
              </Link>
              <form action={logout}>
                <button
                  type="submit"
                  className="rounded-full border border-line px-3 py-1.5 text-[10px] font-semibold tracking-[0.1em] text-charcoal uppercase transition-colors hover:border-charcoal"
                >
                  Sign Out
                </button>
              </form>
            </div>
          </aside>

          {/* Content */}
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </SiteShell>
  );
}
