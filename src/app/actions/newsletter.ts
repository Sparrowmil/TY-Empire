"use server";

import { createClient } from "@/lib/supabase/server";
import { newsletterSchema } from "@/lib/validation/schemas";

export type NewsletterState = {
  status: "idle" | "success" | "error";
  message?: string;
};

export async function subscribeToNewsletter(
  _prevState: NewsletterState,
  formData: FormData,
): Promise<NewsletterState> {
  const parsed = newsletterSchema.safeParse({
    email: formData.get("email"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Enter a valid email address.",
    };
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.from("newsletter_subscribers").insert({
      email: parsed.data.email.toLowerCase(),
      status: "subscribed",
    });

    if (error) {
      if (error.code === "23505") {
        return {
          status: "success",
          message: "You are already subscribed to TY Empire dispatches.",
        };
      }
      return {
        status: "error",
        message: "We could not complete your subscription right now. Please try again.",
      };
    }

    return {
      status: "success",
      message: "Thank you for subscribing to TY Empire updates.",
    };
  } catch {
    return {
      status: "error",
      message: "Subscription service is temporarily unavailable.",
    };
  }
}
