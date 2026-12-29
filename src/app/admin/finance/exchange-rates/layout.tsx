import { AdminShell } from "@/components/layout/admin-shell";

export const instant = false;

export default function ExchangeRatesLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
