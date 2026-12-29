import { redirect } from "next/navigation";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/app/account/actions";
import { AccountShell } from "@/components/layout/account-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AccountNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/account/notifications");
  const { notice, error } = await searchParams;

  const supabase = await createClient();
  const { data: notifications } = await supabase
    .from("notifications")
    .select("id, title, body, is_read, created_at, type")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  const rows = notifications ?? [];
  const unreadCount = rows.filter((n) => !n.is_read).length;

  return (
    <AccountShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-medium text-charcoal">
            Notifications
          </h1>
          <p className="mt-2 text-sm text-stone">
            Order confirmations, quotation alerts, payment receipts, and shipment updates.
          </p>
        </div>
        {unreadCount > 0 ? (
          <form action={markAllNotificationsReadAction}>
            <button
              type="submit"
              className="rounded-full border border-line bg-pure px-4 py-2 text-[11px] font-semibold tracking-[0.1em] text-charcoal uppercase transition-colors hover:border-charcoal"
            >
              Mark all read ({unreadCount})
            </button>
          </form>
        ) : null}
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

      <div className="mt-8">
        {rows.length === 0 ? (
          <EmptyState
            title="You are all caught up"
            description="No notifications have been sent to your account yet."
          />
        ) : (
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-pure">
            {rows.map((n) => (
              <div
                key={n.id}
                className={`flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between ${
                  n.is_read ? "" : "bg-champagne/10"
                }`}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold text-charcoal">
                    {!n.is_read ? (
                      <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-bronze" aria-label="Unread" />
                    ) : null}
                    {n.title}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-stone">{n.body}</p>
                  <p className="mt-2 text-[11px] text-stone">
                    {new Date(n.created_at).toLocaleString("en-NG", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </p>
                </div>
                {!n.is_read ? (
                  <form action={markNotificationReadAction}>
                    <input type="hidden" name="notificationId" value={n.id} />
                    <button
                      type="submit"
                      className="shrink-0 rounded-full border border-line px-3 py-1.5 text-[10px] font-semibold tracking-[0.08em] text-charcoal uppercase transition-colors hover:border-charcoal"
                    >
                      Mark Read
                    </button>
                  </form>
                ) : (
                  <span className="shrink-0 text-[10px] font-semibold tracking-[0.1em] text-stone uppercase">
                    Read
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </AccountShell>
  );
}
