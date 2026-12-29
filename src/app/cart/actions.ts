"use server";

import { revalidatePath } from "next/cache";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { resolveVariantPricesForMarket } from "@/lib/server/services/market-pricing";
import { getMarketContext } from "@/lib/server/services/markets";
import { createClient } from "@/lib/supabase/server";

export type CartActionResult = {
  ok: boolean;
  requiresAuth?: boolean;
  message: string;
};

async function getOrCreateUserCartId(
  userId: string,
  marketId: string | null,
): Promise<string> {
  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("carts")
    .select("id, market_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (existing?.id) {
    if (marketId && existing.market_id !== marketId) {
      await supabase
        .from("carts")
        .update({ market_id: marketId })
        .eq("id", existing.id);
    }
    return existing.id;
  }

  const { data: created, error } = await supabase
    .from("carts")
    .insert({ user_id: userId, status: "active", market_id: marketId })
    .select("id")
    .single();

  if (error || !created) {
    throw error ?? new Error("Unable to create cart.");
  }

  return created.id;
}

export async function addToCart(
  variantId: string,
  quantity: number,
): Promise<CartActionResult> {
  const user = await getAuthenticatedUser();
  if (!user) {
    return {
      ok: false,
      requiresAuth: true,
      message: "Please sign in to add items to your cart.",
    };
  }

  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
    return { ok: false, message: "Quantity must be between 1 and 99." };
  }

  try {
    const supabase = await createClient();
    const { data: variant } = await supabase
      .from("product_variants")
      .select("id, product_id, is_active, unit_price_kobo, compare_at_price_kobo")
      .eq("id", variantId)
      .eq("is_active", true)
      .maybeSingle();

    if (!variant) {
      return { ok: false, message: "This product option is no longer available." };
    }

    const { data: parentProduct } = await supabase
      .from("products")
      .select("id, status")
      .eq("id", variant.product_id)
      .eq("status", "active")
      .maybeSingle();

    if (!parentProduct) {
      return { ok: false, message: "This product is no longer available for purchase." };
    }

    const market = await getMarketContext();
    const { prices, unavailableProductIds } = await resolveVariantPricesForMarket({
      market,
      variants: [
        {
          id: variant.id,
          productId: variant.product_id,
          unitPriceKobo: variant.unit_price_kobo,
          compareAtPriceKobo: variant.compare_at_price_kobo,
        },
      ],
    });

    if (unavailableProductIds.has(variant.product_id)) {
      return {
        ok: false,
        message: `This item is not available in ${market.market.name}.`,
      };
    }

    if (!prices.has(variant.id)) {
      return {
        ok: false,
        message: `This item is not priced in ${market.currency.code} for ${market.market.name}. Choose another currency or request a quotation.`,
      };
    }

    const cartId = await getOrCreateUserCartId(
      user.id,
      market.market.id || null,
    );
    const { data: existingItem } = await supabase
      .from("cart_items")
      .select("id, quantity")
      .eq("cart_id", cartId)
      .eq("variant_id", variantId)
      .maybeSingle();

    if (existingItem) {
      const nextQty = Math.min(99, existingItem.quantity + quantity);
      const { error } = await supabase
        .from("cart_items")
        .update({ quantity: nextQty })
        .eq("id", existingItem.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("cart_items").insert({
        cart_id: cartId,
        variant_id: variantId,
        quantity,
      });
      if (error) throw error;
    }

    revalidatePath("/cart");
    return { ok: true, message: "Added to your cart." };
  } catch {
    return { ok: false, message: "Could not add item to your cart right now." };
  }
}

export async function removeCartItem(formData: FormData) {
  const itemId = String(formData.get("itemId") ?? "");
  const user = await getAuthenticatedUser();
  if (!user || !itemId) return;

  const supabase = await createClient();
  const { error } = await supabase.from("cart_items").delete().eq("id", itemId);
  if (error) {
    throw error;
  }
  revalidatePath("/cart");
}

export async function updateCartItemQuantity(formData: FormData) {
  const itemId = String(formData.get("itemId") ?? "");
  const quantity = Number(formData.get("quantity"));
  const user = await getAuthenticatedUser();
  if (!user || !itemId || !Number.isSafeInteger(quantity) || quantity < 0) return;

  const supabase = await createClient();
  if (quantity === 0) {
    const { error } = await supabase.from("cart_items").delete().eq("id", itemId);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from("cart_items")
      .update({ quantity: Math.min(99, quantity) })
      .eq("id", itemId);
    if (error) throw error;
  }
  revalidatePath("/cart");
}
