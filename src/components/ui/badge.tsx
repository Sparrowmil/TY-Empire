import type { ReactNode } from "react";

type BadgeVariant = "neutral" | "ready" | "import" | "accent" | "warning" | "danger";

const classes: Record<BadgeVariant, string> = {
  neutral: "bg-ivory text-charcoal border-line",
  ready: "bg-emerald-50 text-emerald-900 border-emerald-200",
  import: "bg-champagne/30 text-bronze border-champagne",
  accent: "bg-charcoal text-pure border-charcoal",
  warning: "bg-amber-50 text-amber-900 border-amber-200",
  danger: "bg-red-50 text-red-800 border-red-200",
};

export function Badge({
  children,
  variant = "neutral",
  className = "",
}: {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center border px-2.5 py-1 text-[10px] font-semibold tracking-[0.14em] uppercase ${classes[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
