# TY Cosmetics & Beauty Empire — Security Model

## Defense in Depth

1. **Authentication:** Supabase Auth (HTTP-only cookie sessions via `@supabase/ssr`).
2. **Edge/Proxy Protection:** `src/proxy.ts` refreshes tokens and blocks unauthenticated access to `/account/*` and `/admin/*`.
3. **Server Authorization:** Every Server Component, Server Action, and Route Handler verifies identity and role via `requireAuthenticatedUser()` / `requireUserRole([...])`.
4. **Database Authorization (RLS):** Row Level Security is enabled on 100% of exposed `public` tables with explicit least-privilege `GRANT`s after `REVOKE ALL FROM anon, authenticated`.
5. **Credential Isolation:** Service-role keys (`SUPABASE_SERVICE_ROLE_KEY`), Paystack secret (`PAYSTACK_SECRET_KEY`), and Resend API key (`RESEND_API_KEY`) are never imported in client code or prefixed with `NEXT_PUBLIC_`.

## Role Permission Matrix

| Resource | `customer` | `customer_support` | `sourcing_officer` | `finance_officer` | `store_manager` | `super_admin` |
| --- | --- | --- | --- | --- | --- | --- |
| Own profile / addresses / cart / notifications | Read/Write | Own only | Own only | Own only | Own only | Read/Write |
| `user_roles` | Read own | Read own | Read own | Read own | Read own | Full |
| Public active catalogue | Read | Read | Read | Read | Full | Full |
| `inventory` & `inventory_movements` | None | Read | Read | None | Read/Insert | Full |
| `suppliers` & `supplier_products` | None | None | Read/Write | Read | None | Full |
| `quotation_internal_costs` | None | None | Read/Write | Read | None | Full |
| `sourcing_requests` | Own R/C | Read | Full | Read | Read | Full |
| `quotations` (customer-facing) | Own Read | Read | Full | Read | Read | Full |
| `orders` / `order_items` / `fulfilments` | Own Read | Read | Read (import) | Read | Read/Update | Full |
| `payments` / `payment_allocations` | Own Read | Read | None | Read/Write | Read | Full |
| `refunds` | Own Read | Read | None | Read/Write | None | Full |
| `shipments` / `shipment_events` | Own Read (visible) | Read | Full | Read | Read/Write | Full |
| `business_settings` | Public keys only | Public + read | Public + read | Public + read | Read | Full |
| `audit_logs` | None | None | None | None | None | Read/Insert |
| `webhook_events` | None | None | None | Read | None | Read |
| `markets` / `market_currencies` / `market_settings` | Active read | Read | Read | Read | Manage | Full |
| `market_product_prices` / `market_product_availability` / `localized_products` / `market_return_policies` | Active/available read | Read | Read | Read | Manage | Full |
| `currencies` / `countries` / `payment_providers` / `payment_provider_*` | Active read | Read | Read | Read | Read | Full |
| `payment_provider_configs` | None | Read | Read | Read | Read | Full |
| `shipping_providers` / `shipping_zones` / `shipping_methods` / `shipping_rates` | Active read | Read | Read | Read | Manage | Full |
| `exchange_rates` | None | None | Read | Manage | Read | Full |
| `tax_rules` | Active read | Read | Read | Manage | Read | Full |
| `customs_rules` | None | None | Read | Manage | Read | Full |
| `warehouses` | None | Read | Read | Read | Read | Full |

*Privileged mutations (payment verification, order totals, role changes, quotation acceptance, inventory reservation/expiry, refund approval) execute via server-side services or `SECURITY DEFINER` PostgreSQL RPCs with `SET search_path = ''` and explicit caller checks.*

## Protected Columns & Anti-Tampering Controls

- Customers cannot `INSERT` or `UPDATE` `user_roles`, `orders`, `order_items`, `payments`, `payment_allocations`, `refunds`, `quotations`, `quotation_internal_costs`, `suppliers`, `supplier_products`, `inventory`, `inventory_movements`, `business_settings`, or `audit_logs`.
- Frontend prices and cart totals are ignored at checkout; all totals are recalculated authoritatively on the server from database records using integer kobo arithmetic.
- Paystack webhooks require valid HMAC-SHA512 `x-paystack-signature` verification using timing-safe comparison and idempotent `webhook_events` recording before updating any payment or order record.
- `open redirect` protection validates `next` query paths strictly (`startsWith("/") && !startsWith("//")`).
- Storage buckets (to be configured in Supabase) separate public product media from private customer sourcing attachments and shipment documents (served via short-lived signed URLs, MIME/size checked).

## Global Commerce Controls

