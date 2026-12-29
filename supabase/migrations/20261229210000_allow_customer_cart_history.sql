-- Allow customers to start a new active cart after previous carts are converted
-- to orders, while still enforcing at most one active cart per customer.
ALTER TABLE public.carts DROP CONSTRAINT IF EXISTS carts_user_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS carts_active_user_id_idx
  ON public.carts (user_id)
  WHERE status = 'active';
