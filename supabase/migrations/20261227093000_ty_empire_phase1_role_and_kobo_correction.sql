BEGIN;

CREATE TYPE public.user_role AS ENUM (
  'super_admin',
  'store_manager',
  'sourcing_officer',
  'finance_officer',
  'customer_support',
  'customer'
);

DROP POLICY IF EXISTS "Staff read their own role"
  ON public.staff_roles;
DROP POLICY IF EXISTS "Role administrators read all staff roles"
  ON public.staff_roles;
DROP POLICY IF EXISTS "Role administrators insert staff roles"
  ON public.staff_roles;
DROP POLICY IF EXISTS "Role administrators update staff roles"
  ON public.staff_roles;
DROP POLICY IF EXISTS "Role administrators delete staff roles"
  ON public.staff_roles;

DROP POLICY IF EXISTS "Public read active categories"
  ON public.categories;
DROP POLICY IF EXISTS "Staff read all categories"
  ON public.categories;
DROP POLICY IF EXISTS "Catalog managers modify categories"
  ON public.categories;

DROP POLICY IF EXISTS "Public read active products"
  ON public.products;
DROP POLICY IF EXISTS "Staff read all products"
  ON public.products;
DROP POLICY IF EXISTS "Catalog managers modify products"
  ON public.products;

DROP POLICY IF EXISTS "Public read active variants"
  ON public.product_variants;
DROP POLICY IF EXISTS "Staff read all variants"
  ON public.product_variants;
DROP POLICY IF EXISTS "Catalog managers modify variants"
  ON public.product_variants;

DROP POLICY IF EXISTS "Staff read inventory"
  ON public.inventory;
DROP POLICY IF EXISTS "Staff read inventory movements"
  ON public.inventory_movements;
DROP POLICY IF EXISTS "Inventory staff insert movements"
  ON public.inventory_movements;

DROP FUNCTION IF EXISTS public.has_staff_role(public.staff_role[]);

ALTER TABLE public.staff_roles
  ALTER COLUMN role TYPE public.user_role
  USING (
    CASE role::text
      WHEN 'owner' THEN 'super_admin'::public.user_role
      WHEN 'admin' THEN 'super_admin'::public.user_role
      WHEN 'manager' THEN 'store_manager'::public.user_role
      WHEN 'inventory_manager' THEN 'store_manager'::public.user_role
      WHEN 'viewer' THEN 'customer_support'::public.user_role
      ELSE 'customer'::public.user_role
    END
  );

ALTER TABLE public.staff_roles RENAME TO user_roles;
ALTER TABLE public.user_roles
  RENAME CONSTRAINT staff_roles_pkey TO user_roles_pkey;
ALTER TABLE public.user_roles
  RENAME CONSTRAINT staff_roles_user_id_fkey TO user_roles_user_id_fkey;
ALTER TRIGGER staff_roles_updated_at
  ON public.user_roles
  RENAME TO user_roles_updated_at;

DROP TYPE public.staff_role;

INSERT INTO public.user_roles(user_id, role)
SELECT id, 'customer'::public.user_role
FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

