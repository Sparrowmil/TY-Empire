import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";

/**
 * Cookie-less public Supabase client for read-only queries inside `'use cache'`
 * scopes. Never use for authenticated/admin mutations.
 */
export function createPublicCachedClient() {
  const { url, publishableKey } = getPublicSupabaseConfig();
  return createSupabaseClient<Database>(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
