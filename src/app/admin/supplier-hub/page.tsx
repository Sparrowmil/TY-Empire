import { redirect } from "next/navigation";

export const instant = false;

export default function SupplierHubIndexPage() {
  redirect("/admin/supplier-hub/discovery");
}
