-- Prime Fresh Oil Mills — Migration 005
-- B2B Website Ordering, Extended Order Statuses & Hardened Customer Access (RLS)
-- Additive & idempotent — preserves all existing customer, enquiry, and order records.
-- Does NOT modify or weaken any existing Staff / Super Admin RLS policies.

-- ============================================================================
-- 1. LINK VERIFIED BUYER ACCOUNTS (SUPABASE AUTH) & CART STORAGE ON CUSTOMERS
-- ============================================================================

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cart_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_customers_auth_user ON public.customers(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_customers_email_lower ON public.customers(lower(email));

-- ============================================================================
-- 2. EXTEND ORDERS FOR INCOMING B2B BULK ORDER REQUESTS (PRESERVES ALL STATUSES)
-- ============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS request_id UUID UNIQUE,
  ADD COLUMN IF NOT EXISTS pricing_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS customer_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'Admin';

CREATE INDEX IF NOT EXISTS idx_orders_customer_created
  ON public.orders(customer_id, created_at DESC);

-- Mark any historical priced orders as pricing_confirmed without changing amounts or statuses
UPDATE public.orders
SET pricing_confirmed = TRUE
WHERE total_paise > 0 AND pricing_confirmed = FALSE;

-- Safely replace orders.status CHECK constraint (strict superset of all historical statuses)
DO $$
DECLARE
  v_rec RECORD;
BEGIN
  FOR v_rec IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.orders'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
      AND pg_get_constraintdef(c.oid) NOT ILIKE '%payment_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS %I;', v_rec.conname);
  END LOOP;
END $$;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_status_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_status_check CHECK (
    status IN (
      'Request Received',
      'Under Review',
      'Price Confirmation Pending',
      'Awaiting Customer Confirmation',
      'Pending',
      'Confirmed',
      'Processing',
      'Ready for Dispatch',
      'Dispatched',
      'Delivered',
      'Cancelled'
    )
  );

-- ============================================================================
-- 3. ENSURE ROW LEVEL SECURITY IS ENABLED ON ALL RELEVANT TABLES
-- ============================================================================

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatches ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. STRICT READ-ONLY CUSTOMER RLS POLICIES (STAFF POLICIES COMPLETELY UNTOUCHED)
-- ============================================================================
-- Remove any broad table-level UPDATE policy for customers so buyers CANNOT modify
-- id, auth_user_id, customer_code, business_name, gstin, notes, or archived_at.

DROP POLICY IF EXISTS "Customer update own cart" ON public.customers;

DROP POLICY IF EXISTS "Customer read own profile" ON public.customers;
CREATE POLICY "Customer read own profile" ON public.customers
  FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() AND archived_at IS NULL);

DROP POLICY IF EXISTS "Customer read own addresses" ON public.customer_addresses;
CREATE POLICY "Customer read own addresses" ON public.customer_addresses
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = customer_id
        AND c.auth_user_id = auth.uid()
        AND c.archived_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Customer read own orders" ON public.orders;
CREATE POLICY "Customer read own orders" ON public.orders
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = customer_id
        AND c.auth_user_id = auth.uid()
        AND c.archived_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Customer read own order items" ON public.order_items;
CREATE POLICY "Customer read own order items" ON public.order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      JOIN public.customers c ON c.id = o.customer_id
      WHERE o.id = order_id
        AND c.auth_user_id = auth.uid()
        AND c.archived_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Customer read own dispatches" ON public.dispatches;
CREATE POLICY "Customer read own dispatches" ON public.dispatches
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      JOIN public.customers c ON c.id = o.customer_id
      WHERE o.id = order_id
        AND c.auth_user_id = auth.uid()
        AND c.archived_at IS NULL
    )
  );

-- ============================================================================
-- 5. CART-ONLY UPDATE RPC (DEFAULT-DENY PROTECTION FOR ALL OTHER COLUMNS)
-- ============================================================================
-- Buyers can ONLY update cart_json (and updated_at) on their own non-archived row.
-- Every other column (id, auth_user_id, customer_code, etc.) is completely immutable
-- to authenticated buyers, including any columns added in the future.
-- Existing staff policies ("Staff manage customers") remain 100% unaffected.

CREATE OR REPLACE FUNCTION public.update_own_customer_cart(p_cart_json JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_cart_json IS NULL OR jsonb_typeof(p_cart_json) <> 'array' THEN
    RAISE EXCEPTION 'Cart payload must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_cart_json) > 50 THEN
    RAISE EXCEPTION 'Cart cannot exceed 50 items.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.customers
  SET cart_json = p_cart_json,
      updated_at = now()
  WHERE auth_user_id = auth.uid()
    AND archived_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.update_own_customer_cart(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_own_customer_cart(JSONB) TO authenticated;

-- Refresh PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
