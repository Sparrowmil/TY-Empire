import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminLoginForm } from "@/components/auth/admin-login-form";
import { getAuthenticatedUser, getUserRole, isStaffRole } from "@/lib/server/auth";

export const instant = false;

export const metadata: Metadata = {
  title: "Admin Sign In | TY Empire",
  robots: { index: false, follow: false },
};

type AdminLoginPageProps = {
  searchParams: Promise<{ next?: string; error?: string }>;
};

function safeAdminNextPath(nextPath?: string) {
  if (
    !nextPath ||
    !nextPath.startsWith("/admin") ||
    nextPath.startsWith("/admin/login")
  ) {
    return "/admin";
  }
  return nextPath;
}

export default async function AdminLoginPage({
  searchParams,
}: AdminLoginPageProps) {
  const { next, error } = await searchParams;
  const nextPath = safeAdminNextPath(next);

  const user = await getAuthenticatedUser();
  if (user) {
    const role = await getUserRole(user.id);
    if (isStaffRole(role)) {
      redirect(nextPath);
    }
  }

  const initialMessage =
    error === "not_authorized"
      ? "Your account does not have staff access. Sign in with a staff account."
      : error === "auth_callback_failed"
        ? "Authentication could not be completed. Please sign in again."
        : undefined;

  return (
    <div className="flex min-h-screen items-center justify-center bg-charcoal px-5 py-14 text-pure">
      <div className="w-full max-w-md">
        <AdminLoginForm nextPath={nextPath} initialMessage={initialMessage} />
      </div>
    </div>
  );
}
