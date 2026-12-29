import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database, UserRole } from "../../src/lib/supabase/database.types";

const SUPABASE_URL = process.env.LOCAL_SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON_KEY = process.env.LOCAL_SUPABASE_ANON_KEY ?? "";
const SERVICE_ROLE_KEY = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY ?? "";
const RUN_LOCAL_DB =
  process.env.RUN_LOCAL_DB_TESTS === "1" &&
  Boolean(ANON_KEY) &&
  Boolean(SERVICE_ROLE_KEY);

const describeDb = RUN_LOCAL_DB ? describe : describe.skip;

type TestUsers = Record<
  | "customerA"
  | "customerB"
  | "storeManager"
  | "sourcingOfficer"
  | "financeOfficer"
  | "customerSupport"
  | "superAdmin",
  { id: string; email: string; client: SupabaseClient<Database> }
>;

function makeScopedClient(accessToken?: string) {
  return createClient<Database>(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: accessToken
      ? { headers: { Authorization: `Bearer ${accessToken}` } }
      : undefined,
  });
}

describeDb("local PostgreSQL RLS, RBAC, and transactional integrity", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = `TyAudit!${suffix}99`;
  let admin: SupabaseClient<Database>;
  let anon: SupabaseClient<Database>;
  const users = {} as TestUsers;

  let categoryId = "";
  let readyProductId = "";
  let readyVariantId = "";
  let importProductId = "";
  let importVariantId = "";
  let orderAId = "";
  let paymentA1Id = "";
  let paymentA2Id = "";
  let paymentA1Ref = "";
  let paymentA2Ref = "";
  let supplierId = "";
  let sourcingReqAId = "";
  let quoteValidId = "";
  let quoteExpiredId = "";
  let notificationAId = "";

  async function createRoleUser(key: keyof TestUsers, role: UserRole) {
    const email = `audit.${key}.${suffix}@ty-local.test`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { first_name: "Audit", last_name: key },
    });
    if (error || !data.user) throw error ?? new Error(`Failed creating ${key}`);

    const { error: roleErr } = await admin
      .from("user_roles")
      .update({ role, is_active: true })
      .eq("user_id", data.user.id);
    if (roleErr) throw roleErr;

    const temp = makeScopedClient();
    const { data: sessionData, error: signErr } = await temp.auth.signInWithPassword({
      email,
      password,
    });
    if (signErr || !sessionData.session) {
      throw signErr ?? new Error(`Failed signing in ${key}`);
    }

    users[key] = {
      id: data.user.id,
      email,
      client: makeScopedClient(sessionData.session.access_token),
    };
  }

  beforeAll(async () => {
    admin = createClient<Database>(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    anon = makeScopedClient();

    await createRoleUser("customerA", "customer");
    await createRoleUser("customerB", "customer");
    await createRoleUser("storeManager", "store_manager");
    await createRoleUser("sourcingOfficer", "sourcing_officer");
    await createRoleUser("financeOfficer", "finance_officer");
    await createRoleUser("customerSupport", "customer_support");
    await createRoleUser("superAdmin", "super_admin");

    const { data: cat } = await admin
      .from("categories")
      .select("id")
      .eq("slug", "cosmetics")
      .single();
    if (!cat) throw new Error("Seeded cosmetics category missing");
    categoryId = cat.id;

    // Ready-stock product + variant (stock = 5)
    const { data: rp, error: rpErr } = await admin
      .from("products")
      .insert({
        category_id: categoryId,
        name: `Audit Ready Serum ${suffix}`,
        slug: `audit-ready-serum-${suffix}`,
        product_type: "ready_stock",
        status: "active",
      })
      .select("id")
      .single();
    if (rpErr || !rp) throw rpErr;
    readyProductId = rp.id;

    const { data: rv, error: rvErr } = await admin
      .from("product_variants")
      .insert({
        product_id: readyProductId,
        sku: `AUD-RDY-${suffix.toUpperCase()}`,
        name: "30ml",
        unit_price_kobo: 5000000, // ₦50,000
      })
      .select("id")
      .single();
    if (rvErr || !rv) throw rvErr;
    readyVariantId = rv.id;

    const { error: stockErr } = await admin.from("inventory_movements").insert({
      variant_id: readyVariantId,
      movement_type: "receipt",
      quantity_delta: 5,
      reserved_delta: 0,
      note: "Initial audit stock",
    });
    if (stockErr) throw stockErr;

    // Import-on-demand product + variant
    const { data: ip, error: ipErr } = await admin
      .from("products")
      .insert({
        category_id: categoryId,
        name: `Audit Import Bag ${suffix}`,
        slug: `audit-import-bag-${suffix}`,
        product_type: "import_on_demand",
        status: "active",
      })
      .select("id")
      .single();
    if (ipErr || !ip) throw ipErr;
    importProductId = ip.id;

    const { data: iv, error: ivErr } = await admin
      .from("product_variants")
      .insert({
        product_id: importProductId,
        sku: `AUD-IMP-${suffix.toUpperCase()}`,
        name: "Black",
        unit_price_kobo: 12000000,
      })
      .select("id")
      .single();
    if (ivErr || !iv) throw ivErr;
    importVariantId = iv.id;

    // Confidential supplier
    const { data: sup, error: supErr } = await admin
      .from("suppliers")
      .insert({
        name: `Secret Supplier ${suffix}`,
        country_code: "GB",
        currency_code: "GBP",
        internal_notes: "CONFIDENTIAL MARGIN DATA",
      })
      .select("id")
      .single();
    if (supErr || !sup) throw supErr;
    supplierId = sup.id;

    // Customer A notification
    const { data: notif, error: nErr } = await admin
      .from("notifications")
      .insert({
        user_id: users.customerA.id,
        type: "order_update",
        title: "Original Title",
        body: "Original Body",
      })
      .select("id")
      .single();
    if (nErr || !notif) throw nErr;
    notificationAId = notif.id;

    // Customer A address
    await admin.from("addresses").insert({
      user_id: users.customerA.id,
      recipient_name: "Customer A",
      phone: "+2348012345678",
      street_line_1: "12 Victoria Island Road",
      city: "Lagos",
      state: "Lagos",
      is_default: true,
    });

    // Customer A order (₦100,000 total, ₦50,000 deposit required)
    const { data: ord, error: oErr } = await admin
      .from("orders")
      .insert({
        customer_id: users.customerA.id,
        order_type: "import_on_demand",
        status: "pending_payment",
        payment_status: "unpaid",
        customer_email: users.customerA.email,
        delivery_address_snapshot: { city: "Lagos", state: "Lagos" },
        subtotal_kobo: 9500000,
        discount_kobo: 0,
        shipping_kobo: 500000,
        tax_kobo: 0,
        total_kobo: 10000000,
        deposit_required_kobo: 5000000,
        amount_paid_kobo: 0,
      })
      .select("id")
      .single();
    if (oErr || !ord) throw oErr;
    orderAId = ord.id;

    paymentA1Ref = `AUD-DEP-${suffix}`;
    paymentA2Ref = `AUD-BAL-${suffix}`;

    const { data: p1, error: p1Err } = await admin
      .from("payments")
      .insert({
        payment_reference: paymentA1Ref,
        provider: "paystack",
        customer_id: users.customerA.id,
        order_id: orderAId,
        payment_type: "deposit",
        amount_kobo: 5000000,
        status: "pending",
      })
      .select("id")
      .single();
    if (p1Err || !p1) throw p1Err;
    paymentA1Id = p1.id;

    const { data: p2, error: p2Err } = await admin
      .from("payments")
      .insert({
        payment_reference: paymentA2Ref,
        provider: "paystack",
        customer_id: users.customerA.id,
        order_id: orderAId,
        payment_type: "balance",
        amount_kobo: 5000000,
        status: "pending",
      })
      .select("id")
      .single();
    if (p2Err || !p2) throw p2Err;
    paymentA2Id = p2.id;

    // Customer A sourcing request + quotations (valid + expired) + confidential cost
    const { data: sr, error: srErr } = await admin
      .from("sourcing_requests")
      .insert({
        customer_id: users.customerA.id,
        product_name: `Audit Perfume ${suffix}`,
        description: "Rare EDP 100ml sourcing request",
        quantity: 1,
        status: "quotation_ready",
      })
      .select("id")
      .single();
    if (srErr || !sr) throw srErr;
    sourcingReqAId = sr.id;

    const { data: qValid, error: qvErr } = await admin
      .from("quotations")
      .insert({
        sourcing_request_id: sourcingReqAId,
        customer_id: users.customerA.id,
        version: 1,
        status: "sent",
        subtotal_kobo: 8000000,
        shipping_kobo: 1500000,
        insurance_kobo: 200000,
        duties_taxes_kobo: 0,
        handling_fee_kobo: 0,
        service_charge_kobo: 0,
        local_delivery_kobo: 300000,
        total_kobo: 10000000,
        deposit_basis_points: 5000,
        deposit_required_kobo: 5000000,
        valid_until: new Date(Date.now() + 3600_000).toISOString(),
      })
      .select("id")
      .single();
    if (qvErr || !qValid) throw qvErr;
    quoteValidId = qValid.id;

    await admin.from("quotation_internal_costs").insert({
      quotation_id: quoteValidId,
      supplier_id: supplierId,
      foreign_currency_code: "GBP",
      supplier_cost_minor: 4000,
      exchange_rate_to_ngn: 2000,
      supplier_cost_ngn_kobo: 8000000,
      internal_margin_kobo: 1200000,
      internal_notes: "STRICTLY PRIVATE MARGIN",
    });

    const { data: qExp, error: qeErr } = await admin
      .from("quotations")
      .insert({
        sourcing_request_id: sourcingReqAId,
        customer_id: users.customerA.id,
        version: 2,
        status: "sent",
        subtotal_kobo: 8000000,
        shipping_kobo: 1000000,
        insurance_kobo: 0,
        duties_taxes_kobo: 0,
        handling_fee_kobo: 0,
        service_charge_kobo: 0,
        local_delivery_kobo: 0,
        total_kobo: 9000000,
        deposit_basis_points: 5000,
        deposit_required_kobo: 4500000,
        valid_until: new Date(Date.now() - 3600_000).toISOString(),
      })
      .select("id")
      .single();
    if (qeErr || !qExp) throw qeErr;
    quoteExpiredId = qExp.id;
  }, 30_000);

  afterAll(async () => {
    if (!RUN_LOCAL_DB) return;
    // Cleanup in FK-safe order
    if (orderAId) {
      await admin.from("payment_allocations").delete().eq("order_id", orderAId);
      await admin.from("payments").delete().in("id", [paymentA1Id, paymentA2Id]);
      await admin.from("order_events").delete().eq("order_id", orderAId);
      await admin.from("orders").delete().eq("id", orderAId);
    }
    if (quoteValidId) {
      await admin.from("quotation_internal_costs").delete().eq("quotation_id", quoteValidId);
      await admin.from("quotations").delete().in("id", [quoteValidId, quoteExpiredId]);
    }
    if (sourcingReqAId) {
      await admin.from("sourcing_requests").delete().eq("id", sourcingReqAId);
    }
    if (supplierId) {
      await admin.from("suppliers").delete().eq("id", supplierId);
    }
    if (readyVariantId || importVariantId) {
      await admin
        .from("inventory_reservations")
        .delete()
        .in("variant_id", [readyVariantId, importVariantId].filter(Boolean));
      await admin
        .from("inventory_movements")
        .delete()
        .in("variant_id", [readyVariantId, importVariantId].filter(Boolean));
    }
    if (readyProductId || importProductId) {
      await admin
        .from("products")
        .delete()
        .in("id", [readyProductId, importProductId].filter(Boolean));
    }
    for (const u of Object.values(users)) {
      if (u?.id) await admin.auth.admin.deleteUser(u.id);
    }
  });

  // -------------------------------------------------------------------------
  // 1. MULTI-ROLE RLS & DATA ISOLATION
  // -------------------------------------------------------------------------

  it("blocks anon from reading private business data while exposing active catalogue", async () => {
    const pubProducts = await anon.from("products").select("id").eq("id", readyProductId);
    expect(pubProducts.data?.length).toBe(1);

    const pubSettings = await anon.from("business_settings").select("key").eq("is_public", false);
    expect(pubSettings.data?.length ?? 0).toBe(0);

    for (const table of [
      "suppliers",
      "supplier_products",
      "quotation_internal_costs",
      "orders",
      "payments",
      "customer_profiles",
      "inventory",
      "audit_logs",
    ] as const) {
      const res = await anon.from(table).select("*");
      expect(res.data?.length ?? 0, `anon must not read ${table}`).toBe(0);
    }
  });

  it("isolates Customer B completely from Customer A's records", async () => {
    const prof = await users.customerB.client
      .from("customer_profiles")
      .select("id")
      .eq("id", users.customerA.id);
    expect(prof.data?.length ?? 0).toBe(0);

    const ord = await users.customerB.client
      .from("orders")
      .select("id")
      .eq("id", orderAId);
    expect(ord.data?.length ?? 0).toBe(0);

    const pay = await users.customerB.client
      .from("payments")
      .select("id")
      .eq("id", paymentA1Id);
    expect(pay.data?.length ?? 0).toBe(0);

    const sr = await users.customerB.client
      .from("sourcing_requests")
      .select("id")
      .eq("id", sourcingReqAId);
    expect(sr.data?.length ?? 0).toBe(0);

    const q = await users.customerB.client
      .from("quotations")
      .select("id")
      .eq("id", quoteValidId);
    expect(q.data?.length ?? 0).toBe(0);

    const notif = await users.customerB.client
      .from("notifications")
      .select("id")
      .eq("id", notificationAId);
    expect(notif.data?.length ?? 0).toBe(0);

    const addr = await users.customerB.client
      .from("addresses")
      .select("id")
      .eq("user_id", users.customerA.id);
    expect(addr.data?.length ?? 0).toBe(0);
  });

  it("blocks customers from confidential supplier/cost tables, inventory, roles, and privileged columns", async () => {
    for (const table of [
      "suppliers",
      "supplier_products",
      "quotation_internal_costs",
      "inventory",
      "webhook_events",
      "audit_logs",
    ] as const) {
      const res = await users.customerA.client.from(table).select("*");
      expect(res.data?.length ?? 0, `customerA must not read ${table}`).toBe(0);
    }

    // Cannot self-promote to super_admin
    const escalate = await users.customerA.client
      .from("user_roles")
      .update({ role: "super_admin" })
      .eq("user_id", users.customerA.id);
    expect(escalate.error || (await admin.from("user_roles").select("role").eq("user_id", users.customerA.id).single()).data?.role).toBe("customer");

    // Cannot modify account_status or email on own profile
    const statusTamper = await users.customerA.client
      .from("customer_profiles")
      .update({ account_status: "suspended" })
      .eq("id", users.customerA.id);
    expect(statusTamper.error).not.toBeNull();

    const emailTamper = await users.customerA.client
      .from("customer_profiles")
      .update({ email: "spoofed@example.com" })
      .eq("id", users.customerA.id);
    expect(emailTamper.error).not.toBeNull();

    // Can only update is_read on own notification, NOT title/body
    const notifTamper = await users.customerA.client
      .from("notifications")
      .update({ title: "HACKED" })
      .eq("id", notificationAId);
    expect(notifTamper.error).not.toBeNull();

    const notifRead = await users.customerA.client
      .from("notifications")
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq("id", notificationAId);
    expect(notifRead.error).toBeNull();
  });

  it("enforces fine-grained staff permissions per role", async () => {
    // Store manager: can read inventory, CANNOT read suppliers or internal costs, CANNOT mutate order financials
    expect((await users.storeManager.client.from("inventory").select("variant_id").eq("variant_id", readyVariantId)).data?.length).toBe(1);
    expect((await users.storeManager.client.from("suppliers").select("id").eq("id", supplierId)).data?.length ?? 0).toBe(0);
    expect((await users.storeManager.client.from("quotation_internal_costs").select("quotation_id").eq("quotation_id", quoteValidId)).data?.length ?? 0).toBe(0);
    expect((await users.storeManager.client.from("orders").update({ total_kobo: 1 }).eq("id", orderAId)).error).not.toBeNull();
    expect((await users.storeManager.client.from("orders").update({ payment_status: "paid" }).eq("id", orderAId)).error).not.toBeNull();

    // Sourcing officer: CAN read suppliers & internal costs, CANNOT read payments or audit logs
    expect((await users.sourcingOfficer.client.from("suppliers").select("id").eq("id", supplierId)).data?.length).toBe(1);
    expect((await users.sourcingOfficer.client.from("quotation_internal_costs").select("quotation_id").eq("quotation_id", quoteValidId)).data?.length).toBe(1);
    expect((await users.sourcingOfficer.client.from("payments").select("id").eq("id", paymentA1Id)).data?.length ?? 0).toBe(0);
    expect((await users.sourcingOfficer.client.from("audit_logs").select("id")).data?.length ?? 0).toBe(0);

    // Finance officer: CAN read payments & suppliers & internal costs, CANNOT write suppliers
    expect((await users.financeOfficer.client.from("payments").select("id").eq("id", paymentA1Id)).data?.length).toBe(1);
    expect((await users.financeOfficer.client.from("quotation_internal_costs").select("quotation_id").eq("quotation_id", quoteValidId)).data?.length).toBe(1);
    const finSupWrite = await users.financeOfficer.client
      .from("suppliers")
      .insert({ name: "Unauthorized Supplier", country_code: "US" });
    expect(finSupWrite.error).not.toBeNull();

    // Customer support: CAN read orders/sourcing, CANNOT read suppliers/internal costs/audit_logs
    expect((await users.customerSupport.client.from("orders").select("id").eq("id", orderAId)).data?.length).toBe(1);
    expect((await users.customerSupport.client.from("suppliers").select("id").eq("id", supplierId)).data?.length ?? 0).toBe(0);
    expect((await users.customerSupport.client.from("quotation_internal_costs").select("quotation_id").eq("quotation_id", quoteValidId)).data?.length ?? 0).toBe(0);
    expect((await users.customerSupport.client.from("audit_logs").select("id")).data?.length ?? 0).toBe(0);

    // Customers cannot invoke service_role RPCs
    const custReserve = await users.customerA.client.rpc("reserve_inventory_item", {
      p_variant_id: readyVariantId,
      p_quantity: 1,
      p_reference_type: "order",
      p_reference_id: crypto.randomUUID(),
    });
    expect(custReserve.error).not.toBeNull();

    const custPay = await users.customerA.client.rpc("record_verified_payment", {
      p_reference: paymentA1Ref,
      p_provider_transaction_id: "fake",
      p_amount_kobo: 5000000,
      p_currency_code: "NGN",
    });
    expect(custPay.error).not.toBeNull();
  });

  // -------------------------------------------------------------------------
  // 2. INVENTORY CONCURRENCY, IDEMPOTENCY & IMPORT REJECTION
  // -------------------------------------------------------------------------

  it("handles 10 concurrent reservations against stock=5 without overselling", async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        admin.rpc("reserve_inventory_item", {
          p_variant_id: readyVariantId,
          p_quantity: 1,
          p_reference_type: "audit_concurrency",
          p_reference_id: crypto.randomUUID(),
          p_ttl_minutes: 30,
        }),
      ),
    );

    const successes = attempts.filter(
      (a) => a.status === "fulfilled" && !a.value.error,
    );
    const failures = attempts.filter(
      (a) => a.status === "rejected" || Boolean(a.value.error),
    );

    expect(successes.length).toBe(5);
    expect(failures.length).toBe(5);

    const { data: inv } = await admin
      .from("inventory")
      .select("quantity_on_hand, reserved_quantity, available_quantity")
      .eq("variant_id", readyVariantId)
      .single();
    expect(inv?.quantity_on_hand).toBe(5);
    expect(inv?.reserved_quantity).toBe(5);
    expect(inv?.available_quantity).toBe(0);
  });

  it("deduplicates duplicate reservations and rejects import-only reservations", async () => {
    const refId = crypto.randomUUID();
    // Free up 1 slot first by expiring one existing reservation
    const { data: oneRes } = await admin
      .from("inventory_reservations")
      .select("id")
      .eq("variant_id", readyVariantId)
      .eq("status", "active")
      .limit(1)
      .single();

    await admin
      .from("inventory_reservations")
      .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", oneRes!.id);

    const released = await admin.rpc("release_expired_reservations");
    expect(released.data).toBeGreaterThanOrEqual(1);

    const first = await admin.rpc("reserve_inventory_item", {
      p_variant_id: readyVariantId,
      p_quantity: 1,
      p_reference_type: "audit_dup",
      p_reference_id: refId,
    });
    const second = await admin.rpc("reserve_inventory_item", {
      p_variant_id: readyVariantId,
      p_quantity: 1,
      p_reference_type: "audit_dup",
      p_reference_id: refId,
    });
    expect(first.error).toBeNull();
    expect(second.data).toBe(first.data);

    // Import-only blocked via RPC AND direct movement insert
    const impRpc = await admin.rpc("reserve_inventory_item", {
      p_variant_id: importVariantId,
      p_quantity: 1,
      p_reference_type: "audit_import",
      p_reference_id: crypto.randomUUID(),
    });
    expect(impRpc.error).not.toBeNull();

    const impDirect = await users.storeManager.client
      .from("inventory_movements")
      .insert({
        variant_id: importVariantId,
        movement_type: "reservation",
        quantity_delta: 0,
        reserved_delta: 1,
        created_by: users.storeManager.id,
      });
    expect(impDirect.error).not.toBeNull();
  });

  // -------------------------------------------------------------------------
  // 3. CONCURRENT PAYMENTS, DUPLICATES, MISMATCH & STATUS PRESERVATION
  // -------------------------------------------------------------------------

  it("rejects mismatched payment amount and broken order arithmetic", async () => {
    const mismatch = await admin.rpc("record_verified_payment", {
      p_reference: paymentA1Ref,
      p_provider_transaction_id: `tx-bad-${suffix}`,
      p_amount_kobo: 999,
      p_currency_code: "NGN",
    });
    expect(mismatch.error).not.toBeNull();

    const badOrder = await admin.from("orders").insert({
      customer_id: users.customerA.id,
      customer_email: users.customerA.email,
      delivery_address_snapshot: { city: "Lagos" },
      subtotal_kobo: 500000,
      discount_kobo: 0,
      shipping_kobo: 100000,
      tax_kobo: 0,
      total_kobo: 999999, // wrong!
      deposit_required_kobo: 0,
    });
    expect(badOrder.error).not.toBeNull();
  });

  it("processes concurrent deposit + balance payments accurately and rejects duplicates", async () => {
    const [depRes, balRes] = await Promise.all([
      admin.rpc("record_verified_payment", {
        p_reference: paymentA1Ref,
        p_provider_transaction_id: `tx-dep-${suffix}`,
        p_amount_kobo: 5000000,
        p_currency_code: "NGN",
        p_channel: "card",
      }),
      admin.rpc("record_verified_payment", {
        p_reference: paymentA2Ref,
        p_provider_transaction_id: `tx-bal-${suffix}`,
        p_amount_kobo: 5000000,
        p_currency_code: "NGN",
        p_channel: "bank_transfer",
      }),
    ]);

    expect(depRes.error).toBeNull();
    expect(balRes.error).toBeNull();

    const { data: ord } = await admin
      .from("orders")
      .select("amount_paid_kobo, outstanding_balance_kobo, payment_status, status")
      .eq("id", orderAId)
      .single();

    expect(ord?.amount_paid_kobo).toBe(10000000);
    expect(ord?.outstanding_balance_kobo).toBe(0);
    expect(ord?.payment_status).toBe("paid");
    expect(ord?.status).toBe("confirmed");

    // Duplicate replay returns duplicate_payment without doubling amount_paid_kobo
    const dup = await admin.rpc("record_verified_payment", {
      p_reference: paymentA1Ref,
      p_provider_transaction_id: `tx-dep-${suffix}`,
      p_amount_kobo: 5000000,
      p_currency_code: "NGN",
    });
    expect((dup.data as { result?: string })?.result).toBe("duplicate_payment");

    const { data: ordAfterDup } = await admin
      .from("orders")
      .select("amount_paid_kobo")
      .eq("id", orderAId)
      .single();
    expect(ordAfterDup?.amount_paid_kobo).toBe(10000000);
  });

  // -------------------------------------------------------------------------
  // 4. QUOTATION ACCEPTANCE, EXPIRY & AUDIT LOG IMMUTABILITY
  // -------------------------------------------------------------------------

  it("enforces quotation ownership, expiry, single acceptance, and true event history", async () => {
    // Customer B cannot accept Customer A's quotation
    const wrongCust = await users.customerB.client.rpc("accept_quotation_atomic", {
      p_quotation_id: quoteValidId,
    });
    expect(wrongCust.error).not.toBeNull();

    // Expired quotation is not accepted and its expiry state is persisted
    const expired = await users.customerA.client.rpc("accept_quotation_atomic", {
      p_quotation_id: quoteExpiredId,
    });
    expect(expired.error).toBeNull();
    expect(expired.data?.status).toBe("expired");
    const { data: expRow } = await admin
      .from("quotations")
      .select("status")
      .eq("id", quoteExpiredId)
      .single();
    expect(expRow?.status).toBe("expired");

    // Customer A accepts valid quotation
    const accepted = await users.customerA.client.rpc("accept_quotation_atomic", {
      p_quotation_id: quoteValidId,
    });
    expect(accepted.error).toBeNull();
    expect(accepted.data?.status).toBe("accepted");

    // Duplicate acceptance rejected
    const dupAccept = await users.customerA.client.rpc("accept_quotation_atomic", {
      p_quotation_id: quoteValidId,
    });
    expect(dupAccept.error).not.toBeNull();

    // Verify true from_status ('quotation_ready') logged
    const { data: ev } = await admin
      .from("sourcing_request_events")
      .select("from_status, to_status")
      .eq("sourcing_request_id", sourcingReqAId)
      .single();
    expect(ev?.from_status).toBe("quotation_ready");
    expect(ev?.to_status).toBe("accepted");
  });

  it("blocks mutation and deletion of audit_logs even by super_admin and service_role", async () => {
    const { data: logRow, error: insErr } = await admin
      .from("audit_logs")
      .insert({
        actor_id: users.superAdmin.id,
        actor_role: "super_admin",
        action: "audit_test_immutable",
        entity_type: "system",
      })
      .select("id")
      .single();
    expect(insErr).toBeNull();

    const upd = await admin
      .from("audit_logs")
      .update({ action: "tampered" })
      .eq("id", logRow!.id);
    expect(upd.error).not.toBeNull();

    const del = await admin.from("audit_logs").delete().eq("id", logRow!.id);
    expect(del.error).not.toBeNull();
  });
});
