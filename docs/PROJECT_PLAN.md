# TY Cosmetics & Beauty Empire — Project Plan

> **Business:** TY Cosmetics & Beauty Empire Ltd.  
> **Tagline:** Your World of Beauty, Fashion & Lifestyle.  
> **Market & Currency:** Nigeria (`NGN`, integer kobo in database and services).  
> **Model:** Hybrid ready-stock retail + import-on-demand sourcing (centralized retailer, not a multi-vendor marketplace).

## Phase Status Overview

| Phase | Scope | Status |
| --- | --- | --- |
| Phase 1 | Repository assessment, technical audit, architecture documentation | Completed |
| Phase 2 | Normalized database schema, migrations, constraints, RLS, seed data | In Progress |
| Phase 3 | Supabase client utilities, auth, profiles, typed backend services | In Progress |
| Phase 4 | Brand design system (`#171717`, `#D5BFA6`, `#F5F0E8`, `#FFFFFF`, `#8B6B55`), app shell, storefront foundation | In Progress |
| Phase 5 | Product catalogue, categories, variants, inventory, search & filters | Pending |
| Phase 6 | Cart, addresses, atomic order creation, stock reservation, Paystack checkout | Pending |
| Phase 7 | Import-on-demand requests, suppliers, private cost model, quotations, acceptance | Pending |
| Phase 8 | Shipments, customs tracking, Nigeria arrival, local delivery, notifications (Resend) | Pending |
| Phase 9 | Administration workspace (dashboard, ops tables, finance, reports, staff, settings, audit logs) | Pending |
| Phase 10 | Full test suite (unit, integration, E2E, RLS security), SEO, performance, deployment readiness | Pending |

## Completed Foundation Checks (Baseline)

- Inspected all repository files, `package.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `supabase/config.jsonc`, and all 4 existing migrations.
- Confirmed baseline toolchain passes under Node `v22.23.4` (installed via Herd nvm): `eslint`, `tsc --noEmit`, `vitest run` (5/5 tests), `next build`.
- Identified and logged key baseline defects:
  1. `20261227032725_ty_empire_initial_schema.sql` and `20261227032817_ty_empire_initial_schema.sql` are empty files (retained untouched per migration policy).
  2. `customer_profiles_phone_check` regex in `20261227045000` uses `^\\+[1-9][0-9]{7,14}$` which matches a literal backslash in standard SQL strings (fixed in Phase 2 migration).
  3. `src/lib/supabase/database.types.ts` only types `user_roles`; full schema types must be maintained alongside migrations.
  4. `src/lib/client.ts` exists at `src/lib/client.ts` instead of `src/lib/supabase/client.ts` (will centralize at `src/lib/supabase/client.ts` and re-export from `src/lib/client.ts`).
  5. `src/app/globals.css` used an outdated rose/blush palette instead of the official TY Empire brand palette.
  6. Default shell `node` on PATH resolves to `/usr/local/bin/node` (v14.19.3) while Node 22.23.4 lives under Herd's nvm directory.

## Current Milestone Target

Deliver the complete, verified foundation milestone:
1. Architecture & living project docs (`docs/`).
2. Complete Phase 2 Commerce & Importation SQL migration (`supabase/migrations/20261227100000_ty_empire_phase2_commerce_schema.sql`) with strict RLS, private supplier/cost separation, atomic reservation and quotation acceptance RPCs, and initial non-fabricated category/settings seed (`supabase/seed.sql`).
3. Complete typed Supabase client utilities (`src/lib/supabase/client.ts`, `server.ts`, `database.types.ts`) and core backend services (formatting/kobo, auth/profiles, catalog, quotation calculator, Paystack signing/verification helpers, validation schemas).
4. Official brand design system (`globals.css`, typography with Playfair Display + Plus Jakarta Sans/Inter via `next/font/google`) and reusable UI primitives.
5. Polished storefront shell, homepage, `/shop`, `/product/[slug]`, `/import-for-me`, `/how-it-works`, `/about`, `/contact`, `/cart`, `/policies/*`, auth routes (`/login`, `/register`, `/forgot-password`), customer account shell (`/account/*`), and role-protected admin shell (`/admin/*`) connected to live Supabase queries with honest empty states when unseeded.
6. Passing `eslint`, `tsc --noEmit`, `vitest run`, and `next build` under Node 22.

## Known Missing External Credentials / Integrations

- `PAYSTACK_SECRET_KEY`, `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` (webhook & transaction verification structure implemented; live calls require keys).
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (transactional email service structure implemented; live delivery requires keys).
- `SUPABASE_SERVICE_ROLE_KEY` (server-only privileged ops such as Paystack webhook reconciliation and scheduled reservation expiry).
- Local Supabase DB stack (`supabase start`) has not been verified running yet; migrations are prepared cleanly for review and application.
