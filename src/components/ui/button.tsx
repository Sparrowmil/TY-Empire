import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const variantClasses: Record<Variant, string> = {
  primary:
    "bg-charcoal text-pure hover:bg-charcoal/90 border border-charcoal",
  secondary:
    "bg-champagne text-charcoal hover:bg-champagne/85 border border-champagne",
  outline:
    "bg-transparent text-charcoal border border-charcoal/25 hover:border-charcoal hover:bg-pure/60",
  ghost:
    "bg-transparent text-charcoal hover:bg-charcoal/5 border border-transparent",
  danger:
    "bg-red-700 text-pure hover:bg-red-800 border border-red-700",
};

const sizeClasses: Record<Size, string> = {
  sm: "px-4 py-2 text-xs tracking-[0.12em]",
  md: "px-6 py-3 text-xs tracking-[0.14em]",
  lg: "px-8 py-4 text-xs tracking-[0.16em]",
};

export function buttonStyles(variant: Variant = "primary", size: Size = "md"): string {
  return `inline-flex items-center justify-center gap-2 font-semibold uppercase transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-55 ${variantClasses[variant]} ${sizeClasses[size]}`;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
};

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      className={`${buttonStyles(variant, size)} ${className}`}
      {...props}
    />
  );
}
