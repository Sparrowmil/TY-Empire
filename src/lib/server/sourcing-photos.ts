import "server-only";

import { SOURCING_PHOTO_BUCKET } from "@/lib/sourcing-photos";
import { createServiceClient } from "@/lib/supabase/admin";

const SIGNED_URL_TTL_SECONDS = 60 * 60;

export async function signSourcingPhotoPaths(paths: string[]): Promise<Map<string, string>> {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  if (uniquePaths.length === 0) return new Map();

  try {
    const service = createServiceClient();
    const entries = await Promise.all(
      uniquePaths.map(async (storagePath) => {
        const { data, error } = await service.storage
          .from(SOURCING_PHOTO_BUCKET)
          .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
        if (error || !data?.signedUrl) return null;
        return [storagePath, data.signedUrl] as const;
      }),
    );
    return new Map(entries.filter((entry): entry is readonly [string, string] => entry !== null));
  } catch {
    return new Map();
  }
}
