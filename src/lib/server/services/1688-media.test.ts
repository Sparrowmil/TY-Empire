import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { assertApprovedImportImageUrl, downloadApprovedProductImages, ImageImportError } from "./1688-media";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

function withEnv(overrides: Record<string, string | undefined>) {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(overrides)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

describe("approved import image URLs", () => {
  it("allows HTTPS AliCDN/1688 image URLs", () => {
    expect(assertApprovedImportImageUrl("https://cbu01.alicdn.com/img/a.jpg").hostname).toBe(
      "cbu01.alicdn.com",
    );
  });

  it("rejects unapproved hosts, credentials, and plain HTTP by default", () => {
    expect(() => assertApprovedImportImageUrl("https://evil.example.com/a.jpg")).toThrow(ImageImportError);
    expect(() => assertApprovedImportImageUrl("http://cbu01.alicdn.com/a.jpg")).toThrow(/HTTPS/);
    expect(() => assertApprovedImportImageUrl("https://user:pass@cbu01.alicdn.com/a.jpg")).toThrow(
      /credentials/,
    );
    expect(() => assertApprovedImportImageUrl("not a url")).toThrow(ImageImportError);
  });

  it("allows explicit local verification hosts over HTTP only when both env flags are set", () => {
    const restore = withEnv({
      IMPORT_IMAGE_ALLOWED_HOSTS: "127.0.0.1",
      IMPORT_IMAGE_ALLOW_HTTP: "true",
    });
    try {
      expect(assertApprovedImportImageUrl("http://127.0.0.1:9999/a.jpg").hostname).toBe("127.0.0.1");
      expect(() => assertApprovedImportImageUrl("http://127.0.0.2:9999/a.jpg")).toThrow(ImageImportError);
    } finally {
      restore();
    }
  });
});

describe("downloadApprovedProductImages", () => {
  it("downloads approved images and detects the real image type", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JPEG_BYTES, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );
    const images = await downloadApprovedProductImages(
      ["https://cbu01.alicdn.com/img/a.jpg", "https://cbu01.alicdn.com/img/a.jpg"],
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(images).toHaveLength(1);
    expect(images[0].mimeType).toBe("image/jpeg");
    expect(images[0].extension).toBe("jpg");
  });

  it("rejects redirects, wrong content types and spoofed image bytes", async () => {
    const redirectFetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://evil.example" } }));
    await expect(
      downloadApprovedProductImages(["https://cbu01.alicdn.com/a.jpg"], {
        fetchImpl: redirectFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/redirect/);

    const htmlFetch = vi.fn(async () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }));
    await expect(
      downloadApprovedProductImages(["https://cbu01.alicdn.com/a.jpg"], {
        fetchImpl: htmlFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/supported image type/);

    const fakeImageFetch = vi.fn(async () => new Response("not really an image", { status: 200, headers: { "content-type": "image/jpeg" } }));
    await expect(
      downloadApprovedProductImages(["https://cbu01.alicdn.com/a.jpg"], {
        fetchImpl: fakeImageFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/valid JPG, PNG or WebP/);
  });
});
