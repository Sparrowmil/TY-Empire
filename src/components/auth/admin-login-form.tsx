"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { BRAND, STAFF_ROLES } from "@/lib/constants";
import { createClient } from "@/lib/supabase/client";

const formSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

type FormValues = z.infer<typeof formSchema>;

type AdminLoginFormProps = {
  nextPath: string;
  initialMessage?: string;
};

export function AdminLoginForm({ nextPath, initialMessage }: AdminLoginFormProps) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(initialMessage ?? null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: "", password: "" },
  });

  async function submit(values: FormValues) {
    setMessage(null);
    const supabase = createClient();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });

    if (error || !data.user) {
      setMessage(error?.message ?? "Unable to sign in. Please try again.");
      return;
    }

    const { data: roleRow, error: roleError } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .eq("is_active", true)
      .maybeSingle();

    const role = roleRow?.role;
    if (roleError || !role || !STAFF_ROLES.includes(role)) {
      await supabase.auth.signOut();
      setMessage(
        "This account does not have staff access. Use the customer sign-in page instead.",
      );
      return;
    }

    router.replace(nextPath);
    router.refresh();
  }

  return (
    <div className="w-full border border-pure/12 bg-pure/[0.04] p-8 sm:p-10">
      <div className="mb-8">
        <Image
          src="/brand/logo-gold.png"
          alt={BRAND.legalName}
          width={673}
          height={504}
          priority
          className="h-auto w-44"
        />
        <p className="mt-6 text-[11px] font-semibold tracking-[0.2em] text-champagne uppercase">
          Staff Access
        </p>
        <h1 className="mt-2 font-serif text-4xl font-medium text-pure">
          Admin Sign In
        </h1>
        <p className="mt-2 text-sm leading-6 text-pure/65">
          Restricted to authorized TY Empire staff. Customer accounts sign in
          through the customer login.
        </p>
      </div>

      <form className="space-y-5" onSubmit={handleSubmit(submit)}>
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-champagne uppercase">
            Staff Email
          </span>
          <input
            {...register("email")}
            type="email"
            autoComplete="email"
            className="w-full border border-pure/20 bg-pure/5 px-3.5 py-2.5 text-sm text-pure placeholder:text-pure/35 focus:border-champagne focus:outline-none"
          />
          {errors.email ? (
            <span className="mt-1.5 block text-xs text-red-300">
              {errors.email.message}
            </span>
          ) : null}
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.14em] text-champagne uppercase">
            Password
          </span>
          <input
            {...register("password")}
            type="password"
            autoComplete="current-password"
            className="w-full border border-pure/20 bg-pure/5 px-3.5 py-2.5 text-sm text-pure placeholder:text-pure/35 focus:border-champagne focus:outline-none"
          />
          {errors.password ? (
            <span className="mt-1.5 block text-xs text-red-300">
              {errors.password.message}
            </span>
          ) : null}
        </label>

        {message ? (
          <p
            role="alert"
            className="border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-xs leading-5 text-red-200"
          >
            {message}
          </p>
        ) : null}

        <Button
          type="submit"
          variant="secondary"
          disabled={isSubmitting}
          className="w-full"
        >
          {isSubmitting ? "Verifying access..." : "Sign In to Admin"}
        </Button>
      </form>

      <div className="mt-6 flex items-center justify-between border-t border-pure/10 pt-5 text-xs">
        <Link href="/login" className="text-pure/60 hover:text-champagne">
          Customer sign in
        </Link>
        <Link href="/" className="text-pure/60 hover:text-champagne">
          Back to storefront
        </Link>
      </div>
    </div>
  );
}
