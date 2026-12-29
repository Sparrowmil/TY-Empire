import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { buttonStyles } from "@/components/ui/button";

export default function HowItWorksPage() {
  return (
    <SiteShell>
      <div className="max-w-3xl">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
          Our Process
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
          How TY Empire Works
        </h1>
        <p className="mt-4 text-sm leading-7 text-stone">
          TY Cosmetics &amp; Beauty Empire Ltd. operates two unified services under
          one trusted Nigerian retail experience: Ready-Stock Retail and
          Import-on-Demand Sourcing.
        </p>
      </div>

      <div className="mt-12 grid gap-8 lg:grid-cols-2">
        <div className="border border-line bg-pure p-8">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-bronze uppercase">
            Track A
          </p>
          <h2 className="mt-2 font-serif text-3xl text-charcoal">Ready-Stock Retail</h2>
          <ol className="mt-6 space-y-4 text-sm text-stone">
            {[
              "Browse verified in-stock cosmetics, skincare, fragrance, fashion, and lifestyle items.",
              "Select your preferred variant and add items to your cart.",
              "Review your authoritative Naira total at checkout and select a Nigerian delivery address.",
              "Complete payment securely via Paystack.",
              "Track order confirmation and nationwide dispatch from your account.",
            ].map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="font-serif text-lg text-bronze">0{i + 1}</span>
                <span className="leading-6">{step}</span>
              </li>
            ))}
          </ol>
          <Link href="/shop" className={`mt-8 ${buttonStyles("primary", "md")}`}>
            Shop Ready Stock
          </Link>
        </div>

        <div className="border border-line bg-pure p-8">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-bronze uppercase">
            Track B
          </p>
          <h2 className="mt-2 font-serif text-3xl text-charcoal">Import-on-Demand</h2>
          <ol className="mt-6 space-y-4 text-sm text-stone">
            {[
              "Submit a sourcing request with a product name, description, link, or reference details.",
              "Our sourcing officers identify verified international suppliers and calculate landed costs.",
              "Receive a formal NGN quotation showing all customer-facing fees and estimated delivery.",
              "Accept the quotation online and pay the full amount or approved deposit.",
              "Track procurement, international shipping, customs clearance, Nigeria arrival, and delivery.",
            ].map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="font-serif text-lg text-bronze">0{i + 1}</span>
                <span className="leading-6">{step}</span>
              </li>
            ))}
          </ol>
          <Link href="/import-for-me" className={`mt-8 ${buttonStyles("secondary", "md")}`}>
            Start a Request
          </Link>
        </div>
      </div>
    </SiteShell>
  );
}
