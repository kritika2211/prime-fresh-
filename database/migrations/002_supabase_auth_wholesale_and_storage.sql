-- Prime Fresh Oil Mills — Supabase Migration 002
-- Additive migration extending 001_prime_fresh_b2b_schema.sql:
-- 1. Supabase Auth user linkage on profiles
-- 2. Direct Wholesale Order Request workflow (request_type on enquiries + source_enquiry_id on orders)
-- 3. Atomic sequential numbering (sequences table + RPC)
-- 4. Role-based Row Level Security (RLS) policies for Owner/Super Admin, Sales Team, Operations Team
-- 5. Supabase Storage buckets (public-media & confidential-docs) with RLS policies

-- ============================================================================
-- 1. SUPABASE AUTH LINKAGE & DIRECT WHOLESALE ORDER COLUMNS
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_auth_user ON public.profiles(auth_user_id);

ALTER TABLE public.enquiries
  ADD COLUMN IF NOT EXISTS request_type TEXT NOT NULL DEFAULT 'rfq'
  CHECK (request_type IN ('rfq', 'direct_order'));

CREATE INDEX IF NOT EXISTS idx_enquiries_request_type ON public.enquiries(request_type, created_at DESC);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS source_enquiry_id UUID REFERENCES public.enquiries(id) ON DELETE SET NULL;

-- ============================================================================
-- 2. ATOMIC SEQUENCE NUMBERS (PF-ENQ, PF-QT, PF-ORD, PF-DSP, PF-CUST)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.sequences (
  seq_key TEXT PRIMARY KEY,
  current_value BIGINT NOT NULL DEFAULT 0
);

ALTER TABLE public.sequences ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.next_sequence_number(p_seq_key TEXT, p_prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year TEXT := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY');
  v_key TEXT := p_seq_key || ':' || v_year;
  v_val BIGINT;
BEGIN
  INSERT INTO public.sequences (seq_key, current_value)
  VALUES (v_key, 1)
  ON CONFLICT (seq_key) DO UPDATE
    SET current_value = public.sequences.current_value + 1
  RETURNING current_value INTO v_val;

  RETURN p_prefix || '-' || v_year || '-' || lpad(v_val::TEXT, 4, '0');
END;
$$;

-- ============================================================================
-- 3. RBAC HELPER FUNCTION FOR ROW LEVEL SECURITY
-- ============================================================================

CREATE OR REPLACE FUNCTION public.has_staff_permission(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles prof
    JOIN public.role_permissions rp ON rp.role_id = prof.role_id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE prof.auth_user_id = auth.uid()
      AND prof.is_active = TRUE
      AND perm.code = p_code
  );
$$;

-- ============================================================================
-- 4. GRANULAR STAFF RLS POLICIES (OWNER / SALES TEAM / OPERATIONS TEAM)
-- ============================================================================
-- Public visitors remain blocked from all private business tables.
-- Authenticated Supabase users only access rows permitted by their assigned role.

DROP POLICY IF EXISTS "Staff read own profile" ON public.profiles;
CREATE POLICY "Staff read own profile" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR public.has_staff_permission('staff.manage'));

DROP POLICY IF EXISTS "Super Admin manage profiles" ON public.profiles;
CREATE POLICY "Super Admin manage profiles" ON public.profiles
  FOR ALL TO authenticated
  USING (public.has_staff_permission('staff.manage'))
  WITH CHECK (public.has_staff_permission('staff.manage'));

DROP POLICY IF EXISTS "Staff read roles" ON public.roles;
CREATE POLICY "Staff read roles" ON public.roles
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.auth_user_id = auth.uid() AND p.is_active = TRUE));

DROP POLICY IF EXISTS "Staff read permissions" ON public.permissions;
CREATE POLICY "Staff read permissions" ON public.permissions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.auth_user_id = auth.uid() AND p.is_active = TRUE));

DROP POLICY IF EXISTS "Staff read enquiries" ON public.enquiries;
CREATE POLICY "Staff read enquiries" ON public.enquiries
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('enquiries.view'));

DROP POLICY IF EXISTS "Staff manage enquiries" ON public.enquiries;
CREATE POLICY "Staff manage enquiries" ON public.enquiries
  FOR UPDATE TO authenticated
  USING (public.has_staff_permission('enquiries.manage'))
  WITH CHECK (public.has_staff_permission('enquiries.manage'));

