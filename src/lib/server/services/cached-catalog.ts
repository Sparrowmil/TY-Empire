import "server-only";

import { cacheTag } from "next/cache";
import { createPublicCachedClient } from "@/lib/supabase/public-cached";

export async function getCachedPublishedProductCount(): Promise<number> {
  "use cache";
  cacheTag("products");

  const supabase = createPublicCachedClient();
  const { count, error } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("status", "active");

  if (error) return 0;
  return count ?? 0;
}
