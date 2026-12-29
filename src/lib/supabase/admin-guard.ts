import "server-only";

import type { User } from "@supabase/supabase-js";
import {
  AuthenticationError,
  AuthorizationError,
  getAuthenticatedUser,
} from "@/lib/server/auth";

export function isAdminUser(user: User | null): user is User {
  return Boolean(user && user.app_metadata?.role === "admin");
}

export async function requireAdmin(): Promise<User> {
  const user = await getAuthenticatedUser();
  if (!user) {
    throw new AuthenticationError();
  }
  if (!isAdminUser(user)) {
    throw new AuthorizationError("Administrator access is required.");
  }
  return user;
}
