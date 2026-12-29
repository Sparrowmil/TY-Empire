"use client";

import { useFormStatus } from "react-dom";

export function PlaceOrderButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="mt-5 w-full rounded-full bg-espresso px-6 py-3 text-xs font-semibold tracking-[0.12em] text-pure uppercase transition-colors hover:bg-charcoal disabled:cursor-wait disabled:opacity-60"
    >
      {pending ? "Placing Order..." : "Place Order"}
    </button>
  );
}
