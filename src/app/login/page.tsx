import { AuthForm } from "@/components/auth/auth-form";
import { SiteShell } from "@/components/site-shell";

type LoginPageProps = {
  searchParams: Promise<{ next?: string; error?: string }>;
};

export const instant = false;

function safeNextPath(nextPath?: string) {
  if (
    !nextPath ||
    !nextPath.startsWith("/") ||
    nextPath.startsWith("//")
  ) {
    return "/account";
  }

  return nextPath;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { next, error } = await searchParams;
  const initialMessage =
    error === "auth_callback_failed"
      ? "Authentication could not be completed. Please sign in again."
      : undefined;

  return (
    <SiteShell>
      <div className="flex justify-center py-8">
        <AuthForm
          nextPath={safeNextPath(next)}
          initialMessage={initialMessage}
        />
      </div>
    </SiteShell>
  );
}
