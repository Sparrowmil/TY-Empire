"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("loading");
    setMessage("");

    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback`,
    });

    if (error) {
      setStatus("error");
      setMessage(error.message);
      return;
    }

    setStatus("sent");
    setMessage("If an account exists for that email, a password reset link has been sent.");
  }

  return (
    <div className="flex justify-center py-6">
      <div className="w-full max-w-md border border-line bg-pure p-8 sm:p-10">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-bronze uppercase">
          Account Recovery
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal">
          Reset password
        </h1>
        <p className="mt-2 text-sm text-stone">
          Enter the email linked to your TY Empire account.
        </p>

        <form onSubmit={handleSubmit} className="mt-7 space-y-5">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
              Email Address
            </span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-line bg-ivory/40 px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
            />
          </label>

          {message ? (
            <p
              role="status"
              className={`border px-3.5 py-2.5 text-xs ${
                status === "error"
                  ? "border-red-200 bg-red-50 text-red-800"
                  : "border-champagne bg-ivory text-charcoal"
              }`}
            >
              {message}
            </p>
          ) : null}

          <Button type="submit" disabled={status === "loading"} className="w-full">
            {status === "loading" ? "Sending..." : "Send Reset Link"}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-stone">
          <Link href="/login" className="text-bronze hover:text-charcoal">
            Back to Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
