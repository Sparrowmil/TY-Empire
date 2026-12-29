import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";

const POLICIES: Record<string, { title: string; sections: Array<[string, string]> }> = {
  privacy: {
    title: "Privacy Policy",
    sections: [
      ["Data We Collect", "TY Cosmetics & Beauty Empire Ltd. collects account details, delivery addresses, order history, sourcing briefs, and payment references solely to fulfil orders and support customers."],
      ["Supplier & Payment Confidentiality", "Card credentials are handled directly by Paystack. We never store raw payment card numbers. Internal supplier and procurement records are strictly restricted to authorized staff."],
      ["Your Rights", "You may update your profile details and saved addresses from your customer account or contact our concierge to request data corrections."],
    ],
  },
  terms: {
    title: "Terms of Service",
    sections: [
      ["Centralized Retail & Sourcing", "All purchases are transacted directly with TY Cosmetics & Beauty Empire Ltd. in Nigerian Naira (NGN)."],
      ["Authoritative Pricing & Quotations", "Checkout totals are recalculated server-side from database records. Import-on-demand quotations remain valid only until their stated expiry date and time."],
      ["Payments & Deposits", "Orders are confirmed only after trusted server-side payment verification. Import orders may require an approved deposit before procurement commences."],
    ],
  },
  returns: {
    title: "Returns & Refunds Policy",
    sections: [
      ["Ready-Stock Returns", "Unopened, unused ready-stock items in original packaging may be eligible for return review in accordance with Nigerian consumer protection standards."],
      ["Hygiene & Cosmetics", "For health and safety reasons, opened cosmetics, skincare, and fragrances cannot be returned unless damaged or incorrect upon delivery."],
      ["Import-on-Demand Orders", "Bespoke international sourcing orders enter procurement once accepted and paid; cancellations after procurement may incur verified supplier or shipping costs."],
    ],
  },
  shipping: {
    title: "Shipping & Delivery Policy",
    sections: [
      ["Ready-Stock Dispatch", "Verified ready-stock items are dispatched within Nigeria from our fulfilment hub. Delivery fees are displayed clearly at checkout based on location."],
      ["International Sourcing", "Import-on-demand shipments progress through supplier dispatch, international transit, customs processing, arrival in Nigeria, and local courier delivery. Every visible milestone appears inside your account."],
    ],
  },
};

export const instant = false;

export function generateStaticParams() {
  return Object.keys(POLICIES).map((slug) => ({ slug }));
}

export default async function PolicyPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const policy = POLICIES[slug];
  if (!policy) {
    notFound();
  }

  return (
    <SiteShell>
      <div className="max-w-3xl">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
          Policy
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
          {policy.title}
        </h1>
        <div className="mt-10 space-y-8 border-t border-line pt-8">
          {policy.sections.map(([heading, body]) => (
            <section key={heading}>
              <h2 className="font-serif text-2xl text-charcoal">{heading}</h2>
              <p className="mt-2 text-sm leading-7 text-stone">{body}</p>
            </section>
          ))}
        </div>
      </div>
    </SiteShell>
  );
}
