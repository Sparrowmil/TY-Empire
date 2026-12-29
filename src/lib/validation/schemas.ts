import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export const registerSchema = loginSchema.extend({
  firstName: z.string().trim().min(2, "Enter your first name.").max(60),
  lastName: z.string().trim().min(2, "Enter your last name.").max(60),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
});

export const profileSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required.").max(60),
  lastName: z.string().trim().min(1, "Last name is required.").max(60),
  phone: z
    .string()
    .trim()
    .regex(/^\+[1-9][0-9]{7,14}$/, "Use international format, e.g. +2348012345678.")
    .or(z.literal("")),
  marketingConsent: z.boolean().default(false),
  preferredMarketId: z.string().uuid().or(z.literal("")).optional(),
});

export const addressSchema = z.object({
  label: z.string().trim().max(40).optional(),
  recipientName: z.string().trim().min(2, "Recipient name is required.").max(100),
  phone: z
    .string()
    .trim()
    .regex(/^\+[1-9][0-9]{7,14}$/, "Use international format, e.g. +2348012345678."),
  streetLine1: z.string().trim().min(5, "Street address is required.").max(200),
  streetLine2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2, "City is required.").max(80),
  lga: z.string().trim().max(80).optional(),
  state: z.string().trim().min(2, "State is required.").max(60),
  postalCode: z.string().trim().max(20).optional(),
  isDefault: z.boolean().default(false),
});

export const sourcingRequestSchema = z.object({
  productName: z.string().trim().min(3, "Enter the product name.").max(160),
  description: z
    .string()
    .trim()
    .min(10, "Describe the item, brand, or key specifications.")
    .max(2000),
  productUrl: z
    .string()
    .trim()
    .url("Enter a valid URL starting with https://")
    .optional()
    .or(z.literal("")),
  supplierMarketplace: z.string().trim().max(100).optional(),
  sourceCountry: z.string().trim().max(80).optional(),
  quantity: z.coerce.number().int().min(1, "Minimum quantity is 1.").max(500),
  preferredVariant: z.string().trim().max(120).optional(),
  budgetNaira: z.string().trim().optional(),
  additionalInstructions: z.string().trim().max(1000).optional(),
});

export const newsletterSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
});

export const contactSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(100),
  email: z.string().trim().email("Enter a valid email address."),
  subject: z.string().trim().min(3, "Enter a subject.").max(120),
  message: z.string().trim().min(15, "Provide at least 15 characters.").max(2000),
});
