"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { nairaStringToKobo } from "@/lib/money";
import { getAuthenticatedUser } from "@/lib/server/auth";
import {
  detectSourcingPhotoMime,
  extensionForSourcingPhotoMime,
  MAX_SOURCING_PHOTO_BYTES,
  MAX_SOURCING_PHOTOS,
  sanitizeSourcingPhotoFileName,
  SOURCING_PHOTO_BUCKET,
  type SourcingPhotoMimeType,
} from "@/lib/sourcing-photos";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { sourcingRequestSchema } from "@/lib/validation/schemas";

export type SourcingActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  requestNumber?: string;
  requiresAuth?: boolean;
  photoCount?: number;
};

type ValidatedPhoto = {
  fileName: string;
  mimeType: SourcingPhotoMimeType;
  extension: string;
  bytes: Uint8Array;
  sizeBytes: number;
};

export async function submitSourcingRequest(
  _prev: SourcingActionState,
  formData: FormData,
): Promise<SourcingActionState> {
  const user = await getAuthenticatedUser();
  if (!user) {
    return {
      status: "error",
      requiresAuth: true,
      message: "Please sign in or create an account to submit and track your sourcing request.",
    };
  }

  const parsed = sourcingRequestSchema.safeParse({
    productName: formData.get("productName"),
    description: formData.get("description"),
    productUrl: formData.get("productUrl") || "",
    supplierMarketplace: formData.get("supplierMarketplace") || "",
    sourceCountry: formData.get("sourceCountry") || "",
    quantity: formData.get("quantity"),
    preferredVariant: formData.get("preferredVariant") || "",
    budgetNaira: formData.get("budgetNaira") || "",
    additionalInstructions: formData.get("additionalInstructions") || "",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Please review your request fields.",
    };
  }

  let budgetKobo: number | null = null;
  if (parsed.data.budgetNaira && parsed.data.budgetNaira.trim().length > 0) {
    try {
      budgetKobo = Number(nairaStringToKobo(parsed.data.budgetNaira));
    } catch {
      return {
        status: "error",
        message: "Enter a valid budget amount in Naira (e.g. 150000).",
      };
    }
  }

  const photoEntries = formData
    .getAll("photos")
    .filter((entry): entry is File => entry instanceof File && entry.size > 0);
  if (photoEntries.length > MAX_SOURCING_PHOTOS) {
    return {
      status: "error",
      message: `You can attach up to ${MAX_SOURCING_PHOTOS} reference photos.`,
    };
  }

  const validatedPhotos: ValidatedPhoto[] = [];
  try {
    for (const file of photoEntries) {
      if (file.size > MAX_SOURCING_PHOTO_BYTES) {
        return {
          status: "error",
          message: "Each reference photo must be 10 MB or smaller.",
        };
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_SOURCING_PHOTO_BYTES) {
        return {
          status: "error",
          message: "Each reference photo must be a valid image of 10 MB or smaller.",
        };
      }
      const mimeType = detectSourcingPhotoMime(bytes);
      if (!mimeType) {
        return {
          status: "error",
          message: "Reference photos must be valid JPG, PNG or WebP images.",
        };
      }
      validatedPhotos.push({
        fileName: sanitizeSourcingPhotoFileName(file.name),
        mimeType,
        extension: extensionForSourcingPhotoMime(mimeType),
        bytes,
        sizeBytes: bytes.byteLength,
      });
    }
  } catch {
    return {
      status: "error",
      message: "We could not read the selected reference photos. Please choose them again.",
    };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("sourcing_requests")
      .insert({
        customer_id: user.id,
        product_name: parsed.data.productName,
        description: parsed.data.description,
        product_url: parsed.data.productUrl || null,
        supplier_marketplace: parsed.data.supplierMarketplace || null,
        source_country: parsed.data.sourceCountry || null,
        quantity: parsed.data.quantity,
        preferred_variant: parsed.data.preferredVariant || null,
        customer_budget_kobo: budgetKobo,
        additional_instructions: parsed.data.additionalInstructions || null,
        status: "submitted",
      })
      .select("id, request_number")
      .single();

    if (error || !data) {
      return {
        status: "error",
        message: "We could not save your sourcing request right now. Please try again.",
      };
    }

    if (validatedPhotos.length > 0) {
      const uploadedPaths: string[] = [];
      let service: ReturnType<typeof createServiceClient> | null = null;
      const rollback = async () => {
        if (!service) return;
        if (uploadedPaths.length > 0) {
          try {
            await service.storage.from(SOURCING_PHOTO_BUCKET).remove(uploadedPaths);
          } catch {
            // Request deletion below still removes the database references.
          }
        }
        try {
          await service.from("sourcing_requests").delete().eq("id", data.id);
        } catch {
          // Best-effort cleanup; surface the original failure to the customer.
        }
      };

      try {
        service = createServiceClient();
        for (const photo of validatedPhotos) {
          const storagePath = `${user.id}/${data.id}/${randomUUID()}.${photo.extension}`;
          const { error: uploadError } = await service.storage
            .from(SOURCING_PHOTO_BUCKET)
            .upload(storagePath, photo.bytes, {
              contentType: photo.mimeType,
              cacheControl: "3600",
              upsert: false,
            });
          if (uploadError) {
            await rollback();
            return {
              status: "error",
              message:
                "We could not upload your reference photos, so your request was not submitted. Please try again.",
            };
          }
          uploadedPaths.push(storagePath);
        }

        const { error: imageError } = await service.from("sourcing_request_images").insert(
          validatedPhotos.map((photo, index) => ({
            sourcing_request_id: data.id,
            storage_path: uploadedPaths[index],
            file_name: photo.fileName,
            mime_type: photo.mimeType,
            size_bytes: photo.sizeBytes,
          })),
        );
        if (imageError) {
          await rollback();
          return {
            status: "error",
            message:
              "We could not attach your reference photos, so your request was not submitted. Please try again.",
          };
        }
      } catch {
        await rollback();
        return {
          status: "error",
          message:
            "We could not upload your reference photos, so your request was not submitted. Please try again.",
        };
      }
    }

    revalidatePath("/account/requests");
    revalidatePath("/admin/modules/import-requests");
    const photoNote =
      validatedPhotos.length > 0
        ? ` ${validatedPhotos.length} reference photo${validatedPhotos.length === 1 ? "" : "s"} attached.`
        : "";
    return {
      status: "success",
      requestNumber: data.request_number,
      photoCount: validatedPhotos.length,
      message: `Your sourcing request ${data.request_number} has been submitted for review.${photoNote}`,
    };
  } catch {
    return {
      status: "error",
      message: "Sourcing service is temporarily unavailable.",
    };
  }
}