- **Market activation gating:** Trigger `markets_enforce_activation` + `public.market_configuration_complete()` reject any transition to `active` until payment, shipping, legal review, and support readiness are configured and verified. A market cannot be activated merely by changing its status.
- **Market admin permissions:** `super_admin` and `store_manager` manage markets, market currencies, market settings, market prices, availability, shipping configuration, return policies, and localized products. `super_admin` alone manages currencies, countries, payment providers/currencies/configs. `super_admin` and `finance_officer` manage exchange rate snapshots, tax rules, and customs rules. Staff read access is limited to the five staff roles.
- **No secrets in configuration:** Admin payment provider config accepts only non-secret JSON (`public_config`); keys matching `secret`, `private`, `password`, or `token` are rejected recursively. Provider secrets remain in server environment variables (`PAYSTACK_SECRET_KEY`, etc.) and are never exposed to the browser.
- **No browser trust:** Browser redirects are never treated as payment confirmation; payment verification and webhook signature checks run server-side through registered payment adapters. Market/currency cookies are customer preferences validated against active DB markets/currencies with default fallback; geolocation is never used as the authority for market, shipping, or tax.
- **No fabricated rates or quotations:** Shipping options/rates and tax/customs rules come only from configured database tables. Tax rules are read-only publicly when active; customs rules and exchange rates remain staff-only. Missing configuration renders explicit "not configured / quotation" states rather than invented figures.
- **Confidentiality & FX integrity:** Supplier costs and internal margins remain physically isolated and are never read by storefront/market pricing services. Market pricing never converts NGN prices to other currencies automatically; unavailable/unpriced items cannot be added to cart or checked out. Historical transactions preserve original currency and amount; FX snapshots are append-only reference data.

## Global Supplier Hub Controls

- **Staff-only supplier data:** `supplier_integrations`, `supplier_capabilities`, `supplier_import_jobs`, `supplier_sync_runs`, `supplier_product_sources`, `supplier_variant_sources`, `supplier_price_history`, `product_cost_calculations`, `pricing_alerts`, `pricing_rule_versions`, and `order_pricing_snapshots` are readable only by the five staff roles; customers and `anon` have no access and no grants. Supplier cost breakdowns and margins are never in client bundles or storefront queries.
- **Role-scoped writes:** sourcing/catalog roles (`super_admin`, `store_manager`, `sourcing_officer`) manage supplier staging and connector registry; finance/catalog (`super_admin`, `finance_officer`) manage exchange rates, currency metadata, pricing rules and alerts where configured; least-privilege grants are set after `REVOKE ALL`.
- **Append-only controls:** `supplier_price_history` and `product_cost_calculations` reject updates/deletes via grants/policies; `order_pricing_snapshots` is insert-only for the app and DB trigger `order_pricing_snapshots_immutable` rejects updates.
- **Connector honesty:** no fabricated endpoints or credentials; all provider methods without approved server env credentials throw `SupplierCapabilityError` without network access. Pinduoduo affiliate discovery is not wholesale purchasing access; merchant APIs are restricted to authorized stores; Alibaba capabilities are `not_supported`.
- **FX/provider policy:** `fx.providers` records `manual` as available and external provider as `not_configured`; no hardcoded rates; money uses integer minor units/BigInt with currency exponents, never JS floats.
- **Checkout integrity:** immutable order pricing snapshots preserve original order currency, payment currency, provider, minor-unit item totals and destination/tax context; settlement currency is only populated when the provider asserts it.

## 1688 Import, Media & Procurement Controls

- **Admin-only supplier data:** `sourcing_1688_map` and `pricing_settings` enable RLS with admin-only policies and revoke `anon`/`PUBLIC`; supplier cost, CNY amounts, store names, offer/SKU IDs and exact Chinese labels are never selected by storefront queries or included in client components.
- **Neutral customer-facing SKUs:** imported variant SKUs auto-generate with a `TY-` prefix; `1688` appears only in admin-only sourcing records and admin UI labels.
- **Server-only TMAPI credentials:** `TMAPI_TOKEN` and `TMAPI_BASE_URL` are server-only environment variables. The token is sent only in the server-side `apikey` header; the import UI reports configured/not configured without exposing the token. Official 1688 API connectors remain `pending_approval`; TMAPI preview is the implemented server-side path for curated imports.
- **SSRF-safe image import:** selected image URLs must use HTTPS on approved AliCDN/1688 hosts; redirects are rejected, responses are size/MIME checked by magic bytes, and private-media storage paths are generated server-side. Local-only overrides (`IMPORT_IMAGE_ALLOWED_HOSTS`, `IMPORT_IMAGE_ALLOW_HTTP`) are disabled in production and must stay unset there.
- **Private product media:** the `product-media` bucket is private with admin-only storage policies. `/media/[...path]` rejects traversal/unsafe segments and non-image extensions, verifies the path maps to an active product image via the service-role client, and returns 404 for missing/inactive/draft product images.
- **Never trust browser redirects:** `/checkout/verify` looks up the payment by reference scoped to the authenticated customer, then either displays a verified state already recorded or verifies server-side with Paystack and calls `record_verified_payment` via the service-role client. Local unresolved payments remain pending; unknown or foreign references return "Payment not found"; a missing reference returns "Payment reference missing".
- **Admin procurement access:** `/admin/orders/[id]` requires an authenticated admin. Non-admin customers are redirected to `/admin/login?error=not_authorized` by `AdminShell` and never receive supplier purchase details; the page also keeps its own `isAdminUser` guard. Legacy `/admin/modules/orders/[id]` links to the 1688 Procurement view.
- **Honest stock and payment state:** supplier stock is advisory import data, never TY warehouse stock; orders remain pending/unpaid until server-side verification or the signed webhook records a payment. Admin CNY costs are display-formatted only and never used for customer pricing.
