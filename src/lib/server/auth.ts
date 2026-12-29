import "server-only";

import type { User } from "@supabase/supabase-js";
import { STAFF_ROLES } from "@/lib/constants";
import type { UserRole } from "@/lib/supabase/database.types";
import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export class AuthenticationError extends Error {
  constructor(message = "Authentication is required.") {
    super(message);
    this.name = "AuthenticationError";
  }
}

export class AuthorizationError extends Error {
  constructor(message = "You do not have permission to perform this action.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

export async function getAuthenticatedUser(): Promise<User | null> {
  // Supabase auth reads the clock to validate sessions, so keep it out of prerenders.
  await io();
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error) {
    // Missing session cookies should resolve cleanly to null rather than crashing public pages
    if (error.name === "AuthSessionMissingError") {
      return null;
    }
    throw error;
  }

  return user;
}

export async function requireAuthenticatedUser(): Promise<User> {
  const user = await getAuthenticatedUser();

  if (!user) {
    throw new AuthenticationError();
  }

  return user;
}

export async function getUserRole(userId: string): Promise<UserRole> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data?.role ?? "customer";
}

export function isStaffRole(role: UserRole): boolean {
  return STAFF_ROLES.includes(role);
}

export async function requireUserRole(
  requiredRoles: readonly UserRole[],
): Promise<{ user: User; role: UserRole }> {
  const user = await requireAuthenticatedUser();
  const role = await getUserRole(user.id);

  if (!requiredRoles.includes(role)) {
    throw new AuthorizationError();
  }

  return { user, role };
}
