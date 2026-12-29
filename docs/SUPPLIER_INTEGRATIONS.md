# TY Cosmetics & Beauty Empire — Supplier Integrations

> **Status:** Local implementation only. No external supplier API is connected, no hosted Supabase changes have been pushed, and no live credentials are stored in this repository. Every marketplace connector reports `pending_approval` until documented API access and credentials are approved and configured on the server.

## Principles

- No manual copy/paste from supplier websites is required: imports are staged from a validated product URL or manual data entry and then reviewed, translated, priced, approved and explicitly published.
- No fabricated endpoints, credentials, product data, prices, stock or sync results. When credentials or API approval are missing, connector methods throw `SupplierCapabilityError` without making a network call and the admin UI reports the provider as **pending approval**.
- No assumption that providers share features: every provider exposes a capability report, and unavailable capabilities are shown as `pending_approval`, `restricted`, `not_supported` or `not_configured`.
- Supplier stock/availability is advisory sourcing data and is never presented as stock physically held by TY Empire.
- Supplier costs, source records and internal margins are isolated in staff-only tables and never sent to storefront/customer code.

## Connector Architecture

- Interfaces and types: `src/lib/suppliers/types.ts`
- Provider registry and implementations: `src/lib/server/suppliers/connectors.ts`
- Safe URL parsing: `src/lib/suppliers/url-import.ts`
- Orchestration, staging, pricing, approval, publishing, sync and margin checks: `src/lib/server/services/supplier-hub.ts`
- Admin Server Actions: `src/app/admin/supplier-hub/actions.ts`

The shared provider interface covers: search products, search by URL, search by image, product details, supplier/store info, variants, pricing tiers, MOQ, availability, product updates, and status sync. Each provider reports whether each capability is approved, restricted, unsupported or pending. The persisted registry in `supplier_integrations` / `supplier_capabilities` is kept aligned with the server connector registry.

### Registered providers

| Provider key | Display name | Status | Typical use |
| --- | --- | --- | --- |
| `1688` | 1688 — Cross-border Supplier Connector | `pending_approval` | Official cross-border sourcing (priority connector) |
| `pinduoduo` | Pinduoduo — Affiliate & Merchant APIs | `pending_approval` | Affiliate discovery only where approved; merchant APIs strictly merchant-authorized |
| `alibaba` | Alibaba.com — Future Connector | `pending_approval` | Future connector; no API requested or approved |

### 1688 (official cross-border solution — https://open.1688.com)

Required before live API calls:

1. Business registration and approved developer account on `open.1688.com`.
2. Partner authorization and per-API permission approval for the capabilities being used (keyword search, image search, URL/detail lookup, product details, supplier/store info, SKU/variants, translation, pricing tiers, MOQ, status sync, cross-border listing, orders/logistics where supported).
3. Server-only credentials in environment variables:
   - `TY_1688_CLIENT_ID`
   - `TY_1688_CLIENT_SECRET`
   - `TY_1688_ACCESS_TOKEN`

Until those approvals exist, all API capabilities report `pending_approval` and the secure **manual URL import** fallback (`available`) is used. No endpoint is invented; endpoint integration must be added only from approved official documentation.

### Pinduoduo (https://open.pinduoduo.com, https://jinbao.pinduoduo.com)

The connector deliberately separates:

- **DuoDuo Jinbao affiliate discovery** — product discovery feed only, pending approval. Affiliate product data is **not** treated as wholesale purchasing access.
- **Merchant-authorized store APIs** — `merchant_store_management`, `supplier_store_info`, `orders`, `logistics`, `status_sync` are `restricted` to merchant-authorized stores.
- **Wholesale sourcing/procurement** — `sourcing_procurement`, tiered wholesale pricing and wholesale MOQ are `not_supported`; no approved sourcing API is assumed.
- **Manual URL import** — available fallback for staging approved product URLs.

Server-only credential slots (not required until approved):
- `TY_PINDUODUO_CLIENT_ID`
- `TY_PINDUODUO_CLIENT_SECRET`
- `TY_PINDUODUO_AFFILIATE_TOKEN`

