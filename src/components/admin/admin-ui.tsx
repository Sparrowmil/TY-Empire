import Link from "next/link";
import { Children, type ReactNode } from "react";

export const adminInputClass =
  "w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-pure placeholder:text-pure/35 focus:border-goldlight/60 focus:outline-none";
export const adminLabelClass =
  "block text-[10px] font-semibold tracking-[0.14em] text-pure/50 uppercase";
export const adminButtonClass =
  "inline-flex items-center justify-center rounded-full bg-goldlight px-4 py-2 text-xs font-semibold text-onyx transition-colors hover:bg-champagne disabled:opacity-50";
export const adminGhostButtonClass =
  "inline-flex items-center justify-center rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-pure/80 transition-colors hover:border-goldlight hover:text-goldlight";
export const adminCardClass = "min-w-0 rounded-2xl border border-white/[0.08] bg-[#171412] p-5";

export function AdminModuleHeader({
  eyebrow = "Operations Module",
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-goldlight uppercase">
          {eyebrow}
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-pure sm:text-[28px]">
          {title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-pure/60">{description}</p>
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function AdminNotice({
  notice,
  error,
}: {
  notice?: string;
  error?: string;
}) {
  return (
    <>
      {notice ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </p>
      ) : null}
    </>
  );
}

const PILL_TONES: Record<string, string> = {
  green: "border-emerald-500/25 bg-emerald-500/15 text-emerald-300",
  amber: "border-amber-500/25 bg-amber-500/15 text-amber-200",
  blue: "border-sky-500/25 bg-sky-500/15 text-sky-300",
  red: "border-red-500/25 bg-red-500/15 text-red-300",
  purple: "border-purple-500/25 bg-purple-500/15 text-purple-200",
  neutral: "border-white/10 bg-white/[0.06] text-pure/70",
};

export function StatusPill({
  status,
  tone = "neutral",
}: {
  status: string;
  tone?: keyof typeof PILL_TONES;
}) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${PILL_TONES[tone] ?? PILL_TONES.neutral}`}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}

export function statusTone(status: string): keyof typeof PILL_TONES {
  if (
    ["active", "sent", "accepted", "completed", "delivered", "paid", "succeeded", "processed", "verified"].includes(
      status,
    )
  ) {
    return "green";
  }
  if (
    ["pending_payment", "pending", "draft", "awaiting_customer", "awaiting_payment", "pending_1688_purchase", "quotation_ready", "under_review", "submitted", "preparing", "testing", "requested"].includes(
      status,
    )
  ) {
    return "amber";
  }
  if (["confirmed", "processing", "researching", "in_transit", "shipped", "shipped", "out_for_delivery", "supplier_dispatched"].includes(status)) {
    return "blue";
  }
  if (["rejected", "cancelled", "failed", "suspended", "archived", "returned", "damaged", "damage", "delayed"].includes(status)) {
    return "red";
  }
  if (["refunded", "partially_refunded", "customs_processing", "arrived_nigeria"].includes(status)) {
    return "purple";
  }
  return "neutral";
}

export function AdminCard({
  title,
  description,
  children,
  action,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className={adminCardClass}>
      {title || action ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title ? <h2 className="text-sm font-semibold text-pure">{title}</h2> : null}
            {description ? (
              <p className="mt-1 text-xs leading-5 text-pure/50">{description}</p>
            ) : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function AdminTable({
  headers,
  children,
  empty,
  minWidthClass = "min-w-[720px]",
}: {
  headers: string[];
  children?: ReactNode;
  empty?: string;
  minWidthClass?: string;
}) {
  const hasRows = Children.count(children) > 0;
  return (
    <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
      <table className={`w-full ${minWidthClass} text-left text-xs`}>
        <thead className="bg-white/[0.03]">
          <tr>
            {headers.map((header) => (
              <th
                key={header}
                className="whitespace-nowrap px-4 py-3 text-[10px] font-semibold tracking-[0.14em] text-pure/45 uppercase"
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">{children}</tbody>
      </table>
      {!hasRows ? (
        <p className="px-4 py-8 text-center text-xs text-pure/45">
          {empty ?? "No live database records yet."}
        </p>
      ) : null}
    </div>
  );
}

export function AdminField({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className={adminLabelClass}>{label}</span>
      <span className="mt-1.5 block">{children}</span>
      {hint ? <span className="mt-1 block text-[10px] leading-4 text-pure/40">{hint}</span> : null}
    </label>
  );
}

export function AdminBackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className={adminGhostButtonClass}>
      {label}
    </Link>
  );
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-NG", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
