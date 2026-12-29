import { io } from "next/cache";
import { NextResponse } from "next/server";
import { PRODUCT_MEDIA_BUCKET } from "@/lib/server/services/1688-media";
import { createAdminServiceClient } from "@/lib/supabase/admin-service";

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function isSafeStoragePath(segments: string[]): boolean {
  if (segments.length === 0) return false;
  return segments.every(
    (segment) =>
      segment.length > 0 &&
      segment !== "." &&
      segment !== ".." &&
      /^[A-Za-z0-9._-]+$/.test(segment),
  );
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  await io();

  const { path: segments } = await context.params;
  if (!isSafeStoragePath(segments)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const relativePath = segments.join("/");
  const extension = segments[segments.length - 1]?.split(".").pop()?.toLowerCase() ?? "";
  const contentType = CONTENT_TYPES[extension];
  if (!contentType) {
    return new NextResponse("Not found", { status: 404 });
  }

  try {
    const service = createAdminServiceClient();
    const { data: imageRow } = await service
      .from("product_images")
      .select("product_id")
      .eq("storage_path", relativePath)
      .maybeSingle();
    if (!imageRow) {
      return new NextResponse("Not found", { status: 404 });
    }

    const { data: product } = await service
      .from("products")
      .select("status")
      .eq("id", imageRow.product_id)
      .maybeSingle();
    if (!product || product.status !== "active") {
      return new NextResponse("Not found", { status: 404 });
    }

    const { data: object, error } = await service.storage
      .from(PRODUCT_MEDIA_BUCKET)
      .download(relativePath);
    if (error || !object) {
      return new NextResponse("Not found", { status: 404 });
    }

    const bytes = await object.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
