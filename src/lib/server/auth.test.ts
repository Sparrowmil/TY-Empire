import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetUser = vi.fn();
const mockRoleMaybeSingle = vi.fn();

const mockServerClient = {
  auth: {
    getUser: mockGetUser,
  },
  from: vi.fn((table: string) => {
    if (table === "user_roles") {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: mockRoleMaybeSingle,
            })),
          })),
        })),
      };
    }
    throw new Error(`Unexpected table: ${table}`);
  }),
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => mockServerClient,
}));

import { STAFF_ROLES } from "@/lib/constants";
import {
  AuthenticationError,
  AuthorizationError,
  getAuthenticatedUser,
  isStaffRole,
  requireAuthenticatedUser,
  requireUserRole,
} from "./auth";

describe("authentication & RBAC authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("treats AuthSessionMissingError as unauthenticated null", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: null },
      error: { name: "AuthSessionMissingError", message: "Auth session missing" },
    });

    await expect(getAuthenticatedUser()).resolves.toBeNull();
  });

  it("throws AuthenticationError when unauthenticated caller accesses protected action", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expect(requireAuthenticatedUser()).rejects.toBeInstanceOf(AuthenticationError);
  });

  it("denies customer role access to staff operations", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "cust-1", email: "c@example.com" } },
      error: null,
    });
    mockRoleMaybeSingle.mockResolvedValueOnce({
      data: { role: "customer" },
      error: null,
    });

    expect(isStaffRole("customer")).toBe(false);
    await expect(requireUserRole(STAFF_ROLES)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("defaults to customer when no active role row exists (denies inactive staff)", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "inactive-staff", email: "s@example.com" } },
      error: null,
    });
    mockRoleMaybeSingle.mockResolvedValueOnce({ data: null, error: null });

    await expect(requireUserRole(["super_admin"])).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("enforces role-specific staff isolation (sourcing cannot access finance-only ops)", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "src-1", email: "sourcing@example.com" } },
      error: null,
    });
    mockRoleMaybeSingle.mockResolvedValueOnce({
      data: { role: "sourcing_officer" },
      error: null,
    });

    await expect(
      requireUserRole(["super_admin", "finance_officer"]),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("allows authorized staff role through", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "fin-1", email: "finance@example.com" } },
      error: null,
    });
    mockRoleMaybeSingle.mockResolvedValueOnce({
      data: { role: "finance_officer" },
      error: null,
    });

    const result = await requireUserRole(["super_admin", "finance_officer"]);
    expect(result.role).toBe("finance_officer");
    expect(result.user.id).toBe("fin-1");
  });
});
