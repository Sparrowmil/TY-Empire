import Link from "next/link";
import type { ReactNode } from "react";
import { buttonStyles } from "@/components/ui/button";

export function EmptyState({
  eyebrow,
  title,
  description,
  actionLabel,
  actionHref,
  icon,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center border border-line bg-pure px-6 py-16 text-center">
      {icon ? <div className="mb-5 text-bronze">{icon}</div> : null}
      {eyebrow ? (
        <p className="mb-2 text-[11px] font-semibold tracking-[0.2em] text-bronze uppercase">
          {eyebrow}
        </p>
      ) : null}
      <h3 className="font-serif text-3xl font-medium text-charcoal">{title}</h3>
      <p className="mt-3 max-w-md text-sm leading-6 text-stone">{description}</p>
      {actionLabel && actionHref ? (
        <Link href={actionHref} className={`mt-7 ${buttonStyles("primary", "md")}`}>
          {actionLabel}
        </Link>
      ) : null}
    </div>
  );
}
