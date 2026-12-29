export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole =
  | "super_admin"
  | "store_manager"
  | "sourcing_officer"
  | "finance_officer"
  | "customer_support"
  | "customer";

export type AccountStatus = "active" | "suspended" | "deactivated";
export type ProductStatus = "draft" | "active" | "archived";
export type ProductType = "ready_stock" | "import_on_demand";
export type AttributeDisplayType = "text" | "swatch" | "select";
export type CartStatus = "active" | "converted" | "abandoned";
export type ReservationStatus = "active" | "consumed" | "released" | "expired";
export type InventoryMovementType =
  | "receipt"
  | "sale"
  | "reservation"
  | "release"
  | "adjustment"
  | "return"
  | "damage"
  | "transfer";
export type SourcingRequestStatus =
  | "submitted"
  | "under_review"
  | "researching"
  | "quotation_ready"
  | "awaiting_customer"
  | "accepted"
  | "rejected"
  | "cancelled"
  | "procurement"
  | "in_transit"
  | "delivered"
  | "completed";
export type QuotationStatus =
  | "draft"
  | "sent"
  | "accepted"
  | "rejected"
  | "expired"
  | "superseded"
  | "cancelled";
export type OrderType = "ready_stock" | "import_on_demand" | "hybrid";
export type OrderStatus =
  | "pending_payment"
  | "confirmed"
  | "partially_paid"
  | "processing"
  | "partially_fulfilled"
  | "shipped"
  | "delivered"
  | "completed"
  | "cancelled"
  | "refunded";
export type PaymentStatus =
  | "unpaid"
  | "deposit_paid"
  | "partially_paid"
  | "paid"
  | "partially_refunded"
  | "refunded";
export type FulfilmentStatus =
  | "pending"
  | "preparing"
  | "ready_for_dispatch"
  | "procurement"
  | "in_transit"
  | "customs"
  | "arrived_nigeria"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";
export type PaymentProvider = "paystack" | "bank_transfer" | "manual_adjustment";
export type PaymentType = "full" | "deposit" | "balance";
export type TransactionStatus =
  | "pending"
  | "processing"
  | "succeeded"
  | "failed"
  | "reversed"
  | "abandoned";
export type RefundStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "processing"
  | "processed"
  | "failed";
export type ShipmentStatus =
  | "preparing"
  | "supplier_dispatched"
  | "in_transit"
  | "customs_processing"
  | "arrived_nigeria"
  | "out_for_delivery"
  | "delivered"
  | "delayed"
  | "returned";
export type NotificationChannel = "in_app" | "email" | "whatsapp";
export type MarketStatus =
  | "draft"
  | "configuration_required"
  | "awaiting_provider_approval"
  | "testing"
  | "active"
  | "suspended";
export type ProviderConfigStatus =
  | "not_configured"
  | "awaiting_approval"
  | "testing"
  | "configured"
  | "verified"
  | "disabled";
export type TaxType =
  | "vat"
  | "gst"
  | "sales_tax"
  | "customs_duty"
  | "import_tax"
  | "levy";
export type ShippingOriginType =
  | "warehouse"
  | "supplier_direct"
  | "third_party"
  | "unassigned";
export type Incoterm = "DDP" | "DAP" | "DDU" | "EXW" | "FOB" | "CIF";

