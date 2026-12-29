BEGIN;

CREATE TYPE public.staff_role AS ENUM (
  'owner',
  'admin',
  'manager',
  'inventory_manager',
  'viewer'
);

CREATE TYPE public.product_status AS ENUM (
  'draft',
  'active',
  'archived'
);

CREATE TYPE public.inventory_movement_type AS ENUM (
  'receipt',
  'sale',
  'reservation',
  'release',
  'adjustment',
  'return',
  'damage',
  'transfer'
);

CREATE TABLE public.customer_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  phone text,
  avatar_url text,
  preferred_locale text NOT NULL DEFAULT 'en',
  marketing_consent boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_profiles_phone_check
    CHECK (phone IS NULL OR phone ~ '^\\+[1-9][0-9]{7,14}$'),
  CONSTRAINT customer_profiles_locale_check
    CHECK (preferred_locale ~ '^[a-z]{2}(-[A-Z]{2})?$')
);

CREATE TABLE public.staff_roles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.staff_role NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT categories_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT categories_slug_format
    CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  CONSTRAINT categories_parent_not_self CHECK (parent_id IS NULL OR parent_id <> id),
  CONSTRAINT categories_sort_order_nonnegative CHECK (sort_order >= 0)
);

CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  status public.product_status NOT NULL DEFAULT 'draft',
  currency_code char(3) NOT NULL DEFAULT 'USD',
  is_featured boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT products_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT products_slug_format
    CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  CONSTRAINT products_currency_code_format
    CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE TABLE public.product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sku text NOT NULL UNIQUE,
  name text NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  price numeric(12, 2) NOT NULL,
  compare_at_price numeric(12, 2),
  barcode text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_variants_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT product_variants_sku_format
    CHECK (sku ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$'),
  CONSTRAINT product_variants_attributes_object
    CHECK (jsonb_typeof(attributes) = 'object'),
  CONSTRAINT product_variants_price_nonnegative CHECK (price >= 0),
  CONSTRAINT product_variants_compare_at_price_nonnegative
    CHECK (compare_at_price IS NULL OR compare_at_price >= 0),
  CONSTRAINT product_variants_compare_at_price_not_below_price
    CHECK (compare_at_price IS NULL OR compare_at_price >= price),
  CONSTRAINT product_variants_barcode_format
    CHECK (barcode IS NULL OR barcode ~ '^[0-9]{8,14}$')
);

CREATE UNIQUE INDEX product_variants_barcode_unique
  ON public.product_variants(barcode)
  WHERE barcode IS NOT NULL;

CREATE TABLE public.inventory (
  variant_id uuid PRIMARY KEY REFERENCES public.product_variants(id) ON DELETE CASCADE,
  quantity_on_hand integer NOT NULL DEFAULT 0,
  reserved_quantity integer NOT NULL DEFAULT 0,
  available_quantity integer GENERATED ALWAYS AS
    (quantity_on_hand - reserved_quantity) STORED,
  reorder_point integer NOT NULL DEFAULT 0,
  reorder_quantity integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_quantity_on_hand_nonnegative
    CHECK (quantity_on_hand >= 0),
  CONSTRAINT inventory_reserved_quantity_nonnegative
    CHECK (reserved_quantity >= 0),
  CONSTRAINT inventory_reserved_not_above_on_hand
    CHECK (reserved_quantity <= quantity_on_hand),
  CONSTRAINT inventory_reorder_point_nonnegative
    CHECK (reorder_point >= 0),
  CONSTRAINT inventory_reorder_quantity_nonnegative
    CHECK (reorder_quantity >= 0)
);

CREATE TABLE public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  movement_type public.inventory_movement_type NOT NULL,
  quantity_delta integer NOT NULL,
  reserved_delta integer NOT NULL DEFAULT 0,
  reference_type text,
  reference_id uuid,
  note text,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_movements_reference_pair
    CHECK (
      (reference_type IS NULL AND reference_id IS NULL)
      OR (reference_type IS NOT NULL AND reference_id IS NOT NULL)
    ),
  CONSTRAINT inventory_movements_reference_type_not_blank
    CHECK (reference_type IS NULL OR btrim(reference_type) <> ''),
  CONSTRAINT inventory_movements_note_not_blank
    CHECK (note IS NULL OR btrim(note) <> ''),
  CONSTRAINT inventory_movements_type_deltas_check
    CHECK (
      (
        movement_type IN ('receipt', 'return')
        AND quantity_delta > 0
        AND reserved_delta = 0
      )
      OR (
        movement_type IN ('sale', 'damage')
        AND quantity_delta < 0
        AND reserved_delta = 0
      )
      OR (
        movement_type = 'adjustment'
        AND quantity_delta <> 0
        AND reserved_delta = 0
      )
      OR (
        movement_type = 'reservation'
        AND quantity_delta = 0
        AND reserved_delta > 0
      )
      OR (
        movement_type = 'release'
        AND quantity_delta = 0
        AND reserved_delta < 0
      )
      OR (
        movement_type = 'transfer'
        AND quantity_delta <> 0
        AND reserved_delta = 0
      )
    )
);

