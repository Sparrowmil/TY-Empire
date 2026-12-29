import { describe, expect, it } from "vitest";
import {
  detectSourcingPhotoMime,
  extensionForSourcingPhotoMime,
  sanitizeSourcingPhotoFileName,
} from "./sourcing-photos";

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

describe("sourcing photo helpers", () => {
  it("detects JPEG, PNG and WebP from magic bytes", () => {
    expect(detectSourcingPhotoMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(
      detectSourcingPhotoMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00)),
    ).toBe("image/png");
    expect(
      detectSourcingPhotoMime(
        bytes(0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50),
      ),
    ).toBe("image/webp");
  });

  it("rejects unknown or truncated file signatures", () => {
    expect(detectSourcingPhotoMime(bytes())).toBeNull();
    expect(detectSourcingPhotoMime(bytes(0x25, 0x50, 0x44, 0x46))).toBeNull();
    expect(detectSourcingPhotoMime(bytes(0x52, 0x49, 0x46, 0x46, 0x00))).toBeNull();
    expect(
      detectSourcingPhotoMime(bytes(0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x41, 0x56, 0x49, 0x20)),
    ).toBeNull();
  });

  it("maps MIME types to storage extensions", () => {
    expect(extensionForSourcingPhotoMime("image/jpeg")).toBe("jpg");
    expect(extensionForSourcingPhotoMime("image/png")).toBe("png");
    expect(extensionForSourcingPhotoMime("image/webp")).toBe("webp");
  });

  it("sanitizes display file names without keeping directories", () => {
    expect(sanitizeSourcingPhotoFileName("../../My Photo (1).PNG")).toBe("My_Photo_1_.PNG");
    expect(sanitizeSourcingPhotoFileName("C:\\Users\\me\\rose look.webp")).toBe("rose_look.webp");
    expect(sanitizeSourcingPhotoFileName("...")).toBe("reference-photo");
    expect(sanitizeSourcingPhotoFileName(`${"a".repeat(200)}.jpg`)).toHaveLength(120);
  });
});