DROP POLICY IF EXISTS "Staff read customers" ON public.customers;
CREATE POLICY "Staff read customers" ON public.customers
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('customers.view'));

DROP POLICY IF EXISTS "Staff manage customers" ON public.customers;
CREATE POLICY "Staff manage customers" ON public.customers
  FOR ALL TO authenticated
  USING (public.has_staff_permission('customers.manage'))
  WITH CHECK (public.has_staff_permission('customers.manage'));

DROP POLICY IF EXISTS "Staff read quotations" ON public.quotations;
CREATE POLICY "Staff read quotations" ON public.quotations
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('quotations.view'));

DROP POLICY IF EXISTS "Staff manage quotations" ON public.quotations;
CREATE POLICY "Staff manage quotations" ON public.quotations
  FOR ALL TO authenticated
  USING (public.has_staff_permission('quotations.manage'))
  WITH CHECK (public.has_staff_permission('quotations.manage'));

DROP POLICY IF EXISTS "Staff read orders" ON public.orders;
CREATE POLICY "Staff read orders" ON public.orders
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('orders.view'));

DROP POLICY IF EXISTS "Staff manage orders" ON public.orders;
CREATE POLICY "Staff manage orders" ON public.orders
  FOR ALL TO authenticated
  USING (public.has_staff_permission('orders.manage'))
  WITH CHECK (public.has_staff_permission('orders.manage'));

DROP POLICY IF EXISTS "Staff read inventory" ON public.inventory;
CREATE POLICY "Staff read inventory" ON public.inventory
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('inventory.view'));

DROP POLICY IF EXISTS "Staff manage inventory" ON public.inventory;
CREATE POLICY "Staff manage inventory" ON public.inventory
  FOR ALL TO authenticated
  USING (public.has_staff_permission('inventory.manage'))
  WITH CHECK (public.has_staff_permission('inventory.manage'));

DROP POLICY IF EXISTS "Staff read dispatches" ON public.dispatches;
CREATE POLICY "Staff read dispatches" ON public.dispatches
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('dispatch.view'));

DROP POLICY IF EXISTS "Staff manage dispatches" ON public.dispatches;
CREATE POLICY "Staff manage dispatches" ON public.dispatches
  FOR ALL TO authenticated
  USING (public.has_staff_permission('dispatch.manage'))
  WITH CHECK (public.has_staff_permission('dispatch.manage'));

DROP POLICY IF EXISTS "Staff read audit logs" ON public.audit_logs;
CREATE POLICY "Staff read audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('audit.view'));

DROP POLICY IF EXISTS "Staff manage settings" ON public.business_settings;
CREATE POLICY "Staff manage settings" ON public.business_settings
  FOR ALL TO authenticated
  USING (public.has_staff_permission('settings.manage'))
  WITH CHECK (public.has_staff_permission('settings.manage'));

-- ============================================================================
-- 5. SUPABASE STORAGE BUCKETS & POLICIES
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'public-media',
    'public-media',
    TRUE,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
  ),
  (
    'confidential-docs',
    'confidential-docs',
    FALSE,
    10485760,
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  )
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read public-media" ON storage.objects;
CREATE POLICY "Public read public-media" ON storage.objects
  FOR SELECT USING (bucket_id = 'public-media');

DROP POLICY IF EXISTS "Staff manage public-media" ON storage.objects;
CREATE POLICY "Staff manage public-media" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'public-media' AND (public.has_staff_permission('cms.manage') OR public.has_staff_permission('documents.manage')))
  WITH CHECK (bucket_id = 'public-media' AND (public.has_staff_permission('cms.manage') OR public.has_staff_permission('documents.manage')));

DROP POLICY IF EXISTS "Staff read confidential-docs" ON storage.objects;
CREATE POLICY "Staff read confidential-docs" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'confidential-docs' AND public.has_staff_permission('documents.view'));

DROP POLICY IF EXISTS "Staff manage confidential-docs" ON storage.objects;
CREATE POLICY "Staff manage confidential-docs" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'confidential-docs' AND public.has_staff_permission('documents.manage'))
  WITH CHECK (bucket_id = 'confidential-docs' AND public.has_staff_permission('documents.manage'));