CREATE INDEX categories_parent_id_idx ON public.categories(parent_id);
CREATE INDEX categories_active_idx ON public.categories(is_active);
CREATE INDEX products_category_id_idx ON public.products(category_id);
CREATE INDEX products_status_idx ON public.products(status);
CREATE INDEX product_variants_product_id_idx
  ON public.product_variants(product_id);
CREATE INDEX product_variants_active_idx
  ON public.product_variants(is_active);
CREATE INDEX inventory_reorder_idx
  ON public.inventory(quantity_on_hand, reorder_point);
CREATE INDEX inventory_movements_variant_created_idx
  ON public.inventory_movements(variant_id, created_at DESC);
CREATE INDEX inventory_movements_created_by_idx
  ON public.inventory_movements(created_by);
CREATE INDEX inventory_movements_reference_idx
  ON public.inventory_movements(reference_type, reference_id);

CREATE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.customer_profiles(id)
  VALUES (NEW.id)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.prevent_category_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'A category cannot be its own parent';
  END IF;

  IF EXISTS (
    WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT c.id, c.parent_id
      FROM public.categories AS c
      WHERE c.id = NEW.parent_id

      UNION

      SELECT c.id, c.parent_id
      FROM public.categories AS c
      INNER JOIN ancestors AS a ON c.id = a.parent_id
    )
    SELECT 1
    FROM ancestors
    WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'A category cannot be moved beneath its own descendant';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.create_inventory_for_variant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.inventory(variant_id)
  VALUES (NEW.id)
  ON CONFLICT (variant_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.apply_inventory_movement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.inventory
  SET
    quantity_on_hand = quantity_on_hand + NEW.quantity_delta,
    reserved_quantity = reserved_quantity + NEW.reserved_delta
  WHERE variant_id = NEW.variant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No inventory row exists for variant %', NEW.variant_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.has_staff_role(required_roles public.staff_role[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_roles AS sr
    WHERE sr.user_id = auth.uid()
      AND sr.is_active
      AND sr.role = ANY(required_roles)
  );
$$;

CREATE TRIGGER customer_profiles_updated_at
BEFORE UPDATE ON public.customer_profiles
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER staff_roles_updated_at
BEFORE UPDATE ON public.staff_roles
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER categories_updated_at
BEFORE UPDATE ON public.categories
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER categories_prevent_cycle
BEFORE INSERT OR UPDATE OF parent_id ON public.categories
FOR EACH ROW
EXECUTE FUNCTION public.prevent_category_cycle();

CREATE TRIGGER products_updated_at
BEFORE UPDATE ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER product_variants_updated_at
BEFORE UPDATE ON public.product_variants
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER product_variants_create_inventory
AFTER INSERT ON public.product_variants
FOR EACH ROW
EXECUTE FUNCTION public.create_inventory_for_variant();

CREATE TRIGGER inventory_updated_at
BEFORE UPDATE ON public.inventory
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER inventory_movements_apply
AFTER INSERT ON public.inventory_movements
FOR EACH ROW
EXECUTE FUNCTION public.apply_inventory_movement();

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Customers read their own profile"
ON public.customer_profiles
FOR SELECT
TO authenticated
USING (id = auth.uid());

CREATE POLICY "Customers insert their own profile"
ON public.customer_profiles
FOR INSERT
TO authenticated
WITH CHECK (id = auth.uid());

CREATE POLICY "Customers update their own profile"
ON public.customer_profiles
FOR UPDATE
TO authenticated
USING (id = auth.uid())
WITH CHECK (id = auth.uid());

CREATE POLICY "Staff read their own role"
ON public.staff_roles
FOR SELECT
TO authenticated
USING (user_id = auth.uid());

CREATE POLICY "Role administrators read all staff roles"
ON public.staff_roles
FOR SELECT
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin']::public.staff_role[]
  )
);

CREATE POLICY "Role administrators insert staff roles"
ON public.staff_roles
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_staff_role(ARRAY['owner']::public.staff_role[])
  OR (
    public.has_staff_role(ARRAY['admin']::public.staff_role[])
    AND role <> 'owner'
  )
);

CREATE POLICY "Role administrators update staff roles"
ON public.staff_roles
FOR UPDATE
TO authenticated
USING (
  public.has_staff_role(ARRAY['owner']::public.staff_role[])
  OR (
    public.has_staff_role(ARRAY['admin']::public.staff_role[])
    AND role <> 'owner'
  )
)
WITH CHECK (
  public.has_staff_role(ARRAY['owner']::public.staff_role[])
  OR (
    public.has_staff_role(ARRAY['admin']::public.staff_role[])
    AND role <> 'owner'
  )
);