CREATE FUNCTION public.has_user_role(required_roles public.user_role[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles AS ur
    WHERE ur.user_id = auth.uid()
      AND ur.is_active
      AND ur.role = ANY(required_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.customer_profiles(id)
  VALUES (NEW.id)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles(user_id, role)
  VALUES (NEW.id, 'customer'::public.user_role)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

ALTER TABLE public.product_variants
  RENAME COLUMN price TO unit_price_kobo;
ALTER TABLE public.product_variants
  RENAME COLUMN compare_at_price TO compare_at_price_kobo;

ALTER TABLE public.product_variants
  ALTER COLUMN unit_price_kobo TYPE bigint
  USING (unit_price_kobo * 100)::bigint;
ALTER TABLE public.product_variants
  ALTER COLUMN compare_at_price_kobo TYPE bigint
  USING (compare_at_price_kobo * 100)::bigint;

ALTER TABLE public.product_variants
  RENAME CONSTRAINT product_variants_price_nonnegative
  TO product_variants_unit_price_kobo_nonnegative;
ALTER TABLE public.product_variants
  RENAME CONSTRAINT product_variants_compare_at_price_nonnegative
  TO product_variants_compare_at_price_kobo_nonnegative;
ALTER TABLE public.product_variants
  RENAME CONSTRAINT product_variants_compare_at_price_not_below_price
  TO product_variants_compare_at_price_kobo_not_below_unit_price;

ALTER TABLE public.products
  ALTER COLUMN currency_code SET DEFAULT 'NGN';

UPDATE public.products
SET currency_code = 'NGN'
WHERE currency_code = 'USD';

CREATE POLICY "Users read their own role"
ON public.user_roles
FOR SELECT
TO authenticated
USING (user_id = auth.uid());

CREATE POLICY "Super admins read all user roles"
ON public.user_roles
FOR SELECT
TO authenticated
USING (
  public.has_user_role(
    ARRAY['super_admin']::public.user_role[]
  )
);

CREATE POLICY "Super admins insert user roles"
ON public.user_roles
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_user_role(
    ARRAY['super_admin']::public.user_role[]
  )
);

CREATE POLICY "Super admins update user roles"
ON public.user_roles
FOR UPDATE
TO authenticated
USING (
  public.has_user_role(
    ARRAY['super_admin']::public.user_role[]
  )
)
WITH CHECK (
  public.has_user_role(
    ARRAY['super_admin']::public.user_role[]
  )
);

CREATE POLICY "Super admins delete user roles"
ON public.user_roles
FOR DELETE
TO authenticated
USING (
  public.has_user_role(
    ARRAY['super_admin']::public.user_role[]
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
  public.has_user_role(
    ARRAY[
      'super_admin',
      'store_manager',
      'sourcing_officer',
      'finance_officer',
      'customer_support'
    ]::public.user_role[]
  )
);

CREATE POLICY "Catalog managers modify categories"
ON public.categories
FOR ALL
TO authenticated
USING (
  public.has_user_role(
    ARRAY['super_admin', 'store_manager']::public.user_role[]
  )
)
WITH CHECK (
  public.has_user_role(
    ARRAY['super_admin', 'store_manager']::public.user_role[]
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
  public.has_user_role(
    ARRAY[
      'super_admin',
      'store_manager',
      'sourcing_officer',
      'finance_officer',
      'customer_support'
    ]::public.user_role[]
  )
);

CREATE POLICY "Catalog managers modify products"
ON public.products
FOR ALL
TO authenticated
USING (
  public.has_user_role(
    ARRAY['super_admin', 'store_manager']::public.user_role[]
  )
)
WITH CHECK (
  public.has_user_role(
    ARRAY['super_admin', 'store_manager']::public.user_role[]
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
  public.has_user_role(
    ARRAY[
      'super_admin',
      'store_manager',
      'sourcing_officer',
      'finance_officer',
      'customer_support'
    ]::public.user_role[]
  )
);

CREATE POLICY "Catalog managers modify variants"
ON public.product_variants
FOR ALL
TO authenticated
USING (
  public.has_user_role(
    ARRAY['super_admin', 'store_manager']::public.user_role[]
  )
)
WITH CHECK (
  public.has_user_role(
    ARRAY['super_admin', 'store_manager']::public.user_role[]
  )
);

CREATE POLICY "Staff read inventory"
ON public.inventory
FOR SELECT
TO authenticated
USING (
  public.has_user_role(
    ARRAY[
      'super_admin',
      'store_manager',
      'sourcing_officer',
      'customer_support'
    ]::public.user_role[]
  )
);

CREATE POLICY "Staff read inventory movements"
ON public.inventory_movements
FOR SELECT
TO authenticated
USING (
  public.has_user_role(
    ARRAY[
      'super_admin',
      'store_manager',
      'sourcing_officer',
      'customer_support'
    ]::public.user_role[]
  )
);

CREATE POLICY "Inventory staff insert movements"
ON public.inventory_movements
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = auth.uid()
  AND public.has_user_role(
    ARRAY['super_admin', 'store_manager']::public.user_role[]
  )
);

REVOKE ALL ON TABLE public.user_roles FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_roles
  TO authenticated;
GRANT ALL ON TABLE public.user_roles TO service_role;

REVOKE ALL ON FUNCTION public.has_user_role(public.user_role[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_user_role(public.user_role[])
  TO authenticated, service_role;

COMMIT;
