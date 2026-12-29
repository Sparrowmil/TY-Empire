"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  submitSourcingRequest,
  type SourcingActionState,
} from "@/app/import-for-me/actions";
import { Button } from "@/components/ui/button";

const initialState: SourcingActionState = { status: "idle" };

export function SourcingForm({ isAuthenticated }: { isAuthenticated: boolean }) {
  const [state, action, pending] = useActionState(submitSourcingRequest, initialState);

  if (!isAuthenticated) {
    return (
      <div className="border border-line bg-pure p-8 text-center">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-bronze uppercase">
          Account Required
        </p>
        <h2 className="mt-2 font-serif text-3xl text-charcoal">
          Sign in to start your sourcing request
        </h2>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-stone">
          Creating an account lets you receive formal Naira quotations, accept
          offers securely, and track your shipment to Nigeria.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link
            href="/login?next=/import-for-me"
            className="border border-charcoal bg-charcoal px-7 py-3 text-xs font-semibold tracking-[0.14em] text-pure uppercase"
          >
            Sign In
          </Link>
          <Link
            href="/register"
            className="border border-charcoal/25 px-7 py-3 text-xs font-semibold tracking-[0.14em] text-charcoal uppercase hover:border-charcoal"
          >
            Create Account
          </Link>
        </div>
      </div>
    );
  }

  if (state.status === "success") {
    return (
      <div className="border border-champagne bg-pure p-8">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-bronze uppercase">
          Request Received
        </p>
        <h2 className="mt-2 font-serif text-3xl text-charcoal">
          Reference: {state.requestNumber}
        </h2>
        <p className="mt-3 text-sm leading-6 text-stone">{state.message}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/account/requests"
            className="border border-charcoal bg-charcoal px-6 py-3 text-xs font-semibold tracking-[0.14em] text-pure uppercase"
          >
            Track My Requests
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-6 border border-line bg-pure p-6 sm:p-9">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Product Name *
          </span>
          <input
            name="productName"
            required
            placeholder="e.g. Dior Backstage Glow Face Palette"
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Product Description &amp; Details *
          </span>
          <textarea
            name="description"
            required
            rows={4}
            placeholder="Share brand, model, colour, shade, size, or any helpful reference details."
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Product Link (Optional)
          </span>
          <input
            name="productUrl"
            type="url"
            placeholder="https://..."
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Preferred Store / Marketplace
          </span>
          <input
            name="supplierMarketplace"
            placeholder="e.g. Sephora, Amazon, Farfetch"
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Source Country
          </span>
          <input
            name="sourceCountry"
            placeholder="e.g. UK, USA, UAE, China"
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Quantity *
          </span>
          <input
            name="quantity"
            type="number"
            min={1}
            max={500}
            defaultValue={1}
            required
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Size / Colour / Shade
          </span>
          <input
            name="preferredVariant"
            placeholder="e.g. 001 Universal, Size 39"
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Approximate Budget (NGN)
          </span>
          <input
            name="budgetNaira"
            placeholder="e.g. 120000"
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Reference Photos (Optional)
          </span>
          <input
            type="file"
            name="photos"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="w-full border border-line bg-ivory/40 px-3 py-2 text-sm text-charcoal file:mr-3 file:border-0 file:bg-charcoal file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:tracking-[0.12em] file:text-pure file:uppercase focus:border-bronze focus:outline-none"
          />
          <span className="mt-1.5 block text-xs leading-5 text-stone">
            Attach up to 4 JPG, PNG or WebP images (10 MB each) — screenshots, shade
            references or supplier photos help our sourcing team quote accurately.
          </span>
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Additional Instructions
          </span>
          <textarea
            name="additionalInstructions"
            rows={2}
            placeholder="Deadline, gift packaging, acceptable alternatives, etc."
            className="w-full border border-line bg-ivory/40 px-4 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
        </label>
      </div>

      {state.status === "error" && state.message ? (
        <p role="alert" className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {state.message}
        </p>
      ) : null}

      <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto">
        {pending ? "Submitting..." : "Submit Sourcing Request"}
      </Button>
    </form>
  );
}