CREATE POLICY "Role administrators delete staff roles"
ON public.staff_roles
FOR DELETE
TO authenticated
USING (
  public.has_staff_role(ARRAY['owner']::public.staff_role[])
  OR (
    public.has_staff_role(ARRAY['admin']::public.staff_role[])
    AND role <> 'owner'
  )
);

CREATE POLICY "Public read active categories"
ON public.categories
FOR SELECT
TO anon, authenticated
USING (is_active);

CREATE POLICY "Staff read all categories"
ON public.categories
FOR SELECT
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager', 'inventory_manager', 'viewer']::public.staff_role[]
  )
);

CREATE POLICY "Catalog managers modify categories"
ON public.categories
FOR ALL
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager']::public.staff_role[]
  )
)
WITH CHECK (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager']::public.staff_role[]
  )
);

CREATE POLICY "Public read active products"
ON public.products
FOR SELECT
TO anon, authenticated
USING (status = 'active');

CREATE POLICY "Staff read all products"
ON public.products
FOR SELECT
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager', 'inventory_manager', 'viewer']::public.staff_role[]
  )
);

CREATE POLICY "Catalog managers modify products"
ON public.products
FOR ALL
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager']::public.staff_role[]
  )
)
WITH CHECK (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager']::public.staff_role[]
  )
);

CREATE POLICY "Public read active variants"
ON public.product_variants
FOR SELECT
TO anon, authenticated
USING (
  is_active
  AND EXISTS (
    SELECT 1
    FROM public.products AS p
    WHERE p.id = product_id
      AND p.status = 'active'
  )
);

CREATE POLICY "Staff read all variants"
ON public.product_variants
FOR SELECT
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager', 'inventory_manager', 'viewer']::public.staff_role[]
  )
);

CREATE POLICY "Catalog managers modify variants"
ON public.product_variants
FOR ALL
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager']::public.staff_role[]
  )
)
WITH CHECK (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager']::public.staff_role[]
  )
);

CREATE POLICY "Staff read inventory"
ON public.inventory
FOR SELECT
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager', 'inventory_manager', 'viewer']::public.staff_role[]
  )
);

CREATE POLICY "Staff read inventory movements"
ON public.inventory_movements
FOR SELECT
TO authenticated
USING (
  public.has_staff_role(
    ARRAY['owner', 'admin', 'manager', 'inventory_manager', 'viewer']::public.staff_role[]
  )
);

CREATE POLICY "Inventory staff insert movements"
ON public.inventory_movements
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = auth.uid()
  AND public.has_staff_role(
    ARRAY['owner', 'admin', 'manager', 'inventory_manager']::public.staff_role[]
  )
);

REVOKE ALL ON TABLE public.customer_profiles FROM anon, authenticated;
REVOKE ALL ON TABLE public.staff_roles FROM anon, authenticated;
REVOKE ALL ON TABLE public.categories FROM anon, authenticated;
REVOKE ALL ON TABLE public.products FROM anon, authenticated;
REVOKE ALL ON TABLE public.product_variants FROM anon, authenticated;
REVOKE ALL ON TABLE public.inventory FROM anon, authenticated;
REVOKE ALL ON TABLE public.inventory_movements FROM anon, authenticated;

GRANT SELECT ON TABLE public.customer_profiles TO authenticated;
GRANT INSERT, UPDATE ON TABLE public.customer_profiles TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.staff_roles TO authenticated;

GRANT SELECT ON TABLE public.categories TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.categories TO authenticated;

GRANT SELECT ON TABLE public.products TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.products TO authenticated;

GRANT SELECT ON TABLE public.product_variants TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.product_variants TO authenticated;

GRANT SELECT ON TABLE public.inventory TO authenticated;
GRANT SELECT, INSERT ON TABLE public.inventory_movements TO authenticated;

GRANT ALL ON TABLE public.customer_profiles TO service_role;
GRANT ALL ON TABLE public.staff_roles TO service_role;
GRANT ALL ON TABLE public.categories TO service_role;
GRANT ALL ON TABLE public.products TO service_role;
GRANT ALL ON TABLE public.product_variants TO service_role;
GRANT ALL ON TABLE public.inventory TO service_role;
GRANT ALL ON TABLE public.inventory_movements TO service_role;

REVOKE ALL ON FUNCTION public.has_staff_role(public.staff_role[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_staff_role(public.staff_role[])
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prevent_category_cycle() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_inventory_for_variant() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_inventory_movement() FROM PUBLIC;

COMMIT;
