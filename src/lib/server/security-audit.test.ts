import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { calculateQuotation } from "./services/quotation";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

function readAllMigrations(): string {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  return files
    .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8"))
    .join("\n\n");
}

describe("Phase 1 security audit assertions", () => {
  it("never exposes supplier cost, exchange rate, or profit margin in customerBreakdown", () => {
    const result = calculateQuotation({
      supplierCostMinor: BigInt(12_500),
      exchangeRateToNgn: "1625.75",
      shippingKobo: BigInt(1_500_000),
      insuranceKobo: BigInt(250_000),
      dutiesTaxesKobo: BigInt(900_000),
      handlingFeeKobo: BigInt(300_000),
      serviceChargeKobo: BigInt(1_000_000),
      localDeliveryKobo: BigInt(400_000),
      depositBasisPoints: 5000,
    });

    const keys = Object.keys(result.customerBreakdown);
    for (const forbidden of [
      "supplierCostMinor",
      "supplierCostNgnKobo",
      "exchangeRateToNgn",
      "supplier",
      "margin",
      "internalMarginKobo",
    ]) {
      expect(keys).not.toContain(forbidden);
    }

    // Deposit + balance must always equal total exactly (integer kobo)
    expect(
      result.customerBreakdown.depositRequiredKobo +
        result.customerBreakdown.balanceOnDeliveryKobo,
    ).toBe(result.customerBreakdown.totalKobo);
  });

  it("enables RLS on every table created across all migrations", () => {
    const sql = readAllMigrations();
    const createdTables = [...sql.matchAll(/CREATE TABLE public\.([a-z0-9_]+)/g)].map(
      (m) => m[1],
    );
    const rlsTables = new Set(
      [...sql.matchAll(/ALTER TABLE public\.([a-z0-9_]+) ENABLE ROW LEVEL SECURITY/g)].map(
        (m) => m[1],
      ),
    );

    expect(createdTables.length).toBeGreaterThan(25);
    for (const table of createdTables) {
      expect(rlsTables.has(table), `Missing RLS on public.${table}`).toBe(true);
    }
  });

  it("contains zero destructive table/data statements", () => {
    const sql = readAllMigrations();
    expect(sql).not.toMatch(/DROP TABLE/i);
    expect(sql).not.toMatch(/TRUNCATE\s+/i);
    expect(sql).not.toMatch(/DELETE FROM\s+public\./i);
  });

  it("isolates suppliers and internal quotation costs strictly from anon and customers", () => {
    const sql = readAllMigrations();
    for (const confidentialTable of [
      "suppliers",
      "supplier_products",
      "quotation_internal_costs",
    ]) {
      expect(sql).not.toMatch(
        new RegExp(`ON public\\.${confidentialTable}[\\s\\S]{0,120}TO anon`),
      );
      expect(sql).not.toMatch(
        new RegExp(`ON public\\.${confidentialTable}[\\s\\S]{0,200}customer_id\\s*=\\s*auth\\.uid`),
      );
    }
  });

  it("hardens privileged functions with SET search_path = '' and protects orders & audit_logs", () => {
    const hardening = fs.readFileSync(
      path.join(
        MIGRATIONS_DIR,
        "20261227103000_ty_empire_phase1_security_hardening.sql",
      ),
      "utf8",
    );

    expect(hardening).toContain("COALESCE(current_setting('role', true), '')");
    expect(hardening).toContain("GRANT UPDATE (is_read, read_at) ON TABLE public.notifications TO authenticated");
    expect(hardening).toContain("CREATE TRIGGER orders_protect_privileged");
    expect(hardening).toContain("CREATE TRIGGER inventory_movements_block_import_reservations");
    expect(hardening).toContain("CREATE TRIGGER audit_logs_immutable");
    expect(hardening).toContain("orders_total_matches_components");
    expect(hardening).toContain("quotations_total_matches_components");
    expect(hardening).toContain("GRANT EXECUTE ON FUNCTION public.record_verified_payment");
    expect(hardening).toContain("TO service_role");
  });

  it("ensures every client component never imports server-only admin/secret modules", () => {
    const srcRoot = path.resolve(process.cwd(), "src");

    function walk(dir: string): string[] {
      return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walk(full) : [full];
      });
    }

    const clientFiles = walk(srcRoot).filter((file) => {
      if (!file.endsWith(".ts") && !file.endsWith(".tsx")) return false;
      const content = fs.readFileSync(file, "utf8");
      return content.startsWith('"use client"') || content.startsWith("'use client'");
    });

    expect(clientFiles.length).toBeGreaterThan(0);
    for (const file of clientFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content, `Client file ${file} imports admin client`).not.toContain(
        "@/lib/supabase/admin",
      );
      expect(content, `Client file ${file} references secret env`).not.toMatch(
        /SERVICE_ROLE|PAYSTACK_SECRET|RESEND_API_KEY/,
      );
      expect(content, `Client file ${file} references confidential table`).not.toMatch(
        /quotation_internal_costs|supplier_products|"suppliers"/,
      );
    }
  });
});
