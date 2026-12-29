import "server-only";

import {
  isAllowedImportImageHost,
  MAX_1688_IMAGES,
} from "@/lib/1688";
import {
  detectSourcingPhotoMime,
  extensionForSourcingPhotoMime,
  MAX_SOURCING_PHOTO_BYTES,
  type SourcingPhotoMimeType,
} from "@/lib/sourcing-photos";

export const PRODUCT_MEDIA_BUCKET = "product-media";
const MAX_PRODUCT_IMAGE_BYTES = MAX_SOURCING_PHOTO_BYTES;

export class ImageImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageImportError";
  }
}

export type DownloadedProductImage = {
  bytes: Uint8Array;
  mimeType: SourcingPhotoMimeType;
  extension: string;
};

function extraAllowedHosts(): string[] {
  return (process.env.IMPORT_IMAGE_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase().replace(/^\.+/, ""))
    .filter(Boolean);
}

/**
 * Only approved marketplace image hosts may be fetched server-side to prevent SSRF.
 * Production defaults to HTTPS AliCDN/1688 hosts. Local verification can opt in to
 * extra exact hosts (and localhost HTTP) through server-only env flags.
 */
export function assertApprovedImportImageUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new ImageImportError("One of the selected images has an invalid URL.");
  }
  if (url.username || url.password) {
    throw new ImageImportError("Image URLs must not contain credentials.");
  }
  const host = url.hostname.toLowerCase();
  const extras = extraAllowedHosts();
  if (!isAllowedImportImageHost(host, extras)) {
    throw new ImageImportError(
      `Image host "${host}" is not an approved 1688/AliCDN image host.`,
    );
  }
  if (url.protocol !== "https:") {
    const isExtraHost = extras.includes(host);
    const isLocalHost = host === "localhost" || host === "127.0.0.1";
    const localHttpEnabled =
      process.env.IMPORT_IMAGE_ALLOW_HTTP === "true" && isExtraHost && isLocalHost;
    if (url.protocol !== "http:" || !localHttpEnabled) {
      throw new ImageImportError("Product images must be downloaded over HTTPS.");
    }
  }
  return url;
}

export async function downloadApprovedProductImages(
  urls: string[],
  options: { fetchImpl?: typeof fetch } = {},
): Promise<DownloadedProductImage[]> {
  const unique = Array.from(new Set(urls.map((url) => url.trim()).filter(Boolean)));
  if (unique.length > MAX_1688_IMAGES) {
    throw new ImageImportError(`Select at most ${MAX_1688_IMAGES} product images.`);
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const downloaded: DownloadedProductImage[] = [];

  for (const rawUrl of unique) {
    const url = assertApprovedImportImageUrl(rawUrl);
    let response: Response;
    try {
      response = await fetchImpl(url.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "image/jpeg,image/png,image/webp",
          "User-Agent": "TYEmpireImporter/1.0",
          Referer: "https://www.1688.com/",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      throw new ImageImportError(
        isTimeout
          ? "Downloading a selected image timed out. Please retry."
          : "Unable to download a selected image. Please retry.",
      );
    }

    if (response.status >= 300 && response.status < 400) {
      throw new ImageImportError("Selected image downloads must not redirect to another location.");
    }
    if (!response.ok) {
      throw new ImageImportError(`An image download failed with HTTP ${response.status}.`);
    }

    const declaredType = response.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    if (
      declaredType &&
      !["image/jpeg", "image/png", "image/webp", "application/octet-stream"].includes(declaredType)
    ) {
      throw new ImageImportError("A selected image URL did not return a supported image type.");
    }

    const declaredLength = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PRODUCT_IMAGE_BYTES) {
      throw new ImageImportError("Each product image must be 10 MB or smaller.");
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_PRODUCT_IMAGE_BYTES) {
      throw new ImageImportError("Each product image must be a valid image of 10 MB or smaller.");
    }
    const mimeType = detectSourcingPhotoMime(bytes);
    if (!mimeType) {
      throw new ImageImportError("Selected images must be valid JPG, PNG or WebP files.");
    }
    downloaded.push({
      bytes,
      mimeType,
      extension: extensionForSourcingPhotoMime(mimeType),
    });
  }

  return downloaded;
}
