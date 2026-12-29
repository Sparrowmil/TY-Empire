"use client";

import { useActionState } from "react";
import { subscribeToNewsletter, type NewsletterState } from "@/app/actions/newsletter";
import { Button } from "@/components/ui/button";

const initialState: NewsletterState = { status: "idle" };

export function NewsletterForm() {
  const [state, action, pending] = useActionState(subscribeToNewsletter, initialState);

  return (
    <form action={action} className="w-full max-w-md">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="newsletter-email">
          Email address
        </label>
        <input
          id="newsletter-email"
          name="email"
          type="email"
          required
          placeholder="Your email address"
          className="flex-1 border border-pure/25 bg-transparent px-4 py-3 text-sm text-pure placeholder:text-champagne/60 focus:border-champagne focus:outline-none"
        />
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Joining..." : "Subscribe"}
        </Button>
      </div>
      {state.message ? (
        <p
          role="status"
          className={`mt-3 text-xs ${
            state.status === "error" ? "text-red-300" : "text-champagne"
          }`}
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
