import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { getPublicContactSettings } from "@/lib/server/services/business-settings";

export const instant = false;

export default async function ContactPage() {
  const contact = await getPublicContactSettings();
  return (
    <SiteShell>
      <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.22em] text-bronze uppercase">
            Customer Concierge
          </p>
          <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal sm:text-5xl">
            Contact Us
          </h1>
          <p className="mt-4 text-sm leading-7 text-stone">
            Reach our team for order assistance, ready-stock inquiries, or
            international sourcing support.
          </p>

          <div className="mt-8 space-y-5 border-t border-line pt-8 text-sm">
            <div className="flex items-start gap-3">
              <Mail className="mt-0.5 h-5 w-5 text-bronze" strokeWidth={1.6} />
              <div>
                <p className="text-[11px] font-semibold tracking-[0.14em] uppercase">Email</p>
                <a href={`mailto:${contact.email}`} className="text-stone underline-offset-2 hover:text-charcoal hover:underline">
                  {contact.email}
                </a>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Phone className="mt-0.5 h-5 w-5 text-bronze" strokeWidth={1.6} />
              <div>
                <p className="text-[11px] font-semibold tracking-[0.14em] uppercase">Phone</p>
                <a href={`tel:${contact.phoneE164}`} className="text-stone underline-offset-2 hover:text-charcoal hover:underline">
                  {contact.phone}
                </a>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <MessageCircle className="mt-0.5 h-5 w-5 text-bronze" strokeWidth={1.6} />
              <div>
                <p className="text-[11px] font-semibold tracking-[0.14em] uppercase">WhatsApp Concierge</p>
                <a href={contact.whatsappUrl} target="_blank" rel="noreferrer" className="text-stone underline-offset-2 hover:text-charcoal hover:underline">
                  {contact.whatsapp}
                </a>
                <p className="mt-1 text-xs text-stone">Chat with us for product sourcing, order updates, and delivery support.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 h-5 w-5 text-bronze" strokeWidth={1.6} />
              <div>
                <p className="text-[11px] font-semibold tracking-[0.14em] uppercase">Location</p>
                <p className="text-stone">{contact.address}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-5 w-5 text-bronze" strokeWidth={1.6} />
              <div>
                <p className="text-[11px] font-semibold tracking-[0.14em] uppercase">Service Hours</p>
                <p className="text-stone">{contact.hours}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="border border-line bg-pure p-8">
          <h2 className="font-serif text-3xl text-charcoal">Need an item sourced?</h2>
          <p className="mt-3 text-sm leading-6 text-stone">
            For the fastest landed-cost quotation on international beauty, fashion,
            or lifestyle products, submit a structured brief through our Import for Me
            portal rather than email.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/import-for-me"
              className="inline-flex border border-charcoal bg-charcoal px-7 py-3 text-xs font-semibold tracking-[0.14em] text-pure uppercase"
            >
              Open Import for Me
            </Link>
            <a
              href={contact.whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 border border-charcoal/25 px-7 py-3 text-xs font-semibold tracking-[0.14em] text-charcoal uppercase hover:border-charcoal"
            >
              <MessageCircle className="h-4 w-4" strokeWidth={1.8} />
              WhatsApp Us
            </a>
          </div>
        </div>
      </div>
    </SiteShell>
  );
}
