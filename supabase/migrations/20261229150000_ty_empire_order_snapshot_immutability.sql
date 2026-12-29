-- Order pricing snapshots preserve the accepted currency, payment provider and
-- pricing/FX context at checkout. They are append-only: application code never
-- rewrites them, and database updates are rejected at the row level.
CREATE FUNCTION public.prevent_order_pricing_snapshot_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Order pricing snapshots are immutable and cannot be modified';
END;
$$;

CREATE TRIGGER order_pricing_snapshots_immutable
BEFORE UPDATE ON public.order_pricing_snapshots
FOR EACH ROW
EXECUTE FUNCTION public.prevent_order_pricing_snapshot_update();

REVOKE ALL ON FUNCTION public.prevent_order_pricing_snapshot_update() FROM PUBLIC;
