import { MessageCircle } from "lucide-react";
import { SiteShell } from "@/components/site-shell";
import { SourcingForm } from "@/components/sourcing/sourcing-form";
import { BRAND } from "@/lib/constants";
import { getAuthenticatedUser } from "@/lib/server/auth";

export const instant = false;

export default async function ImportForMePage() {
  const user = await getAuthenticatedUser();

  return (
    <SiteShell>
      <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
            Import-on-Demand Concierge
          </p>
          <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
            Import for Me
          </h1>
          <p className="mt-4 text-sm leading-7 text-stone">
            Looking for beauty, skincare, fragrances, fashion, or lifestyle items
            not currently stocked locally? Tell us what you need — no supplier
            contacts required.
          </p>

          <div className="mt-8 rounded-2xl border border-line bg-pure p-5">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-bronze uppercase">
              Need help with a brief?
            </p>
            <p className="mt-1.5 text-xs leading-5 text-stone">
              Send a photo, link, or screenshot of the item to our official WhatsApp
              concierge line and our sourcing team will guide you.
            </p>
            <a
              href={BRAND.whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-charcoal underline decoration-bronze/50 underline-offset-4 hover:text-bronze"
            >
              <MessageCircle className="h-4 w-4 text-[#1f7a54]" strokeWidth={1.8} />
              WhatsApp {BRAND.phone}
            </a>
          </div>

          <div className="mt-8 space-y-5 border-t border-line pt-8">
            {[
              ["Supplier Verification", "Our sourcing team locates authentic suppliers and checks stock availability."],
              ["Landed-Cost Quotation", "You receive a clear NGN breakdown covering product cost, shipping, duties, handling, and local delivery."],
              ["Flexible Deposit Policy", "Accept online and pay either in full or using the approved deposit percentage stated on your quotation."],
              ["End-to-End Tracking", "Follow every milestone from procurement and international transit through customs and Nigerian delivery."],
            ].map(([title, desc]) => (
              <div key={title} className="border-l-2 border-champagne pl-4">
                <h2 className="text-xs font-semibold tracking-[0.14em] text-charcoal uppercase">
                  {title}
                </h2>
                <p className="mt-1 text-xs leading-5 text-stone">{desc}</p>
              </div>
            ))}
          </div>
        </div>

        <SourcingForm isAuthenticated={Boolean(user)} />
      </div>
    </SiteShell>
  );
}
