-- Active tax rules are customer-facing pricing configuration (VAT/GST/sales
-- tax etc.) required to show accurate checkout totals for a market. Customs
-- rules and warehouses remain staff-only. Tax rules are read-only for
-- storefront sessions; writes stay restricted to finance/super admin staff.

BEGIN;

CREATE POLICY "Public read active tax rules" ON public.tax_rules
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

GRANT SELECT ON public.tax_rules TO anon;

COMMIT;
