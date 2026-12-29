"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

const formSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
});

type FormValues = z.infer<typeof formSchema>;

type AuthFormProps = {
  initialMode?: "sign-in" | "sign-up";
  nextPath?: string;
  initialMessage?: string;
};

export function AuthForm({
  initialMode = "sign-in",
  nextPath,
  initialMessage,
}: AuthFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"sign-in" | "sign-up">(initialMode);
  const [message, setMessage] = useState<string | null>(initialMessage ?? null);
  const [isError, setIsError] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: "",
      password: "",
      firstName: "",
      lastName: "",
    },
  });

  async function submit(values: FormValues) {
    setMessage(null);
    setIsError(false);
    const supabase = createClient();

    if (mode === "sign-in") {
      const { error } = await supabase.auth.signInWithPassword({
        email: values.email,
        password: values.password,
      });

      if (error) {
        setIsError(true);
        setMessage(error.message);
        return;
      }

      router.replace(nextPath ?? "/account");
      router.refresh();
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: {
          first_name: values.firstName ?? "",
          last_name: values.lastName ?? "",
        },
      },
    });

    if (error) {
      setIsError(true);
      setMessage(error.message);
      return;
    }

    if (data.session) {
      router.replace(nextPath ?? "/account");
      router.refresh();
      return;
    }

    setMessage("Check your email to confirm your account and finish signing in.");
  }

  return (
    <div className="w-full max-w-md border border-line bg-pure p-8 sm:p-10">
      <div className="mb-8">
        <Image
          src="/brand/mark.png"
          alt=""
          width={167}
          height={153}
          className="mb-5 h-12 w-auto"
        />
        <p className="text-[11px] font-semibold tracking-[0.2em] text-bronze uppercase">
          {mode === "sign-in" ? "Customer Access" : "Create Account"}
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-charcoal">
          {mode === "sign-in" ? "Welcome back" : "Join TY Empire"}
        </h1>
        <p className="mt-2 text-sm text-stone">
          {mode === "sign-in"
            ? "Track your orders, manage sourcing requests, and check out faster."
            : "Create your account for ready-stock shopping and Import-for-Me sourcing."}
        </p>
      </div>

      <form className="space-y-5" onSubmit={handleSubmit(submit)}>
        {mode === "sign-up" ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
                First Name
              </span>
              <input
                {...register("firstName")}
                type="text"
                autoComplete="given-name"
                className="w-full border border-line bg-ivory/40 px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
                Last Name
              </span>
              <input
                {...register("lastName")}
                type="text"
                autoComplete="family-name"
                className="w-full border border-line bg-ivory/40 px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
              />
            </label>
          </div>
        ) : null}

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
            Email Address
          </span>
          <input
            {...register("email")}
            type="email"
            autoComplete="email"
            className="w-full border border-line bg-ivory/40 px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
          {errors.email ? (
            <span className="mt-1.5 block text-xs text-red-700">
              {errors.email.message}
            </span>
          ) : null}
        </label>

        <label className="block">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="block text-[11px] font-semibold tracking-[0.14em] text-charcoal uppercase">
              Password
            </span>
            {mode === "sign-in" ? (
              <Link
                href="/forgot-password"
                className="text-xs text-bronze hover:underline"
              >
                Forgot password?
              </Link>
            ) : null}
          </div>
          <input
            {...register("password")}
            type="password"
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            className="w-full border border-line bg-ivory/40 px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none"
          />
          {errors.password ? (
            <span className="mt-1.5 block text-xs text-red-700">
              {errors.password.message}
            </span>
          ) : null}
        </label>

        {message ? (
          <p
            role="status"
            className={`border px-3.5 py-2.5 text-xs leading-5 ${
              isError
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-champagne bg-ivory text-charcoal"
            }`}
          >
            {message}
          </p>
        ) : null}

        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting
            ? "Please wait..."
            : mode === "sign-in"
              ? "Sign In"
              : "Create Account"}
        </Button>
      </form>

      <div className="mt-6 border-t border-line pt-5 text-center">
        <button
          type="button"
          onClick={() => {
            setMode((current) => (current === "sign-in" ? "sign-up" : "sign-in"));
            setMessage(null);
          }}
          className="text-xs font-medium text-bronze hover:text-charcoal"
        >
          {mode === "sign-in"
            ? "New to TY Empire? Create an account"
            : "Already have an account? Sign in"}
        </button>
      </div>
    </div>
  );
}
