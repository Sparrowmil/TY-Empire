import type { UserRole } from "@/lib/supabase/database.types";

export const BRAND = {
  name: "TY Cosmetics & Beauty Empire",
  legalName: "TY Cosmetics & Beauty Empire Ltd.",
  shortName: "TY Empire",
  tagline: "Your World of Beauty, Fashion & Lifestyle.",
  currency: "NGN",
  country: "Nigeria",
  email: "concierge@tybeautyempire.com",
  phone: "+234 816 161 7386",
  phoneE164: "+2348161617386",
  whatsappNumber: "2348161617386",
  whatsappUrl: "https://wa.me/2348161617386",
} as const;

export function whatsappLink(message?: string): string {
  if (!message) return BRAND.whatsappUrl;
  return `${BRAND.whatsappUrl}?text=${encodeURIComponent(message)}`;
}

export const STAFF_ROLES: readonly UserRole[] = [
  "super_admin",
  "store_manager",
  "sourcing_officer",
  "finance_officer",
  "customer_support",
] as const;

export const CATALOGUE_CATEGORIES = [
  { name: "Cosmetics", slug: "cosmetics", description: "Foundations, lip edits, palettes, and artistry essentials." },
  { name: "Skincare", slug: "skincare", description: "Cleansers, serums, moisturizers, and sun protection." },
  { name: "Haircare", slug: "haircare", description: "Nourishing treatments, oils, and styling care." },
  { name: "Fragrances", slug: "fragrances", description: "Designer and niche perfumes, mists, and home scents." },
  { name: "Fashion", slug: "fashion", description: "Refined seasonal edits and statement pieces." },
  { name: "Clothing", slug: "clothing", description: "Curated ready-to-wear silhouettes for modern dressing." },
  { name: "Footwear", slug: "footwear", description: "Modern heels, flats, sneakers, and luxury sandals." },
  { name: "Bags", slug: "bags", description: "Structured totes, crossbody bags, and evening clutches." },
  { name: "Accessories", slug: "accessories", description: "Jewelry, eyewear, scarves, and finishing touches." },
  { name: "Lifestyle", slug: "lifestyle", description: "Wellness, beauty tools, and daily luxury essentials." },
  { name: "Home & Living", slug: "home-and-living", description: "Refined candles, diffusers, and living accents." },
  { name: "General Merchandise", slug: "general-merchandise", description: "Selected international finds, ready-stock or on demand." },
] as const;

export const NIGERIAN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue",
  "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu",
  "FCT - Abuja", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina",
  "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo",
  "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara",
] as const;

export const SOURCING_STATUS_LABELS: Record<string, string> = {
  submitted: "Submitted",
  under_review: "Under Review",
  researching: "Researching Suppliers",
  quotation_ready: "Quotation Ready",
  awaiting_customer: "Awaiting Acceptance",
  accepted: "Accepted",
  rejected: "Rejected",
  cancelled: "Cancelled",
  procurement: "In Procurement",
  in_transit: "In Transit",
  delivered: "Delivered",
  completed: "Completed",
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_payment: "Pending Payment",
  confirmed: "Confirmed",
  partially_paid: "Partially Paid",
  processing: "Processing",
  partially_fulfilled: "Partially Fulfilled",
  shipped: "Shipped",
  delivered: "Delivered",
  completed: "Completed",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: "Unpaid",
  deposit_paid: "Deposit Paid",
  partially_paid: "Partially Paid",
  paid: "Paid",
  partially_refunded: "Partially Refunded",
  refunded: "Refunded",
};

export const SHIPMENT_STATUS_LABELS: Record<string, string> = {
  preparing: "Preparing Dispatch",
  supplier_dispatched: "Dispatched by Supplier",
  in_transit: "In International Transit",
  customs_processing: "Customs Processing",
  arrived_nigeria: "Arrived in Nigeria",
  out_for_delivery: "Out for Local Delivery",
  delivered: "Delivered",
  delayed: "Delayed",
  returned: "Returned",
};