### Alibaba.com (future connector)

No API access has been requested or approved. All API capabilities report `not_supported`; manual URL import remains available. Future server-only credential slots:
- `TY_ALIBABA_CLIENT_ID`
- `TY_ALIBABA_CLIENT_SECRET`

No order, listing, payment or procurement action is performed with any provider without explicit authorization.

## Admin Experience

### Global Supplier Hub → Product Discovery (`/admin/supplier-hub/discovery`)

- Marketplace selector with honest status (`Pending approval` / manual staging fallback), keyword search, product URL import, image search capability indicator (disabled/pending unless approved), and filters for category/price/supplier/MOQ where provider data exists.
- Results grid and preview with source marketplace, supplier store, supplier product ID, supplier currency/price, MOQ, variants and original URL.
- Import button stages the product and never publishes it. Import history links to staging records.
- Provider/sync health section shows last sync, health and capability notes; the **Run sync check** action records a `skipped_pending_approval` sync run instead of pretending to fetch remote data.

### Import Staging (`/admin/supplier-hub/imports` and `/imports/[id]`)

Pipeline: **Discover → Select → Import → Translate → Review → Price → Approve → Publish**

Each staged record preserves:
- original name, translated name, original description, edited customer-facing description
- source marketplace, supplier store identifier/name, supplier product ID, original URL
- images JSON with image-rights basis and notes (`pending_verification`, `supplier_authorized`, `ty_owned`, `unknown`)
- variants and supplier SKU references, MOQ, supplier currency/unit price, price-retrieval timestamp and status
- pricing preview snapshot (market, rule, FX and cost inputs)
- linked draft product, approved/published timestamps and staff actor IDs

Staging records start as `staged` and `product_status='draft'`. Nothing is published automatically. The detail view states honestly when no remote supplier fetch was performed.

#### Duplicate prevention

Database unique constraints prevent duplicates:
- `supplier_product_sources` unique on `(provider_key, supplier_store_identifier, supplier_product_id)` — the same marketplace product from a different supplier store is a distinct source, while re-submitting the same marketplace/store/product routes to the existing staging record.
- `supplier_variant_sources` unique on `(product_source_id, supplier_sku)` — SKU-level mapping prevents duplicate variant rows.
- `market_product_prices` remains unique per `(market_id, variant_id, currency_code)`, so one canonical product carries multiple market prices rather than duplicate country listings.

#### Review, pricing and publishing controls

- Saving review fields keeps the original supplier description and stores the edited customer-facing description separately.
- Pricing preview requires a valid active market, reporting currency, active FX rates, rule version and cost inputs. Supplier price observations are recorded in `supplier_price_history` without overwriting existing approved market prices.
- If supplier price, currency or MOQ changes after a preview was calculated, approval is blocked until pricing is recalculated.
- Approval (send to `approved`) creates/updates the draft product, variants, supplier links and **inactive** market price rows linked to the cost calculation and rule version snapshot. It does not activate prices.
- Publishing is a separate explicit action: it verifies approval, review fields, image-rights confirmation and linked market prices, activates the market prices, flips the product to `active` and marks the source `published`. It refuses to publish if no approved prices are linked.
- Rejecting a staged import leaves the product unpublished; rejected/archived records cannot be priced.

## Synchronization and Margin Protection

- `supplier_sync_runs` records every sync check/publication attempt with provider, run type, status, counts, details and timestamps. Live calls honor provider permissions/rate limits only once approved; currently they resolve to `skipped_pending_approval`.
- `runMarginProtectionCheck` runs when FX rates, market rates, currency metadata or supplier prices change. It recalculates estimated landed cost from the stored cost snapshot using current FX/buffers, converts it to the market currency with exact decimal-safe arithmetic, and compares it with the **existing approved selling price**.
- If the approved price's estimated gross margin falls below the alert threshold or configured minimum margin, a `pricing_alerts` row and staff notification are created. The approved retail price is **not** changed silently; staff must review and explicitly reprice.
- Alerts can be acknowledged/resolved/dismissed from `/admin/finance/exchange-rates`; resolution notes are stored.

