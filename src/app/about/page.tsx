import { SiteShell } from "@/components/site-shell";
import { BRAND } from "@/lib/constants";

export default function AboutPage() {
  return (
    <SiteShell>
      <div className="max-w-3xl space-y-6">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
          About Us
        </p>
        <h1 className="font-serif text-4xl font-medium text-charcoal sm:text-5xl">
          {BRAND.legalName}
        </h1>
        <p className="font-serif text-2xl text-bronze italic">{BRAND.tagline}</p>
        <div className="space-y-4 pt-4 text-sm leading-7 text-stone"> 
          <p>
            TY Cosmetics &amp; Beauty Empire Ltd. is an incorporated Nigerian retail
            and international sourcing company dedicated to bringing authentic beauty,
            skincare, fragrance, fashion, and lifestyle essentials closer to
            discerning customers across Nigeria.
          </p>
          <p>
            Unlike fragmented multi-vendor marketplaces, we operate as a centralized
            retailer and sourcing partner. Every product in our ready-stock
            catalogue and every item imported on demand is curated, priced,
            procured, and supported directly by our team.
          </p>
          <p>
            From transparent Nigerian Naira quotations to tracked international
            shipping and verified Paystack payments, our platform is engineered to
            make both everyday shopping and bespoke international sourcing calm,
            predictable, and dependable.
          </p>
        </div>
      </div>
    </SiteShell>
  );
}
