import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

const linkClass =
  "relative inline-flex flex-col items-center gap-0.5 text-pure/85 transition-colors hover:text-goldlight";

async function getCartItemCount(): Promise<number> {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return 0;
    const supabase = await createClient();
    const { data: cart } = await supabase
      .from("carts")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    if (!cart) return 0;
    const { count } = await supabase
      .from("cart_items")
      .select("id", { count: "exact", head: true })
      .eq("cart_id", cart.id);
    return count ?? 0;
  } catch {
    return 0;
  }
}

function CartBadge({ count }: { count: number }) {
  return (
    <span className="absolute -top-2 -right-2.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-goldlight px-1 text-[10px] font-bold text-onyx">
      {count}
    </span>
  );
}

export function CartLinkFallback() {
  return (
    <Link href="/cart" aria-label="Shopping cart" className={linkClass}>
      <span className="relative inline-flex">
        <ShoppingBag className="h-[21px] w-[21px]" strokeWidth={1.7} />
        <CartBadge count={0} />
      </span>
      <span className="hidden text-[10px] font-medium sm:block">Cart</span>
    </Link>
  );
}

export async function CartLink() {
  const count = await getCartItemCount();
  return (
    <Link href="/cart" aria-label={`Shopping cart, ${count} items`} className={linkClass}>
      <span className="relative inline-flex">
        <ShoppingBag className="h-[21px] w-[21px]" strokeWidth={1.7} />
        <CartBadge count={count} />
      </span>
      <span className="hidden text-[10px] font-medium sm:block">Cart</span>
    </Link>
  );
}