## Tests

- Unit: `src/lib/server/suppliers/connectors.test.ts` — pending-approval status, capability separation, Pinduoduo affiliate vs merchant vs sourcing distinction, Alibaba honesty, no network calls, URL parser security.
- Local DB integration: `tests/integration/local-db-global-hub.test.ts` — capability registry persistence/RLS, duplicate source/SKU constraints, rule uniqueness, append-only cost/history, alert permissions, snapshot privacy.
- Browser verification: staged a fixture 1688 URL, confirmed duplicate routing, review save, pricing preview, stale preview block, approval, explicit publish, storefront visibility, margin alert without price change, and no supplier-cost leakage.

## Required environment variables

Only server-side environment slots exist; values are never committed or exposed to the browser. Missing values do not enable a connector; status stays `pending_approval`.

```text
TY_1688_CLIENT_ID
TY_1688_CLIENT_SECRET
TY_1688_ACCESS_TOKEN
TY_PINDUODUO_CLIENT_ID
TY_PINDUODUO_CLIENT_SECRET
TY_PINDUODUO_AFFILIATE_TOKEN
TY_ALIBABA_CLIENT_ID
TY_ALIBABA_CLIENT_SECRET
```

## Curated 1688 Import-on-Order Workflow (TMAPI, Local Implementation)

This is a separate server-side curated import path from the official `pending_approval` 1688 connector above. It allows staff to preview a 1688 offer through TMAPI, translate/storefront-edit the content, set landed-cost pricing, and publish an import-on-demand product. No live TMAPI token is stored in the repository; local verification uses a mock TMAPI/image server on `127.0.0.1`.

- **Server services:** `src/lib/server/services/tmapi.ts` (`GET {TMAPI_BASE_URL}/item_detail?item_id=...&language=zh` with `apikey` header from `TMAPI_TOKEN`; HTTPS required except localhost testing), `src/lib/1688.ts` (offer URL parsing, payload parsing, image host validation, neutral slug fallback), `src/lib/1688-pricing.ts` (decimal-safe landed-cost calculation mirrored by SQL), `src/lib/server/services/1688-media.ts` (allowlisted image download, magic-byte MIME check, max count/size).
- **Admin workflow (`/admin/import`):** fetch preview by 1688 offer URL/ID; review parsed title, supplier store, Chinese labels, sold-out variants, approved images and NGN estimates; edit English title/slug/description/variant labels; choose images and publish status; commit atomically via `import_1688_product`. Pricing inputs are FX rate CNY→NGN, freight per kg NGN, and profit margin multiplier.
- **Pricing formula:** `((supplier cost CNY + domestic China shipping CNY) × FX rate + weight kg × freight per kg NGN) × margin multiplier`, rounded to the nearest 100 NGN; customer prices stored as integer kobo. Staff can edit defaults in `/admin/settings`, which recalculates mapped published variants through `recalculate_all_ngn_prices`.
- **Procurement (`/admin/orders/[id]`):** after verified payment moves an order with mapped items to `pending_1688_purchase`, staff see an admin-only supplier purchase list with store, offer ID, 1688 SKU ID, Chinese SKU label with copy control, CNY cost/MOQ, safe external offer link, and customer delivery snapshot. Customers never receive these details; non-admin access is redirected/blocked.
- **Media delivery:** downloaded images live in the private `product-media` bucket and are served to the storefront through `/media/[...path]` only for active product images.
- **Local env slots:** `TMAPI_TOKEN`, `TMAPI_BASE_URL` (default `https://api.tmapi.top/1688`), plus local-test-only `IMPORT_IMAGE_ALLOWED_HOSTS` and `IMPORT_IMAGE_ALLOW_HTTP` (leave unset in production). These are server-only and never prefixed with `NEXT_PUBLIC_`.