type TableDef<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      customer_profiles: TableDef<{
        id: string;
        first_name: string | null;
        last_name: string | null;
        full_name: string | null;
        email: string | null;
        phone: string | null;
        avatar_url: string | null;
        account_status: AccountStatus;
        preferred_locale: string;
        preferred_market_id: string | null;
        marketing_consent: boolean;
        created_at: string;
        updated_at: string;
      }>;
      user_roles: TableDef<
        {
          user_id: string;
          role: UserRole;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        },
        {
          user_id: string;
          role: UserRole;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        }
      >;
      addresses: TableDef<{
        id: string;
        user_id: string;
        label: string | null;
        recipient_name: string;
        phone: string;
        street_line_1: string;
        street_line_2: string | null;
        landmark: string | null;
        city: string;
        lga: string | null;
        state: string;
        postal_code: string | null;
        country_code: string;
        is_default: boolean;
        created_at: string;
        updated_at: string;
      }>;
      notifications: TableDef<{
        id: string;
        user_id: string;
        channel: NotificationChannel;
        type: string;
        title: string;
        body: string;
        metadata: Json;
        idempotency_key: string | null;
        is_read: boolean;
        read_at: string | null;
        sent_at: string | null;
        created_at: string;
      }>;
      categories: TableDef<{
        id: string;
        parent_id: string | null;
        name: string;
        slug: string;
        description: string | null;
        image_url: string | null;
        seo_title: string | null;
        seo_description: string | null;
        sort_order: number;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      products: TableDef<{
        id: string;
        category_id: string;
        name: string;
        slug: string;
        sku: string | null;
        brand: string | null;
        short_description: string | null;
        description: string | null;
        product_type: ProductType;
        status: ProductStatus;
        currency_code: string;
        is_featured: boolean;
        estimated_lead_days_min: number | null;
        estimated_lead_days_max: number | null;
        seo_title: string | null;
        seo_description: string | null;
        image_paths: string[];
        created_at: string;
        updated_at: string;
      }>;
      product_attributes: TableDef<{
        id: string;
        name: string;
        slug: string;
        display_type: AttributeDisplayType;
        sort_order: number;
        created_at: string;
        updated_at: string;
      }>;
      product_images: TableDef<{
        id: string;
        product_id: string;
        variant_id: string | null;
        storage_path: string | null;
        url: string;
        alt_text: string;
        sort_order: number;
        is_primary: boolean;
        created_at: string;
      }>;
      product_variants: TableDef<{
        id: string;
        product_id: string;
        sku: string;
        name: string;
        attributes: Json;
        unit_price_kobo: number;
        compare_at_price_kobo: number | null;
        barcode: string | null;
        weight_grams: number | null;
        sort_order: number;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      inventory: TableDef<{
        variant_id: string;
        quantity_on_hand: number;
        reserved_quantity: number;
        available_quantity: number;
        reorder_point: number;
        reorder_quantity: number;
        created_at: string;
        updated_at: string;
      }>;
      inventory_movements: TableDef<{
        id: string;
        variant_id: string;
        movement_type: InventoryMovementType;
        quantity_delta: number;
        reserved_delta: number;
        reference_type: string | null;
        reference_id: string | null;
        note: string | null;
        created_by: string | null;
        created_at: string;
      }>;
      inventory_reservations: TableDef<{
        id: string;
        variant_id: string;
        quantity: number;
        status: ReservationStatus;
        reference_type: string;
        reference_id: string;
        expires_at: string;
        created_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      carts: TableDef<{
        id: string;
        user_id: string | null;
        session_key: string | null;
        status: CartStatus;
        market_id: string | null;
        created_at: string;
        updated_at: string;
      }>;
      cart_items: TableDef<{
        id: string;
        cart_id: string;
        variant_id: string;
        quantity: number;
        created_at: string;
        updated_at: string;
      }>;
      suppliers: TableDef<{
        id: string;
        name: string;
        country_code: string;
        contact_name: string | null;
        email: string | null;
        phone: string | null;
        website_url: string | null;
        marketplace: string | null;
        currency_code: string;
        lead_time_days: number | null;
        internal_notes: string | null;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      supplier_products: TableDef<{
        id: string;
        supplier_id: string;
        product_id: string | null;
        variant_id: string | null;
        supplier_sku: string | null;
        supplier_url: string | null;
        unit_cost_minor: number;
        currency_code: string;
        moq: number;
        internal_notes: string | null;
        created_at: string;
        updated_at: string;
      }>;
      pricing_settings: TableDef<{
        id: number;
        fx_rate_cny_to_ngn: number | string;
        freight_per_kg_ngn: number | string;
        default_margin_multiplier: number | string;
        updated_at: string;
      }>;
      sourcing_1688_map: TableDef<{
        variant_id: string;
        offer_id: string;
        source_url: string;
        store_name: string | null;
        sku_id_1688: string | null;
        sku_chinese_label: string;
        cost_cny: number;
        domestic_cny: number;
        moq: number;
        last_synced_at: string;
      }>;
      sourcing_requests: TableDef<{
        id: string;
        request_number: string;
        customer_id: string;
        product_name: string;
        description: string;
        product_url: string | null;
        supplier_marketplace: string | null;
        source_country: string | null;
        quantity: number;
        preferred_variant: string | null;
        customer_budget_kobo: number | null;
        additional_instructions: string | null;
        status: SourcingRequestStatus;
        assigned_to: string | null;
        created_at: string;
        updated_at: string;
      }>;
      sourcing_request_images: TableDef<{
        id: string;
        sourcing_request_id: string;
        storage_path: string;
        file_name: string;
        mime_type: string;
        size_bytes: number;
        created_at: string;
      }>;
      sourcing_request_events: TableDef<{
        id: string;
        sourcing_request_id: string;
        from_status: SourcingRequestStatus | null;
        to_status: SourcingRequestStatus;
        note: string | null;
        is_customer_visible: boolean;
        created_by: string | null;
        created_at: string;
      }>;
      quotations: TableDef<{
        id: string;
        quotation_number: string;
        sourcing_request_id: string;
        customer_id: string;
        version: number;
        status: QuotationStatus;
        currency_code: string;
        subtotal_kobo: number;
        shipping_kobo: number;
        insurance_kobo: number;
        duties_taxes_kobo: number;
        handling_fee_kobo: number;
        service_charge_kobo: number;
        local_delivery_kobo: number;
        total_kobo: number;
        deposit_basis_points: number;
        deposit_required_kobo: number;
        estimated_delivery_min_days: number | null;
        estimated_delivery_max_days: number | null;
        valid_until: string;
        customer_notes: string | null;
        sent_at: string | null;
        accepted_at: string | null;
        rejected_at: string | null;
        rejection_reason: string | null;
        created_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      quotation_internal_costs: TableDef<{
        quotation_id: string;
        supplier_id: string | null;
        supplier_reference: string | null;
        foreign_currency_code: string;
        supplier_cost_minor: number;
        exchange_rate_to_ngn: number;
        exchange_rate_captured_at: string;
        supplier_cost_ngn_kobo: number;
        internal_shipping_cost_kobo: number;
        internal_duties_cost_kobo: number;
        internal_margin_kobo: number;
        internal_notes: string | null;
        created_at: string;
        updated_at: string;
      }>;
      quotation_items: TableDef<{
        id: string;
        quotation_id: string;
        description: string;
        variant_notes: string | null;
        quantity: number;
        unit_price_kobo: number;
        line_total_kobo: number;
        sort_order: number;
      }>;
      orders: TableDef<{
        id: string;
        order_number: string;
        customer_id: string;
        order_type: OrderType;
        status: OrderStatus;
        payment_status: PaymentStatus;
        customer_email: string;
        customer_phone: string | null;
        delivery_address_snapshot: Json;
        currency_code: string;
        subtotal_kobo: number;
        discount_kobo: number;
        shipping_kobo: number;
        tax_kobo: number;
        total_kobo: number;
        deposit_required_kobo: number;
        amount_paid_kobo: number;
        outstanding_balance_kobo: number;
        terms_accepted_at: string | null;
        customer_notes: string | null;
        market_id: string | null;
        fulfillment_status: string;
        created_at: string;
        updated_at: string;
      }>;
      order_items: TableDef<{
        id: string;
        order_id: string;
        fulfilment_type: ProductType;
        product_id: string | null;
        variant_id: string | null;
        quotation_id: string | null;
        product_name: string;
        variant_name: string | null;
        sku: string | null;
        unit_price_kobo: number;
        quantity: number;
        line_total_kobo: number;
        created_at: string;
      }>;
      fulfilments: TableDef<{
        id: string;
        order_id: string;
        fulfilment_type: ProductType;
        status: FulfilmentStatus;
        notes: string | null;
        created_at: string;
        updated_at: string;
      }>;
      order_events: TableDef<{
        id: string;
        order_id: string;
        event_type: string;
        description: string;
        metadata: Json;
        is_customer_visible: boolean;
        created_by: string | null;
        created_at: string;
      }>;
      payments: TableDef<{
        id: string;
        payment_reference: string;
        provider: PaymentProvider;
        provider_transaction_id: string | null;
        customer_id: string;
        order_id: string;
        payment_type: PaymentType;
        amount_kobo: number;
        currency_code: string;
        status: TransactionStatus;
        channel: string | null;
        authorization_url: string | null;
        verified_at: string | null;
        failure_reason: string | null;
        raw_metadata: Json;
        market_id: string | null;
        settlement_currency_code: string | null;
        fx_rate_to_settlement: number | null;
        created_at: string;
        updated_at: string;
      }>;
      payment_allocations: TableDef<{
        id: string;
        payment_id: string;
        order_id: string;
        amount_kobo: number;
        created_at: string;
      }>;
      webhook_events: TableDef<{
        id: string;
        provider: PaymentProvider;
        event_id: string;
        event_type: string;
        signature_valid: boolean;
        payload: Json;
        processing_status: string;
        error_message: string | null;
        received_at: string;
        processed_at: string | null;
      }>;
      refunds: TableDef<{
        id: string;
        refund_reference: string;
        payment_id: string;
        order_id: string;
        amount_kobo: number;
        currency_code: string;
        reason: string;
        status: RefundStatus;
        provider_refund_id: string | null;
        requested_by: string | null;
        approved_by: string | null;
        processed_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      shipments: TableDef<{
        id: string;
        shipment_number: string;
        order_id: string | null;
        fulfilment_id: string | null;
        sourcing_request_id: string | null;
        carrier: string | null;
        shipping_method: string | null;
        tracking_number: string | null;
        origin_country: string | null;
        destination_city: string | null;
        status: ShipmentStatus;
        dispatched_at: string | null;
        estimated_arrival_at: string | null;
        actual_arrival_at: string | null;
        delivered_at: string | null;
        internal_notes: string | null;
        market_id: string | null;
        destination_country_code: string | null;
        shipping_method_id: string | null;
        warehouse_id: string | null;
        created_at: string;
        updated_at: string;
      }>;
      shipment_events: TableDef<{
        id: string;
        shipment_id: string;
        status: ShipmentStatus;
        location: string | null;
        description: string;
        occurred_at: string;
        is_customer_visible: boolean;
        created_by: string | null;
        created_at: string;
      }>;
      currencies: TableDef<{
        code: string;
        numeric_code: number | null;
        name: string;
        symbol: string;
        minor_unit_exponent: number;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      countries: TableDef<{
        code: string;
        name: string;
        default_currency_code: string;
        dial_code: string | null;
        requires_postal_code: boolean;
        default_locale: string;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      exchange_rates: TableDef<{
        id: string;
        base_currency_code: string;
        quote_currency_code: string;
        rate: number | string;
        source: string;
        effective_at: string;
        created_by: string | null;
        created_at: string;
      }>;
      markets: TableDef<{
        id: string;
        code: string;
        name: string;
        country_code: string;
        base_currency_code: string;
        locale: string;
        language_code: string;
        timezone: string;
        status: MarketStatus;
        is_default: boolean;
        created_at: string;
        updated_at: string;
      }>;
      market_currencies: TableDef<{
        market_id: string;
        currency_code: string;
        is_default: boolean;
        is_active: boolean;
        display_order: number;
        created_at: string;
        updated_at: string;
      }>;
      market_settings: TableDef<{
        market_id: string;
        key: string;
        value: Json;
        is_public: boolean;
        updated_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      localized_products: TableDef<{
        id: string;
        product_id: string;
        locale: string;
        name: string;
        short_description: string | null;
        description: string | null;
        seo_title: string | null;
        seo_description: string | null;
        created_at: string;
        updated_at: string;
      }>;
      market_product_prices: TableDef<{
        id: string;
        market_id: string;
        variant_id: string;
        currency_code: string;
        selling_price_minor: number;
        compare_at_price_minor: number | null;
        tax_inclusive: boolean;
        is_active: boolean;
        source_cost_calculation_id: string | null;
        pricing_rule_version_id: string | null;
        reporting_currency_code: string | null;
        exchange_rate: number | string | null;
        exchange_rate_source: string | null;
        exchange_rate_effective_at: string | null;
        price_calculated_at: string | null;
        margin_basis_points_at_approval: number | null;
        priced_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      currency_metadata: TableDef<{
        currency_code: string;
        is_reporting_currency: boolean;
        is_supplier_currency: boolean;
        is_market_currency: boolean;
        display_precision: number;
        buffer_basis_points: number;
        rounding_mode: "half_up" | "up" | "down";
        rounding_increment_minor: number;
        notes: string | null;
        updated_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      market_exchange_rates: TableDef<{
        id: string;
        market_id: string;
        base_currency_code: string;
        quote_currency_code: string;
        raw_rate: number | string;
        buffer_basis_points: number;
        effective_rate: number | string;
        source: string;
        source_effective_at: string | null;
        is_manual_override: boolean;
        notes: string | null;
        created_by: string | null;
        created_at: string;
      }>;
      supplier_integrations: TableDef<{
        id: string;
        provider_key: string;
        display_name: string;
        status:
          | "pending_approval"
          | "awaiting_credentials"
          | "sandbox"
          | "connected"
          | "disabled"
          | "error";
        environment: "sandbox" | "production";
        credential_env_vars: Json;
        documentation_url: string | null;
        authorized_capabilities: Json;
        connection_health:
          | "unknown"
          | "healthy"
          | "degraded"
          | "unreachable"
          | "pending_approval";
        last_health_check_at: string | null;
        last_sync_at: string | null;
        notes: string | null;
        created_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      supplier_capabilities: TableDef<{
        provider_key: string;
        capability: string;
        status:
          | "available"
          | "pending_approval"
          | "restricted"
          | "not_supported"
          | "not_configured";
        required_permission: string | null;
        notes: string | null;
        updated_by: string | null;
        updated_at: string;
      }>;
      supplier_import_jobs: TableDef<{
        id: string;
        provider_key: string;
        job_type: "search" | "url_import" | "image_search" | "detail_fetch" | "sync";
        status: "queued" | "running" | "completed" | "failed" | "skipped_pending_approval";
        query: string | null;
        input_payload: Json;
        result_count: number;
        error_message: string | null;
        started_at: string;
        completed_at: string | null;
        created_by: string | null;
        created_at: string;
      }>;
      supplier_sync_runs: TableDef<{
        id: string;
        provider_key: string;
        run_type:
          | "product_details"
          | "price"
          | "variants"
          | "stock_status"
          | "supplier_status"
          | "discontinuation"
          | "manual";
        status: "running" | "completed" | "failed" | "skipped_pending_approval";
        items_checked: number;
        items_updated: number;
        items_flagged: number;
        error_message: string | null;
        details: Json;
        started_at: string;
        completed_at: string | null;
        triggered_by: string | null;
      }>;
      pricing_rule_versions: TableDef<{
        id: string;
        version: number;
        name: string;
        scope: "global" | "market" | "category" | "product" | "variant";
        scope_ref: string | null;
        method:
          | "percentage_markup"
          | "target_gross_margin"
          | "fixed_fee"
          | "minimum_profit"
          | "manual_override";
        config: Json;
        currency_code: string | null;
        minimum_margin_basis_points: number | null;
        margin_alert_threshold_basis_points: number;
        promotional_discount_basis_points: number;
        is_active: boolean;
        effective_from: string;
        notes: string | null;
        created_by: string | null;
        created_at: string;
      }>;
      supplier_product_sources: TableDef<{
        id: string;
        provider_key: string;
        source_marketplace: string;
        supplier_id: string | null;
        supplier_store_identifier: string;
        supplier_store_name: string | null;
        supplier_product_id: string;
        original_url: string;
        original_name: string;
        translated_name: string | null;
        original_description: string | null;
        edited_description: string | null;
        images: Json;
        variants: Json;
        source_sku_refs: Json;
        moq: number;
        supplier_currency_code: string;
        supplier_unit_price_minor: number;
        supplier_price_tiers: Json;
        price_retrieved_at: string;
        staging_status:
          | "staged"
          | "in_review"
          | "translated"
          | "priced"
          | "approved"
          | "published"
          | "rejected"
          | "archived";
        product_status: "draft" | "review" | "approved" | "published" | "archived";
        category_id: string | null;
        product_type: ProductType;
        image_rights_basis:
          | "supplier_authorized"
          | "ty_owned"
          | "pending_verification"
          | "unknown";
        image_rights_notes: string | null;
        source_payload: Json;
        pricing_preview: Json;
        import_job_id: string | null;
        imported_product_id: string | null;
        approved_at: string | null;
        approved_by: string | null;
        published_at: string | null;
        published_by: string | null;
        created_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      supplier_variant_sources: TableDef<{
        id: string;
        product_source_id: string;
        supplier_sku: string;
        supplier_variant_name: string;
        attributes: Json;
        supplier_price_minor: number;
        currency_code: string;
        moq: number;
        is_available: boolean;
        mapped_variant_id: string | null;
        created_at: string;
        updated_at: string;
      }>;
      supplier_price_history: TableDef<{
        id: string;
        product_source_id: string;
        supplier_variant_source_id: string | null;
        supplier_sku: string | null;
        unit_price_minor: number;
        currency_code: string;
        moq: number | null;
        is_available: boolean | null;
        source: string;
        changed: boolean;
        observed_at: string;
        created_by: string | null;
      }>;
      product_cost_calculations: TableDef<{
        id: string;
        cost_version: number;
        product_source_id: string | null;
        supplier_variant_source_id: string | null;
        variant_id: string | null;
        reporting_currency_code: string;
        quantity: number;
        supplier_unit_price_minor: number;
        supplier_currency_code: string;
        supplier_fx_rate_to_reporting: number | string;
        supplier_fx_source: string;
        supplier_fx_effective_at: string | null;
        buffer_basis_points: number;
        input_snapshot: Json;
        breakdown: Json;
        total_landed_cost_minor: number;
        pricing_rule_version_id: string | null;
        calculated_by: string | null;
        calculated_at: string;
      }>;
      pricing_alerts: TableDef<{
        id: string;
        product_source_id: string | null;
        variant_id: string | null;
        market_id: string | null;
        currency_code: string;
        current_price_minor: number | null;
        estimated_landed_cost_minor: number | null;
        estimated_price_minor: number | null;
        margin_basis_points: number;
        threshold_basis_points: number;
        reason: string;
        status: "open" | "acknowledged" | "resolved" | "dismissed";
        acknowledged_by: string | null;
        acknowledged_at: string | null;
        resolution_note: string | null;
        created_at: string;
      }>;
      order_pricing_snapshots: TableDef<{
        id: string;
        order_id: string;
        market_id: string | null;
        order_currency_code: string;
        payment_currency_code: string;
        payment_provider_code: string | null;
        settlement_currency_code: string | null;
        exchange_rate: number | string | null;
        exchange_rate_source: string | null;
        fx_snapshot: Json;
        items_snapshot: Json;
        created_at: string;
      }>;
      market_product_availability: TableDef<{
        market_id: string;
        product_id: string;
        is_available: boolean;
        availability_note: string | null;
        updated_by: string | null;
        updated_at: string;
      }>;
      payment_providers: TableDef<{
        code: string;
        name: string;
        adapter_key: string;
        supports_refunds: boolean;
        supports_partial_payments: boolean;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      payment_provider_currencies: TableDef<{
        provider_code: string;
        currency_code: string;
        created_at: string;
      }>;
      payment_provider_configs: TableDef<{
        id: string;
        market_id: string;
        provider_code: string;
        currency_code: string;
        environment: "test" | "live";
        is_enabled: boolean;
        status: ProviderConfigStatus;
        public_config: Json;
        created_at: string;
        updated_at: string;
      }>;
      shipping_providers: TableDef<{
        code: string;
        name: string;
        provider_type: "manual" | "api";
        adapter_key: string | null;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      shipping_zones: TableDef<{
        id: string;
        market_id: string;
        code: string;
        name: string;
        regions: string[];
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      shipping_methods: TableDef<{
        id: string;
        market_id: string;
        provider_code: string;
        code: string;
        name: string;
        service_level: string;
        origin_type: ShippingOriginType;
        incoterm: Incoterm | null;
        estimated_days_min: number | null;
        estimated_days_max: number | null;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      shipping_rates: TableDef<{
        id: string;
        method_id: string;
        zone_id: string;
        currency_code: string;
        min_weight_grams: number;
        max_weight_grams: number | null;
        base_price_minor: number;
        per_kg_minor: number;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      warehouses: TableDef<{
        id: string;
        code: string;
        name: string;
        market_id: string;
        country_code: string;
        city: string;
        address_line: string | null;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      tax_rules: TableDef<{
        id: string;
        market_id: string;
        country_code: string;
        region: string | null;
        name: string;
        tax_type: TaxType;
        rate_basis_points: number;
        applies_to: "goods" | "shipping" | "both";
        is_estimated: boolean;
        is_active: boolean;
        notes: string | null;
        created_at: string;
        updated_at: string;
      }>;
      customs_rules: TableDef<{
        id: string;
        market_id: string;
        destination_country_code: string;
        origin_country_code: string | null;
        hs_code_prefix: string | null;
        name: string;
        duty_basis_points: number | null;
        incoterm: "DDP" | "DAP" | null;
        is_estimated: boolean;
        is_active: boolean;
        notes: string | null;
        created_at: string;
        updated_at: string;
      }>;
      market_return_policies: TableDef<{
        id: string;
        market_id: string;
        title: string;
        summary: string | null;
        body: string;
        return_window_days: number | null;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      business_settings: TableDef<{
        key: string;
        value: Json;
        description: string | null;
        is_public: boolean;
        updated_by: string | null;
        updated_at: string;
      }>;
      newsletter_subscribers: TableDef<{
        id: string;
        email: string;
        status: string;
        subscribed_at: string;
        unsubscribed_at: string | null;
      }>;
      audit_logs: TableDef<{
        id: string;
        actor_id: string | null;
        actor_role: UserRole | null;
        action: string;
        entity_type: string;
        entity_id: string | null;
        before_state: Json | null;
        after_state: Json | null;
        ip_address: string | null;
        user_agent: string | null;
        created_at: string;
      }>;
    };
    Views: Record<never, never>;
    Functions: {
      has_user_role: {
        Args: { required_roles: UserRole[] };
        Returns: boolean;
      };
      reserve_inventory_item: {
        Args: {
          p_variant_id: string;
          p_quantity: number;
          p_reference_type: string;
          p_reference_id: string;
          p_ttl_minutes?: number;
        };
        Returns: string;
      };
      release_expired_reservations: {
        Args: Record<never, never>;
        Returns: number;
      };
      accept_quotation_atomic: {
        Args: { p_quotation_id: string };
        Returns: Database["public"]["Tables"]["quotations"]["Row"];
      };
      reject_quotation_atomic: {
        Args: { p_quotation_id: string; p_reason?: string | null };
        Returns: Database["public"]["Tables"]["quotations"]["Row"];
      };
      create_checkout_order: {
        Args: {
          p_customer_id: string;
          p_market_id: string | null;
          p_currency_code: string;
          p_order_type: OrderType;
          p_customer_email: string;
          p_customer_phone: string | null;
          p_delivery_address: Json;
          p_subtotal_kobo: number;
          p_shipping_kobo: number;
          p_tax_kobo: number;
          p_total_kobo: number;
          p_items: Json;
          p_payment_provider: PaymentProvider;
          p_payment_reference: string;
          p_customer_notes?: string | null;
        };
        Returns: Json;
      };
      record_verified_payment: {
        Args: {
          p_reference: string;
          p_provider_transaction_id: string;
          p_amount_kobo: number;
          p_currency_code: string;
          p_channel?: string;
        };
        Returns: Json;
      };
      calculate_ngn_price: {
        Args: {
          p_cost_cny: number | string;
          p_domestic_cny: number | string;
          p_weight_kg: number | string;
          p_fx_rate: number | string;
          p_freight_per_kg_ngn: number | string;
          p_margin_multiplier: number | string;
        };
        Returns: number;
      };
      import_1688_product: {
        Args: {
          p_product_id: string;
          p_slug: string;
          p_title: string;
          p_description: string | null;
          p_category_id: string;
          p_image_paths: string[];
          p_is_published: boolean;
          p_offer_id: string;
          p_source_url: string;
          p_store_name: string | null;
          p_fx_rate: number | string;
          p_freight_per_kg_ngn: number | string;
          p_margin_multiplier: number | string;
          p_variants: Json;
        };
        Returns: string;
      };
      recalculate_all_ngn_prices: {
        Args: Record<never, never>;
        Returns: number;
      };
      market_configuration_complete: {
        Args: { p_market_id: string };
        Returns: boolean;
      };
    };
    Enums: {
      user_role: UserRole;
      account_status: AccountStatus;
      product_status: ProductStatus;
      product_type: ProductType;
      sourcing_request_status: SourcingRequestStatus;
      quotation_status: QuotationStatus;
      order_type: OrderType;
      order_status: OrderStatus;
      payment_status: PaymentStatus;
      fulfilment_status: FulfilmentStatus;
      payment_provider: PaymentProvider;
      payment_type: PaymentType;
      transaction_status: TransactionStatus;
      refund_status: RefundStatus;
      shipment_status: ShipmentStatus;
      notification_channel: NotificationChannel;
      market_status: MarketStatus;
      provider_config_status: ProviderConfigStatus;
      tax_type: TaxType;
    };
    CompositeTypes: Record<never, never>;
  };
};
