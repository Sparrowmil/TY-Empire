import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { refreshAuthentication } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const { response, user } = await refreshAuthentication(request);
  const pathname = request.nextUrl.pathname;
  const isAdminLogin = pathname === "/admin/login";
  const isAccountProtected = pathname.startsWith("/account");
  const isAdminProtected = pathname.startsWith("/admin") && !isAdminLogin;

  if (!isAccountProtected && !isAdminProtected) {
    return response;
  }

  if (!user) {
    const loginUrl = new URL(
      isAdminProtected ? "/admin/login" : "/login",
      request.url,
    );
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: ["/account/:path*", "/admin/:path*"],
};
