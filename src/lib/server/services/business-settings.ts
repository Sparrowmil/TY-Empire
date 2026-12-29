import "server-only";

import { io } from "next/cache";

import { BRAND } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

export type PublicContactInfo = {
  email: string;
  phone: string;
  phoneE164: string;
  whatsapp: string;
  whatsappUrl: string;
  address: string;
  hours: string;
};

function text(value: Json | undefined): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function phoneToE164(value: string): string {
  const digits = value.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.startsWith("0") && digits.length === 11) return `+234${digits.slice(1)}`;
  if (digits.startsWith("234")) return `+${digits}`;
  return digits;
}

export async function getPublicContactSettings(): Promise<PublicContactInfo> {
  await io();
  const fallback: PublicContactInfo = {
    email: BRAND.email,
    phone: BRAND.phone,
    phoneE164: BRAND.phoneE164,
    whatsapp: BRAND.phone,
    whatsappUrl: BRAND.whatsappUrl,
    address: "Lagos, Nigeria",
    hours: "Mon–Sat, 9:00am–6:00pm WAT",
  };
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("business_settings")
      .select("value")
      .eq("key", "business.contact")
      .eq("is_public", true)
      .maybeSingle();
    if (!data?.value || typeof data.value !== "object" || Array.isArray(data.value)) {
      return fallback;
    }
    const value = data.value as Record<string, Json>;
    const email = text(value.email) ?? fallback.email;
    const phone = text(value.phone) ?? fallback.phone;
    const whatsapp = text(value.whatsapp) ?? fallback.whatsapp;
    const e164 = phoneToE164(phone);
    const whatsappDigits = phoneToE164(whatsapp).replace(/\D/g, "");
    return {
      email,
      phone,
      phoneE164: e164,
      whatsapp,
      whatsappUrl: whatsappDigits ? `https://wa.me/${whatsappDigits}` : fallback.whatsappUrl,
      address: text(value.address) ?? fallback.address,
      hours: text(value.hours) ?? fallback.hours,
    };
  } catch {
    return fallback;
  }
}
