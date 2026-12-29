"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { addToCart } from "@/app/cart/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMoney, type CurrencyMeta } from "@/lib/currency";
import type { ProductType } from "@/lib/supabase/database.types";

type VariantOption = {
  id: string;
  sku: string;
  name: string;
  priceMinor: number | null;
  compareAtMinor: number | null;
};

export function ProductPurchasePanel({
  productType,
  variants,
  currency,
  marketName,
  isAvailableInMarket,
  leadDaysMin,
  leadDaysMax,
}: {
  productType: ProductType;
  variants: VariantOption[];
  currency: CurrencyMeta;
  marketName: string;
  isAvailableInMarket: boolean;
  leadDaysMin: number | null;
  leadDaysMax: number | null;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selected = variants.find((v) => v.id === selectedId) ?? variants[0];
  const isImport = productType === "import_on_demand";

  if (!selected) {
    return (
      <div className="border border-line bg-pure p-6">
        <p className="text-sm text-stone">
          Pricing for this item is prepared on request. Submit a sourcing brief to
          receive a tailored quotation.
        </p>
        <Link
          href="/import-for-me"
          className="mt-4 inline-flex border border-charcoal bg-charcoal px-6 py-3 text-xs font-semibold tracking-[0.14em] text-pure uppercase"
        >
          Request Quotation
        </Link>
      </div>
    );
  }

  const hasPrice = selected.priceMinor !== null;
  const canPurchase = hasPrice && isAvailableInMarket;

  async function handleAdd() {
    setSubmitting(true);
    setStatus(null);
    const result = await addToCart(selected.id, quantity);
    setSubmitting(false);

    if (result.requiresAuth) {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }

    setStatus({ ok: result.ok, message: result.message });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Badge variant={isImport ? "import" : "ready"}>
          {isImport ? "Import on Demand" : "Ready Stock"}
        </Badge>
        <span className="text-xs text-stone">SKU: {selected.sku}</span>
      </div>

      <div className="flex items-baseline gap-3">
        {selected.priceMinor !== null ? (
          <>
            <span className="text-2xl font-semibold text-charcoal">
              {formatMoney(BigInt(selected.priceMinor), currency)}
            </span>
            {selected.compareAtMinor !== null &&
            selected.compareAtMinor > selected.priceMinor ? (
              <span className="text-sm text-stone line-through">
                {formatMoney(BigInt(selected.compareAtMinor), currency)}
              </span>
            ) : null}
          </>
        ) : (
          <span className="text-lg font-medium text-stone">
            Price on quotation
          </span>
        )}
      </div>

      {!isAvailableInMarket ? (
        <p className="border border-line bg-ivory px-4 py-3 text-xs text-stone">
          This item is not currently available in {marketName}.
        </p>
      ) : !hasPrice ? (
        <p className="border-l-2 border-champagne pl-3 text-xs text-stone">
          This option is not priced in {currency.code} yet.{" "}
          <Link href="/import-for-me" className="text-bronze underline">
            Request a tailored quotation
          </Link>{" "}
          or choose another currency.
        </p>
      ) : null}

      {isImport && (leadDaysMin || leadDaysMax) ? (
        <p className="border-l-2 border-champagne pl-3 text-xs text-stone">
          Estimated international delivery:{" "}
          <strong className="text-charcoal">
            {leadDaysMin ?? 7}–{leadDaysMax ?? 21} days
          </strong>
          . Final availability is confirmed upon sourcing review.
        </p>
      ) : null}

      {variants.length > 1 ? (
        <div>
          <p className="mb-2.5 text-[11px] font-semibold tracking-[0.16em] text-charcoal uppercase">
            Select Option
          </p>
          <div className="flex flex-wrap gap-2">
            {variants.map((variant) => (
              <button
                key={variant.id}
                type="button"
                onClick={() => setSelectedId(variant.id)}
                className={`border px-4 py-2 text-xs font-medium transition-colors ${
                  variant.id === selected.id
                    ? "border-charcoal bg-charcoal text-pure"
                    : "border-line bg-pure text-charcoal hover:border-bronze"
                }`}
              >
                {variant.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center border border-line bg-pure">
          <button
            type="button"
            aria-label="Decrease quantity"
            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
            className="h-12 w-10 text-charcoal hover:bg-ivory"
          >
            −
          </button>
          <span className="w-10 text-center text-sm font-medium">{quantity}</span>
          <button
            type="button"
            aria-label="Increase quantity"
            onClick={() => setQuantity((q) => Math.min(99, q + 1))}
            className="h-12 w-10 text-charcoal hover:bg-ivory"
          >
            +
          </button>
        </div>
        <Button
          type="button"
          size="lg"
          disabled={submitting || !canPurchase}
          onClick={handleAdd}
          className="flex-1"
        >
          {submitting ? "Adding..." : "Add to Cart"}
        </Button>
      </div>

      {status ? (
        <div
          role="status"
          className={`flex items-center justify-between border px-4 py-3 text-xs ${
            status.ok
              ? "border-champagne bg-pure text-charcoal"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{status.message}</span>
          {status.ok ? (
            <Link href="/cart" className="font-semibold text-bronze underline">
              View Cart
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
