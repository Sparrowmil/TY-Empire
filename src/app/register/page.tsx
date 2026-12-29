import { AuthForm } from "@/components/auth/auth-form";
import { SiteShell } from "@/components/site-shell";

export const instant = false;

export default function RegisterPage() {
  return (
    <SiteShell>
      <div className="flex justify-center py-6">
        <AuthForm initialMode="sign-up" nextPath="/account" />
      </div>
    </SiteShell>
  );
}
