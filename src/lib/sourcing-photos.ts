export const SOURCING_PHOTO_BUCKET = "sourcing-request-images";
export const MAX_SOURCING_PHOTOS = 4;
export const MAX_SOURCING_PHOTO_BYTES = 10 * 1024 * 1024;

export const SOURCING_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type SourcingPhotoMimeType = (typeof SOURCING_PHOTO_MIME_TYPES)[number];

export function detectSourcingPhotoMime(bytes: Uint8Array): SourcingPhotoMimeType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function extensionForSourcingPhotoMime(mime: SourcingPhotoMimeType): string {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  return "webp";
}

export function sanitizeSourcingPhotoFileName(name: string): string {
  const baseName = name.replace(/^.*[\\/]/, "").trim();
  const cleaned = baseName
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 120);
  return cleaned || "reference-photo";
}
