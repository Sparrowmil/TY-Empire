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
  "customerA" | "storeManager" | "sourcingOfficer" | "financeOfficer" | "customerSupport" | "superAdmin",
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

describeDb("local global supplier hub schema, RLS and snapshot integrity", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = `TyHub!${suffix}99`;
  let admin: SupabaseClient<Database>;
  let anon: SupabaseClient<Database>;
  const users = {} as TestUsers;
  let nigeriaMarketId = "";
  let categoryId = "";
  let fixtureProductId = "";
  let fixtureVariantId = "";
  const createdSourceIds: string[] = [];
  const createdRuleIds: string[] = [];
  const createdRateIds: string[] = [];
  const createdAlertIds: string[] = [];
  const createdCostIds: string[] = [];
  const createdHistoryIds: string[] = [];
  let fixtureOrderId = "";

  async function createRoleUser(key: keyof TestUsers, role: UserRole) {
    const email = `hub.${key}.${suffix}@ty-local.test`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { first_name: "Hub", last_name: key },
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
    await createRoleUser("storeManager", "store_manager");
    await createRoleUser("sourcingOfficer", "sourcing_officer");
    await createRoleUser("financeOfficer", "finance_officer");
    await createRoleUser("customerSupport", "customer_support");
    await createRoleUser("superAdmin", "super_admin");

    const { data: market } = await admin
      .from("markets")
      .select("id")
      .eq("code", "nigeria")
      .single();
    if (!market) throw new Error("Seeded Nigeria market missing");
    nigeriaMarketId = market.id;

    const { data: cat } = await admin
      .from("categories")
      .select("id")
      .eq("slug", "cosmetics")
      .single();
    if (!cat) throw new Error("Seeded cosmetics category missing");
    categoryId = cat.id;

    const { data: product, error: productErr } = await admin
      .from("products")
      .insert({
        category_id: categoryId,
        name: `TEST FIXTURE Hub Mapping ${suffix}`,
        slug: `test-fixture-hub-mapping-${suffix}`,
        product_type: "import_on_demand",
        status: "draft",
      })
      .select("id")
      .single();
    if (productErr || !product) throw productErr;
    fixtureProductId = product.id;

    const { data: variant, error: variantErr } = await admin
      .from("product_variants")
      .insert({
        product_id: fixtureProductId,
        sku: `TEST-HUB-VAR-${suffix.toUpperCase()}`,
        name: "30ml",
        unit_price_kobo: 0,
      })
      .select("id")
      .single();
    if (variantErr || !variant) throw variantErr;
    fixtureVariantId = variant.id;
  }, 30_000);

  afterAll(async () => {
    if (!RUN_LOCAL_DB) return;
    if (fixtureOrderId) {
      await admin.from("order_pricing_snapshots").delete().eq("order_id", fixtureOrderId);
      await admin.from("order_events").delete().eq("order_id", fixtureOrderId);
      await admin.from("orders").delete().eq("id", fixtureOrderId);
    }
    if (createdAlertIds.length) await admin.from("pricing_alerts").delete().in("id", createdAlertIds);
    if (createdCostIds.length) await admin.from("product_cost_calculations").delete().in("id", createdCostIds);
    if (createdHistoryIds.length) await admin.from("supplier_price_history").delete().in("id", createdHistoryIds);
    if (createdSourceIds.length) {
      await admin.from("supplier_variant_sources").delete().in("product_source_id", createdSourceIds);
      await admin.from("supplier_product_sources").delete().in("id", createdSourceIds);
    }
    if (createdRuleIds.length) await admin.from("pricing_rule_versions").delete().in("id", createdRuleIds);
    if (createdRateIds.length) await admin.from("market_exchange_rates").delete().in("id", createdRateIds);
    if (fixtureProductId) await admin.from("products").delete().eq("id", fixtureProductId);
    for (const u of Object.values(users)) {
      if (u?.id) await admin.auth.admin.deleteUser(u.id);
    }
  }, 30_000);

  it("persists provider capabilities as pending approval and hides them from customers and anon", async () => {
    const integrations = await users.sourcingOfficer.client
      .from("supplier_integrations")
      .select("provider_key, status, connection_health, documentation_url")
      .order("provider_key");
    expect(integrations.error).toBeNull();
    expect(integrations.data?.map((row) => row.provider_key)).toEqual([
      "1688",
      "alibaba",
      "pinduoduo",
    ]);
    for (const row of integrations.data ?? []) {
      expect(row.status).toBe("pending_approval");
      expect(row.connection_health).toBe("pending_approval");
    }

    const caps = await users.financeOfficer.client
      .from("supplier_capabilities")
      .select("provider_key, capability, status")
      .eq("provider_key", "1688");
    expect(caps.error).toBeNull();
    const capMap = new Map((caps.data ?? []).map((row) => [row.capability, row.status]));
    expect(capMap.get("search_products")).toBe("pending_approval");
    expect(capMap.get("cross_border_listing")).toBe("pending_approval");
    expect(capMap.get("manual_url_import")).toBe("available");

    const pdd = await users.financeOfficer.client
      .from("supplier_capabilities")
      .select("capability, status")
      .eq("provider_key", "pinduoduo");
    const pddMap = new Map((pdd.data ?? []).map((row) => [row.capability, row.status]));
    expect(pddMap.get("affiliate_product_discovery")).toBe("pending_approval");
    expect(pddMap.get("merchant_store_management")).toBe("restricted");
    expect(pddMap.get("search_products")).toBe("not_supported");
    expect(pddMap.get("sourcing_procurement")).toBe("not_supported");
    expect(pddMap.get("manual_url_import")).toBe("available");

    const alibaba = await users.financeOfficer.client
      .from("supplier_capabilities")
      .select("capability, status")
      .eq("provider_key", "alibaba");
    for (const row of alibaba.data ?? []) {
      if (row.capability !== "manual_url_import") {
        expect(row.status).toBe("not_supported");
      }
    }

    for (const client of [anon, users.customerA.client]) {
      const integrationsRead = await client.from("supplier_integrations").select("provider_key");
      expect(integrationsRead.data?.length ?? 0).toBe(0);
      const capsRead = await client.from("supplier_capabilities").select("provider_key");
      expect(capsRead.data?.length ?? 0).toBe(0);
    }

    await users.customerA.client
      .from("supplier_integrations")
      .update({ status: "connected" })
      .eq("provider_key", "1688");
    const afterWrite = await admin
      .from("supplier_integrations")
      .select("status")
      .eq("provider_key", "1688")
      .single();
    expect(afterWrite.data?.status).toBe("pending_approval");
  });

  it("prevents duplicate source products per marketplace/store and duplicate SKUs per source", async () => {
    const sourceIdentity = {
      provider_key: "1688",
      source_marketplace: "1688.com",
      supplier_store_identifier: `test-store-${suffix}`,
      supplier_store_name: "TEST FIXTURE Store",
      supplier_product_id: `test-product-${suffix}`,
      original_url: `https://detail.1688.com/offer/${suffix}.html`,
      original_name: "TEST FIXTURE Source Product",
      moq: 2,
      supplier_currency_code: "CNY",
      supplier_unit_price_minor: 2550,
      created_by: users.sourcingOfficer.id,
    };

    const first = await users.sourcingOfficer.client
      .from("supplier_product_sources")
      .insert(sourceIdentity)
      .select("id, staging_status, product_status, original_name")
      .single();
    expect(first.error).toBeNull();
    createdSourceIds.push(first.data!.id);
    expect(first.data?.staging_status).toBe("staged");
    expect(first.data?.product_status).toBe("draft");

    const duplicate = await users.sourcingOfficer.client
      .from("supplier_product_sources")
      .insert({ ...sourceIdentity, original_name: "TEST FIXTURE Duplicate Product Name" });
    expect(duplicate.error).not.toBeNull();
    expect(duplicate.error?.code).toBe("23505");

    // Same marketplace product id from a different supplier store is a different source record.
    const otherStore = await admin
      .from("supplier_product_sources")
      .insert({
        ...sourceIdentity,
        supplier_store_identifier: `test-store-other-${suffix}`,
        supplier_store_name: "TEST FIXTURE Other Store",
      })
      .select("id")
      .single();
    expect(otherStore.error).toBeNull();
    createdSourceIds.push(otherStore.data!.id);

    const customerInsert = await users.customerA.client
      .from("supplier_product_sources")
      .insert({ ...sourceIdentity, supplier_store_identifier: `test-store-customer-${suffix}` });
    expect(customerInsert.error).not.toBeNull();

    const variantSource = await users.storeManager.client
      .from("supplier_variant_sources")
      .insert({
        product_source_id: first.data!.id,
        supplier_sku: "TEST-SKU-A",
        supplier_variant_name: "30ml",
        supplier_price_minor: 2550,
        currency_code: "CNY",
        moq: 2,
        mapped_variant_id: fixtureVariantId,
      })
      .select("id, mapped_variant_id")
      .single();
    expect(variantSource.error).toBeNull();
    expect(variantSource.data?.mapped_variant_id).toBe(fixtureVariantId);

    const duplicateSku = await users.storeManager.client
      .from("supplier_variant_sources")
      .insert({
        product_source_id: first.data!.id,
        supplier_sku: "TEST-SKU-A",
        supplier_variant_name: "30ml Duplicate",
        supplier_price_minor: 2550,
        currency_code: "CNY",
        moq: 2,
      });
    expect(duplicateSku.error).not.toBeNull();
    expect(duplicateSku.error?.code).toBe("23505");

    const customerVariantInsert = await users.customerA.client
      .from("supplier_variant_sources")
      .insert({
        product_source_id: first.data!.id,
        supplier_sku: "TEST-SKU-CUSTOMER",
        supplier_variant_name: "30ml",
        supplier_price_minor: 2550,
        currency_code: "CNY",
        moq: 2,
      });
    expect(customerVariantInsert.error).not.toBeNull();

    const priceHistory = await users.sourcingOfficer.client
      .from("supplier_price_history")
      .insert({
        product_source_id: first.data!.id,
        supplier_sku: "TEST-SKU-A",
        unit_price_minor: 2550,
        currency_code: "CNY",
        moq: 2,
        is_available: true,
        source: "test_fixture_manual",
        changed: true,
      })
      .select("id")
      .single();
    expect(priceHistory.error).toBeNull();
    createdHistoryIds.push(priceHistory.data!.id);

    const tamperHistory = await users.sourcingOfficer.client
      .from("supplier_price_history")
      .update({ unit_price_minor: 1 })
      .eq("id", priceHistory.data!.id);
    expect(tamperHistory.error).not.toBeNull();
  });

  it("enforces single active pricing rule per scope and stores complete cost snapshots append-only", async () => {
    const ruleOne = await users.financeOfficer.client
      .from("pricing_rule_versions")
      .insert({
        name: "TEST FIXTURE Category Markup",
        scope: "category",
        scope_ref: categoryId,
        method: "percentage_markup",
        config: { basis_points: 4500 },
        margin_alert_threshold_basis_points: 2000,
        created_by: users.financeOfficer.id,
      })
      .select("id, version, is_active")
      .single();
    expect(ruleOne.error).toBeNull();
    createdRuleIds.push(ruleOne.data!.id);

    const duplicateActive = await users.financeOfficer.client
      .from("pricing_rule_versions")
      .insert({
        name: "TEST FIXTURE Duplicate Active",
        scope: "category",
        scope_ref: categoryId,
        method: "percentage_markup",
        config: { basis_points: 4000 },
      });
    expect(duplicateActive.error).not.toBeNull();

    const sourcingWrite = await users.sourcingOfficer.client
      .from("pricing_rule_versions")
      .insert({
        name: "TEST FIXTURE Unauthorized Rule",
        scope: "market",
        scope_ref: nigeriaMarketId,
        method: "percentage_markup",
        config: { basis_points: 3000 },
      });
    expect(sourcingWrite.error).not.toBeNull();
    expect(sourcingWrite.data ?? null).toBeNull();

    const deactivate = await users.financeOfficer.client
      .from("pricing_rule_versions")
      .update({ is_active: false })
      .eq("id", ruleOne.data!.id)
      .select("id");
    expect(deactivate.error).toBeNull();

    const ruleTwo = await users.financeOfficer.client
      .from("pricing_rule_versions")
      .insert({
        name: "TEST FIXTURE Category Margin",
        scope: "category",
        scope_ref: categoryId,
        method: "target_gross_margin",
        config: { basis_points: 3500 },
        created_by: users.financeOfficer.id,
      })
      .select("id, version")
      .single();
    expect(ruleTwo.error).toBeNull();
    createdRuleIds.push(ruleTwo.data!.id);
    expect(ruleTwo.data!.version).not.toBe(ruleOne.data!.version);

    const cost = await users.financeOfficer.client
      .from("product_cost_calculations")
      .insert({
        product_source_id: createdSourceIds[0],
        reporting_currency_code: "NGN",
        quantity: 2,
        supplier_unit_price_minor: 2550,
        supplier_currency_code: "CNY",
        supplier_fx_rate_to_reporting: "250",
        supplier_fx_source: "TEST FIXTURE rate",
        buffer_basis_points: 200,
        input_snapshot: { supplier_price_minor: "2550", rule_version: ruleTwo.data!.version },
        breakdown: { total: "test" },
        total_landed_cost_minor: 150000,
        pricing_rule_version_id: ruleTwo.data!.id,
        calculated_by: users.financeOfficer.id,
      })
      .select("id, cost_version, total_landed_cost_minor")
      .single();
    expect(cost.error).toBeNull();
    createdCostIds.push(cost.data!.id);
    expect(cost.data?.total_landed_cost_minor).toBe(150000);

    for (const client of [users.financeOfficer.client, users.sourcingOfficer.client]) {
      const tamper = await client
        .from("product_cost_calculations")
        .update({ total_landed_cost_minor: 1 })
        .eq("id", cost.data!.id);
      expect(tamper.error).not.toBeNull();
      const remove = await client
        .from("product_cost_calculations")
        .delete()
        .eq("id", cost.data!.id);
      expect(remove.error).not.toBeNull();
    }

    for (const client of [anon, users.customerA.client]) {
      expect((await client.from("product_cost_calculations").select("id")).data?.length ?? 0).toBe(0);
      expect((await client.from("pricing_rule_versions").select("id")).data?.length ?? 0).toBe(0);
      expect((await client.from("supplier_product_sources").select("id")).data?.length ?? 0).toBe(0);
      expect((await client.from("supplier_variant_sources").select("id")).data?.length ?? 0).toBe(0);
    }
  });

  it("validates exchange-rate records, restricts access, and lets finance flag margin alerts", async () => {
    const valid = await users.financeOfficer.client
      .from("market_exchange_rates")
      .insert({
        market_id: nigeriaMarketId,
        base_currency_code: "CNY",
        quote_currency_code: "NGN",
        raw_rate: "250.125",
        buffer_basis_points: 200,
        effective_rate: "255.1275",
        source: "TEST FIXTURE manual rate (not live data)",
        is_manual_override: true,
        created_by: users.financeOfficer.id,
      })
      .select("id, raw_rate, effective_rate")
      .single();
    expect(valid.error).toBeNull();
    createdRateIds.push(valid.data!.id);

    const badBuffer = await users.financeOfficer.client
      .from("market_exchange_rates")
      .insert({
        market_id: nigeriaMarketId,
        base_currency_code: "USD",
        quote_currency_code: "NGN",
        raw_rate: "1600",
        buffer_basis_points: 6000,
        effective_rate: "1600",
        source: "TEST FIXTURE invalid buffer",
      });
    expect(badBuffer.error).not.toBeNull();

    const zeroRate = await users.financeOfficer.client
      .from("market_exchange_rates")
      .insert({
        market_id: nigeriaMarketId,
        base_currency_code: "USD",
        quote_currency_code: "NGN",
        raw_rate: "0",
        effective_rate: "0",
        source: "TEST FIXTURE zero rate",
      });
    expect(zeroRate.error).not.toBeNull();

    const samePair = await users.financeOfficer.client
      .from("market_exchange_rates")
      .insert({
        market_id: nigeriaMarketId,
        base_currency_code: "NGN",
        quote_currency_code: "NGN",
        raw_rate: "1",
        effective_rate: "1",
        source: "TEST FIXTURE same pair",
      });
    expect(samePair.error).not.toBeNull();

    const sourcingWrite = await users.sourcingOfficer.client
      .from("market_exchange_rates")
      .insert({
        market_id: nigeriaMarketId,
        base_currency_code: "GBP",
        quote_currency_code: "NGN",
        raw_rate: "2000",
        effective_rate: "2000",
        source: "TEST FIXTURE unauthorized rate",
      });
    expect(sourcingWrite.error).not.toBeNull();

    expect((await users.financeOfficer.client.from("market_exchange_rates").select("id").eq("id", valid.data!.id)).data?.length).toBe(1);
    expect((await users.storeManager.client.from("market_exchange_rates").select("id").eq("id", valid.data!.id)).data?.length).toBe(1);
    for (const client of [anon, users.customerA.client, users.customerSupport.client]) {
      expect((await client.from("market_exchange_rates").select("id").eq("id", valid.data!.id)).data?.length ?? 0).toBe(0);
    }

    const alert = await users.financeOfficer.client
      .from("pricing_alerts")
      .insert({
        product_source_id: createdSourceIds[0],
        variant_id: fixtureVariantId,
        market_id: nigeriaMarketId,
        currency_code: "NGN",
        current_price_minor: 999285,
        estimated_landed_cost_minor: 1200000,
        estimated_price_minor: 999285,
        margin_basis_points: -2009,
        threshold_basis_points: 2000,
        reason: "TEST FIXTURE margin alert — approved price unchanged",
      })
      .select("id, status")
      .single();
    expect(alert.error).toBeNull();
    createdAlertIds.push(alert.data!.id);
    expect(alert.data?.status).toBe("open");

    const ack = await users.financeOfficer.client
      .from("pricing_alerts")
      .update({ status: "acknowledged", acknowledged_by: users.financeOfficer.id, acknowledged_at: new Date().toISOString() })
      .eq("id", alert.data!.id)
      .select("status")
      .single();
    expect(ack.error).toBeNull();
    expect(ack.data?.status).toBe("acknowledged");

    for (const client of [anon, users.customerA.client]) {
      expect((await client.from("pricing_alerts").select("id")).data?.length ?? 0).toBe(0);
    }
    await users.customerA.client
      .from("pricing_alerts")
      .update({ status: "dismissed" })
      .eq("id", alert.data!.id);
    const alertAfterCustomerWrite = await admin
      .from("pricing_alerts")
      .select("status")
      .eq("id", alert.data!.id)
      .single();
    expect(alertAfterCustomerWrite.data?.status).toBe("acknowledged");
  });

  it("preserves immutable order pricing snapshots privately and rejects duplicates or customer access", async () => {
    const order = await admin
      .from("orders")
      .insert({
        customer_id: users.customerA.id,
        order_type: "ready_stock",
        status: "pending_payment",
        payment_status: "unpaid",
        customer_email: users.customerA.email,
        market_id: nigeriaMarketId,
        currency_code: "NGN",
        delivery_address_snapshot: { city: "Lagos", state: "Lagos", country_code: "NG" },
        subtotal_kobo: 999285,
        discount_kobo: 0,
        shipping_kobo: 350000,
        tax_kobo: 0,
        total_kobo: 1349285,
        deposit_required_kobo: 0,
        amount_paid_kobo: 0,
      })
      .select("id")
      .single();
    if (order.error || !order.data) throw order.error ?? new Error("order fixture failed");
    fixtureOrderId = order.data.id;

    const fxSnapshot = {
      captured_at: new Date().toISOString(),
      market_code: "nigeria",
      display_currency_code: "NGN",
      note: "TEST FIXTURE snapshot — original order currency preserved",
    };
    const itemsSnapshot = [
      {
        product_id: fixtureProductId,
        variant_id: fixtureVariantId,
        product_name: "TEST FIXTURE Snapshot Item",
        variant_name: "30ml",
        quantity: 1,
        unit_price_minor: "999285",
        line_total_minor: "999285",
        currency_code: "NGN",
      },
    ];

    const snapshot = await admin
      .from("order_pricing_snapshots")
      .insert({
        order_id: fixtureOrderId,
        market_id: nigeriaMarketId,
        order_currency_code: "NGN",
        payment_currency_code: "NGN",
        payment_provider_code: "paystack",
        settlement_currency_code: null,
        exchange_rate: null,
        exchange_rate_source: null,
        fx_snapshot: fxSnapshot,
        items_snapshot: itemsSnapshot,
      })
      .select("id, order_currency_code, payment_currency_code, payment_provider_code")
      .single();
    expect(snapshot.error).toBeNull();

    const duplicate = await admin
      .from("order_pricing_snapshots")
      .insert({
        order_id: fixtureOrderId,
        market_id: nigeriaMarketId,
        order_currency_code: "NGN",
        payment_currency_code: "NGN",
        fx_snapshot: {},
        items_snapshot: [],
      });
    expect(duplicate.error).not.toBeNull();

    const customerInsert = await users.customerA.client
      .from("order_pricing_snapshots")
      .insert({
        order_id: fixtureOrderId,
        market_id: nigeriaMarketId,
        order_currency_code: "NGN",
        payment_currency_code: "NGN",
        fx_snapshot: {},
        items_snapshot: [],
      });
    expect(customerInsert.error).not.toBeNull();

    for (const client of [anon, users.customerA.client]) {
      const read = await client
        .from("order_pricing_snapshots")
        .select("id, fx_snapshot, items_snapshot")
        .eq("order_id", fixtureOrderId);
      expect(read.data?.length ?? 0).toBe(0);
    }

    for (const key of ["financeOfficer", "customerSupport", "storeManager", "sourcingOfficer", "superAdmin"] as const) {
      const read = await users[key].client
        .from("order_pricing_snapshots")
        .select("id, order_currency_code, payment_provider_code, fx_snapshot, items_snapshot")
        .eq("order_id", fixtureOrderId)
        .single();
      expect(read.error, `${key} should read order pricing snapshot`).toBeNull();
      expect(read.data?.order_currency_code).toBe("NGN");
      expect(read.data?.payment_provider_code).toBe("paystack");
      expect(read.data?.fx_snapshot).toEqual(fxSnapshot);
      expect(read.data?.items_snapshot).toEqual(itemsSnapshot);
    }

    const updateSnapshot = await admin
      .from("order_pricing_snapshots")
      .update({ order_currency_code: "USD" })
      .eq("order_id", fixtureOrderId);
    expect(updateSnapshot.error).not.toBeNull();
    const stillNgn = await admin
      .from("order_pricing_snapshots")
      .select("order_currency_code")
      .eq("order_id", fixtureOrderId)
      .single();
    expect(stillNgn.data?.order_currency_code).toBe("NGN");
  });
});
