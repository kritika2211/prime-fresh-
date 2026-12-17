-- ============================================================================
-- Prime Fresh Oil Mills — Complete Consolidated Supabase PostgreSQL Schema
-- Includes Migrations 001 through 004 (38 tables, RLS policies, RPCs, storage, seed)
-- Safe & idempotent: uses CREATE TABLE IF NOT EXISTS / DROP POLICY IF EXISTS.
-- ============================================================================

-- >>>>>>>>>>>>>>>>>>>> 001_prime_fresh_b2b_schema.sql <<<<<<<<<<<<<<<<<<<<

-- Prime Fresh Oil Mills — B2B Website + Admin Management System
-- PostgreSQL / Supabase Migration 001: Normalized Schema + Row Level Security (RLS)
-- Note: Apply in Supabase SQL Editor or via Lovable database management.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. STAFF, ROLES & PERMISSIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role_id UUID NOT NULL REFERENCES public.roles(id),
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_sessions (
  token_hash TEXT PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.login_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  succeeded BOOLEAN NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. PRODUCTS, CATEGORIES, IMAGES, PACKAGING & SPECIFICATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  category_id UUID NOT NULL REFERENCES public.product_categories(id),
  short_description TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  main_image_url TEXT NOT NULL DEFAULT '',
  moq TEXT NOT NULL DEFAULT '',
  applications JSONB NOT NULL DEFAULT '[]'::jsonb,
  datasheet_url TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category ON public.products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_active ON public.products(is_active, archived_at);

CREATE TABLE IF NOT EXISTS public.product_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.packaging_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pack_size TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_specifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  spec_key TEXT NOT NULL,
  spec_value TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. CUSTOMERS & ADDRESSES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code TEXT NOT NULL UNIQUE,
  business_name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL,
  gstin TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Wholesale Distributor',
  notes TEXT NOT NULL DEFAULT '',
  source_enquiry_id UUID,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_business ON public.customers(business_name);

CREATE TABLE IF NOT EXISTS public.customer_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  address_type TEXT NOT NULL CHECK (address_type IN ('billing', 'shipping')),
  line1 TEXT NOT NULL,
  line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'India',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 4. ENQUIRIES / RFQS, NOTES & FOLLOW-UPS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_code TEXT NOT NULL UNIQUE,
  request_id UUID UNIQUE,
  full_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL,
  gstin TEXT NOT NULL DEFAULT '',
  buyer_category TEXT NOT NULL DEFAULT '',
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  packaging_preference TEXT NOT NULL DEFAULT '',
  delivery_location TEXT NOT NULL,
  requirements TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'Website',
  status TEXT NOT NULL DEFAULT 'New' CHECK (
    status IN ('New','Contacted','Requirement Confirmed','Quotation Sent','Negotiation','Won','Lost')
  ),
  lost_reason TEXT NOT NULL DEFAULT '',
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  next_follow_up_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_enquiries_status ON public.enquiries(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_enquiries_assigned ON public.enquiries(assigned_to);

CREATE TABLE IF NOT EXISTS public.enquiry_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id UUID NOT NULL REFERENCES public.enquiries(id) ON DELETE CASCADE,
  author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.follow_ups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id UUID NOT NULL REFERENCES public.enquiries(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Completed','Cancelled')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 5. QUOTATIONS & ORDERS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_number TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES public.customers(id),
  enquiry_id UUID REFERENCES public.enquiries(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Sent','Accepted','Rejected','Expired')),
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  freight_paise BIGINT NOT NULL DEFAULT 0 CHECK (freight_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  payment_terms TEXT NOT NULL DEFAULT '',
  validity_date DATE NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quotation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_id UUID NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  packaging TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
  gst_rate_bps INTEGER NOT NULL DEFAULT 500 CHECK (gst_rate_bps >= 0 AND gst_rate_bps <= 10000),
  line_subtotal_paise BIGINT NOT NULL,
  line_tax_paise BIGINT NOT NULL,
  line_total_paise BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES public.customers(id),
  quotation_id UUID UNIQUE REFERENCES public.quotations(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (
    status IN ('Pending','Confirmed','Processing','Ready for Dispatch','Dispatched','Delivered')
  ),
  payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (payment_status IN ('Unpaid','Partial','Paid')),
  paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_paise >= 0),
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  freight_paise BIGINT NOT NULL DEFAULT 0 CHECK (freight_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  delivery_address TEXT NOT NULL DEFAULT '',
  expected_delivery_date DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  packaging TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
  gst_rate_bps INTEGER NOT NULL DEFAULT 500,
  line_total_paise BIGINT NOT NULL
);

-- ============================================================================
-- 6. INVENTORY & DISPATCH
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse TEXT NOT NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'product' CHECK (item_type IN ('product','packaging')),
  unit TEXT NOT NULL,
  quantity_milliunits BIGINT NOT NULL DEFAULT 0,
  reorder_level_milliunits BIGINT NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (warehouse, product_name, item_type, unit)
);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id UUID NOT NULL REFERENCES public.inventory(id) ON DELETE CASCADE,
  warehouse TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  delta_milliunits BIGINT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('receipt','adjustment','dispatch','return')),
  reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dispatches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_number TEXT NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES public.orders(id),
  warehouse TEXT NOT NULL DEFAULT '',
  transporter_name TEXT NOT NULL DEFAULT '',
  vehicle_number TEXT NOT NULL DEFAULT '',
  lr_number TEXT NOT NULL DEFAULT '',
  dispatch_date DATE NOT NULL,
  expected_arrival DATE,
  delivery_confirmed_at TIMESTAMPTZ,
  delivery_notes TEXT NOT NULL DEFAULT '',
  document_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled','In Transit','Delivered')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 7. DOCUMENTS, CMS, MEDIA, TESTIMONIALS, FAQS, NOTIFICATIONS, AUDIT, SETTINGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('FSSAI','GST','Datasheet','Quality','Certificate','Dispatch')),
  file_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  is_confidential BOOLEAN NOT NULL DEFAULT TRUE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.website_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  eyebrow TEXT NOT NULL DEFAULT '',
  subtitle TEXT NOT NULL DEFAULT '',
  content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  meta_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  og_title TEXT NOT NULL DEFAULT '',
  og_description TEXT NOT NULL DEFAULT '',
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  url TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  alt_text TEXT NOT NULL DEFAULT '',
  folder TEXT NOT NULL DEFAULT 'general',
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.testimonials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  role_title TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.faqs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'info',
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS public.business_settings (
  setting_key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
-- Deny anonymous and standard authenticated access to all private business tables.
-- Server-side endpoints authenticate staff sessions and enforce RBAC permissions via service_role.

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'roles','permissions','role_permissions','profiles','staff_sessions','login_history',
    'product_categories','products','product_images','packaging_variants','product_specifications',
    'customers','customer_addresses','enquiries','enquiry_notes','follow_ups',
    'quotations','quotation_items','orders','order_items',
    'inventory','stock_movements','dispatches','documents',
    'website_pages','media_assets','testimonials','faqs',
    'notifications','audit_logs','business_settings'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;

-- Public read-only policies ONLY for explicitly published storefront records
CREATE POLICY "Public read active categories" ON public.product_categories
  FOR SELECT USING (is_active = TRUE);

CREATE POLICY "Public read active products" ON public.products
  FOR SELECT USING (is_active = TRUE AND archived_at IS NULL);

CREATE POLICY "Public read product images" ON public.product_images
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_active = TRUE AND p.archived_at IS NULL
  ));

CREATE POLICY "Public read active packaging" ON public.packaging_variants
  FOR SELECT USING (is_active = TRUE);

CREATE POLICY "Public read product specs" ON public.product_specifications
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_active = TRUE AND p.archived_at IS NULL
  ));

CREATE POLICY "Public read published pages" ON public.website_pages
  FOR SELECT USING (is_published = TRUE);

CREATE POLICY "Public read published testimonials" ON public.testimonials
  FOR SELECT USING (is_published = TRUE);

CREATE POLICY "Public read published faqs" ON public.faqs
  FOR SELECT USING (is_published = TRUE);

CREATE POLICY "Public read non-confidential documents" ON public.documents
  FOR SELECT USING (is_confidential = FALSE);


-- >>>>>>>>>>>>>>>>>>>> 002_supabase_auth_wholesale_and_storage.sql <<<<<<<<<<<<<<<<<<<<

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


-- >>>>>>>>>>>>>>>>>>>> 003_seed_verified_data.sql <<<<<<<<<<<<<<<<<<<<

-- Prime Fresh Oil Mills — Supabase Migration 003
-- Idempotent seed of ONLY verified business credentials, RBAC roles/permissions,
-- the 3 existing product categories, the 9 existing products (no invented prices/specs/MOQs),
-- and editable CMS page skeletons.

-- 1. Roles
INSERT INTO public.roles (name, description, is_system) VALUES
  ('Super Admin', 'Owner / Super Admin with full administrative access across all modules.', TRUE),
  ('Sales Manager', 'Sales Team Lead — manage enquiries, assign staff, customers, quotations, orders, and reports.', TRUE),
  ('Sales Executive', 'Sales Team — manage enquiries, notes, follow-ups, customers, and quotations.', TRUE),
  ('Catalogue Manager', 'Manage products, categories, packaging variants, website CMS, media, FAQs, testimonials, and SEO.', TRUE),
  ('Operations Manager', 'Operations Team — manage orders fulfilment, inventory, stock movements, dispatch, and compliance documents.', TRUE)
ON CONFLICT (name) DO NOTHING;

-- 2. Permissions
INSERT INTO public.permissions (code, module, description) VALUES
  ('dashboard.view', 'Overview', 'View admin dashboard KPIs and charts'),
  ('enquiries.view', 'Sales', 'View B2B enquiries, RFQs, and direct wholesale order requests'),
  ('enquiries.manage', 'Sales', 'Edit enquiries, statuses, notes, and follow-ups'),
  ('enquiries.assign', 'Sales', 'Assign enquiries to staff members'),
  ('customers.view', 'Sales', 'View customer profiles and histories'),
  ('customers.manage', 'Sales', 'Create, edit, and archive customer profiles'),
  ('quotations.view', 'Sales', 'View quotations and download PDFs'),
  ('quotations.manage', 'Sales', 'Create, edit, send, and update quotations'),
  ('orders.view', 'Sales', 'View commercial orders'),
  ('orders.manage', 'Sales', 'Create orders, confirm direct orders, convert quotations, and update status'),
  ('products.view', 'Products & Operations', 'View product catalogue in admin'),
  ('products.manage', 'Products & Operations', 'Create, edit, publish, and archive products, categories, and packaging'),
  ('inventory.view', 'Products & Operations', 'View stock levels and movements'),
  ('inventory.manage', 'Products & Operations', 'Receive stock, adjust inventory, and set reorder alerts'),
  ('dispatch.view', 'Products & Operations', 'View dispatch records'),
  ('dispatch.manage', 'Products & Operations', 'Create dispatches and confirm deliveries'),
  ('cms.view', 'Website Management', 'View website CMS, media, testimonials, FAQs, and SEO'),
  ('cms.manage', 'Website Management', 'Edit homepage, website pages, media library, testimonials, FAQs, and SEO'),
  ('documents.view', 'Business Management', 'View compliance and quality documents'),
  ('documents.manage', 'Business Management', 'Upload and manage compliance documents and confidential files'),
  ('reports.view', 'Business Management', 'View and export business analytics reports'),
  ('staff.manage', 'System', 'Manage staff accounts, roles, and permissions'),
  ('settings.manage', 'System', 'Manage business details, tax, numbering, and integrations'),
  ('audit.view', 'System', 'View system audit logs and login history')
ON CONFLICT (code) DO NOTHING;

-- 3. Default Role -> Permission mappings (only inserts missing pairs)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name = 'Super Admin'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'dashboard.view','enquiries.view','enquiries.manage','enquiries.assign',
  'customers.view','customers.manage','quotations.view','quotations.manage',
  'orders.view','orders.manage','products.view','documents.view','reports.view'
) WHERE r.name = 'Sales Manager'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'dashboard.view','enquiries.view','enquiries.manage',
  'customers.view','customers.manage','quotations.view','quotations.manage',
  'orders.view','products.view'
) WHERE r.name = 'Sales Executive'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'dashboard.view','products.view','products.manage','cms.view','cms.manage','documents.view','documents.manage'
) WHERE r.name = 'Catalogue Manager'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'dashboard.view','orders.view','orders.manage','products.view','customers.view',
  'inventory.view','inventory.manage','dispatch.view','dispatch.manage',
  'documents.view','documents.manage','reports.view'
) WHERE r.name = 'Operations Manager'
ON CONFLICT DO NOTHING;

-- 4. Verified Business Settings
INSERT INTO public.business_settings (setting_key, value_json) VALUES
  ('business_profile', '{
    "legalName": "PRIME FRESH OIL MILLS",
    "tradeName": "PRIME FRESH OIL MILLS",
    "addressLine1": "Plot 56, Shree Krishna Vihar,",
    "addressLine2": "Village Laxminarayanpura, Delhi–Ajmer Express Highway,",
    "city": "Jaipur",
    "state": "Rajasthan",
    "country": "India",
    "gstin": "08ABKFP4312R1ZN",
    "fssai": "22226067009835",
    "phone": "+91 90572 92529",
    "email": "Puneet2garg@gmail.com",
    "whatsappNumber": "",
    "quotationPrefix": "PF-QT",
    "orderPrefix": "PF-ORD",
    "enquiryPrefix": "PF-ENQ",
    "dispatchPrefix": "PF-DSP",
    "defaultGstRatePercent": 5,
    "defaultPaymentTerms": "To be confirmed per commercial agreement.",
    "inventoryWorkflowNote": "Inventory and dispatch workflows are configurable. Confirm unit tracking and warehouse rules with operations management."
  }'::jsonb),
  ('homepage_cms', '{
    "heroEyebrow": "PRIME FRESH OIL MILLS · JAIPUR, RAJASTHAN",
    "heroHeadline": "Reliable B2B Supply of Edible Oils, Seeds & De-Oiled Cakes.",
    "heroAccent": "Direct from the mill.",
    "heroDescription": "Wholesale and private-label sourcing partner for edible-oil brands, FMCG companies, food processors, and bulk trade buyers.",
    "heroImage": "/images/hero.jpg",
    "introEyebrow": "Company Overview",
    "introHeading": "From seed selection to bulk dispatch — one dependable mill partner.",
    "introBody": "Operating from Plot 56, Shree Krishna Vihar, Village Laxminarayanpura on the Delhi–Ajmer Express Highway in Jaipur, Rajasthan, Prime Fresh Oil Mills focuses on B2B supply of edible oils, oilseeds, and de-oiled cakes.",
    "manufacturingEyebrow": "Manufacturing & Infrastructure",
    "manufacturingHeading": "Built for consistent B2B trade fulfilment.",
    "manufacturingBody": "[Editable placeholder — awaiting verified mill specifications] Update verified plant machinery, extraction lines, storage tanks, and dispatch capacity in Admin → Website Pages → Manufacturing.",
    "qualityEyebrow": "Quality & Compliance",
    "qualityHeading": "Registered, traceable, and transparent.",
    "qualityBody": "Prime Fresh Oil Mills operates under registered statutory credentials (GSTIN: 08ABKFP4312R1ZN · FSSAI: 22226067009835). Verified laboratory test standards and downloadable quality certificates can be managed in Admin → Documents & Compliance.",
    "industriesEyebrow": "Industries We Serve",
    "industriesHeading": "Structured supply for commercial buyers.",
    "industriesItems": [
      {"title": "Edible-Oil & Private-Label Brands", "description": "Bulk edible oils supplied for regional and national brands seeking a dependable milling partner."},
      {"title": "FMCG & Packaged Food Processors", "description": "Consistent commercial lots of edible oils and cleaned oilseeds for food manufacturing."},
      {"title": "Wholesale Distributors & Traders", "description": "Scheduled bulk orders and transparent commercial quotations tailored to trade volumes."},
      {"title": "Feed & Agro-Processing Buyers", "description": "De-oiled mustard cakes supplied directly from the mill for commercial feed and agricultural supply chains."}
    ],
    "whyChooseEyebrow": "Why Choose Prime Fresh",
    "whyChooseHeading": "Direct communication, verified credentials, clear commercial terms.",
    "whyChooseItems": [
      {"title": "Direct Mill Sourcing", "description": "Work directly with our Jaipur facility along the Delhi–Ajmer Express Highway corridor."},
      {"title": "Verified Statutory Compliance", "description": "Active GSTIN (08ABKFP4312R1ZN) and FSSAI registration (22226067009835) documented on every quotation."},
      {"title": "Structured B2B Quotation Workflow", "description": "Submit bulk requirements online and receive itemized GST quotations with clear terms and validity."},
      {"title": "Flexible Bulk & Private-Label Supply", "description": "Discuss packaging preferences, delivery schedules, and repeat lot requirements with one point of contact."}
    ],
    "ctaHeading": "Ready to discuss your bulk requirement?",
    "ctaDescription": "Send your product, quantity, packaging preference, and delivery location to receive a formal B2B quotation or submit a direct wholesale order request."
  }'::jsonb),
  ('integrations', '{
    "email": {"enabled": false, "provider": "Not configured", "fromAddress": "", "notifyAdminEmail": "Puneet2garg@gmail.com", "statusNote": "Configure SMTP/API credentials in environment variables to activate automated email notifications."},
    "whatsapp": {"enabled": false, "phoneNumber": "", "apiProvider": "Click-to-Chat (Manual)", "statusNote": "WhatsApp Business API credentials not configured. Staff can open WhatsApp click-to-chat from enquiries."},
    "maps": {"enabled": true, "embedUrl": "", "searchUrl": "https://www.google.com/maps/search/?api=1&query=Plot%2056%2C%20Shree%20Krishna%20Vihar%2C%20Village%20Laxminarayanpura%2C%20Delhi-Ajmer%20Express%20Highway%2C%20Jaipur%2C%20Rajasthan%2C%20India", "statusNote": "Uses Google Maps address search link until a verified coordinate pin / embed URL is saved."},
    "analytics": {"enabled": false, "provider": "None", "measurementId": "", "statusNote": "No third-party analytics script is loaded until configured."}
  }'::jsonb)
ON CONFLICT (setting_key) DO NOTHING;

-- 5. Product Categories
INSERT INTO public.product_categories (slug, name, description, image_url, sort_order, is_active) VALUES
  ('edible-oils', 'Edible Oils', 'Bulk and private-label edible oils milled in Jaipur.', '/images/quality.jpg', 1, TRUE),
  ('edible-seeds', 'Edible Seeds', 'Commercial oilseeds for food processors, mills, and trade buyers.', '/images/yellow-mustard-seeds.jpg', 2, TRUE),
  ('de-oiled-cakes', 'De-oiled Cakes', 'Mustard oil cakes available for bulk feed and agricultural supply.', '/images/yellow-mustard-cake.jpg', 3, TRUE)
ON CONFLICT (slug) DO NOTHING;

-- 6. Existing Verified 9 Products (no fabricated prices, specs, or MOQs)
INSERT INTO public.products (slug, name, category_id, short_description, description, main_image_url, is_active, is_featured)
SELECT v.slug, v.name, c.id, v.note,
  v.note || ' Contact Prime Fresh Oil Mills for verified specifications, bulk packaging options, and commercial quotations.',
  v.img, TRUE, v.featured
FROM (VALUES
  ('yellow-mustard-oil', 'Yellow Mustard Oil', 'edible-oils', 'Our bestselling oil.', '', TRUE),
  ('sesame-oil', 'Sesame Oil', 'edible-oils', 'Available for bulk and private-label enquiries.', '', FALSE),
  ('yellow-mustard-seeds', 'Yellow Mustard Seeds', 'edible-seeds', 'Available for bulk supply enquiries.', '/images/yellow-mustard-seeds.jpg', FALSE),
  ('black-mustard-seeds', 'Black Mustard Seeds', 'edible-seeds', 'Available for bulk supply enquiries.', '/images/black-mustard-seeds.jpg', FALSE),
  ('groundnut-seeds', 'Groundnut Seeds', 'edible-seeds', 'One of our bestsellers.', '/images/groundnut-seeds.jpg', TRUE),
  ('sesame-seeds', 'Sesame Seeds', 'edible-seeds', 'One of our bestsellers.', '/images/sesame-seeds.jpg', TRUE),
  ('black-sesame-seeds', 'Black Sesame Seeds', 'edible-seeds', 'Available for bulk supply enquiries.', '/images/black-sesame-seeds.jpg', FALSE),
  ('yellow-mustard-cake', 'Yellow Mustard Cake', 'de-oiled-cakes', 'De-oiled cake, available for bulk enquiries.', '/images/yellow-mustard-cake.jpg', FALSE),
  ('black-mustard-cake', 'Black Mustard Cake', 'de-oiled-cakes', 'De-oiled cake, available for bulk enquiries.', '/images/black-mustard-cake.jpg', FALSE)
) AS v(slug, name, cat_slug, note, img, featured)
JOIN public.product_categories c ON c.slug = v.cat_slug
ON CONFLICT (slug) DO NOTHING;

-- 7. Default Editable CMS Pages
INSERT INTO public.website_pages (slug, title, eyebrow, subtitle, content_json, meta_title, meta_description, og_title, og_description, is_published) VALUES
  ('about', 'About Prime Fresh Oil Mills', 'About Us', 'A Jaipur-based edible oil, oilseed, and de-oiled cake B2B supplier.',
   '{"sections":[{"heading":"Who We Are","body":"Prime Fresh Oil Mills operates from Plot 56, Shree Krishna Vihar, Village Laxminarayanpura on the Delhi–Ajmer Express Highway in Jaipur, Rajasthan, India."},{"heading":"Company Background & Leadership","body":"[Editable placeholder — pending verified company history] Update in Admin → Website Pages → About Us."}]}'::jsonb,
   'About Us | Prime Fresh Oil Mills', 'About Prime Fresh Oil Mills, Jaipur, Rajasthan — GSTIN 08ABKFP4312R1ZN, FSSAI 22226067009835.', 'About Us | Prime Fresh Oil Mills', 'About Prime Fresh Oil Mills, Jaipur, Rajasthan.', TRUE),
  ('manufacturing', 'Manufacturing & Infrastructure', 'Infrastructure', 'Facility location and operational capabilities at Jaipur, Rajasthan.',
   '{"sections":[{"heading":"Strategic Highway Location","body":"Located at Plot 56, Shree Krishna Vihar, Village Laxminarayanpura along the Delhi–Ajmer Express Highway in Jaipur, Rajasthan."},{"heading":"Extraction & Packaging Capacity","body":"[Editable placeholder — pending verified technical data] Update in Admin → Website Pages → Manufacturing."}]}'::jsonb,
   'Manufacturing & Infrastructure | Prime Fresh Oil Mills', 'Manufacturing and B2B supply infrastructure at Prime Fresh Oil Mills, Jaipur.', 'Manufacturing & Infrastructure | Prime Fresh Oil Mills', 'Manufacturing and infrastructure at Prime Fresh Oil Mills.', TRUE),
  ('quality', 'Quality & Compliance', 'Compliance', 'Statutory registrations, food safety alignment, and quality documentation.',
   '{"sections":[{"heading":"Verified Registrations","body":"Prime Fresh Oil Mills holds FSSAI Registration Number 22226067009835 and GSTIN 08ABKFP4312R1ZN."},{"heading":"Testing & Quality Control","body":"[Editable placeholder — pending verified lab procedures] Publish verified protocols and certificates via Admin → Documents & Compliance."}]}'::jsonb,
   'Quality & Compliance | Prime Fresh Oil Mills', 'FSSAI 22226067009835 and GSTIN 08ABKFP4312R1ZN compliance information.', 'Quality & Compliance | Prime Fresh Oil Mills', 'Quality and compliance details.', TRUE),
  ('industries', 'Industries We Serve', 'B2B Sectors', 'Tailored commercial supply across food, retail brand, and agro-trade sectors.',
   '{"sections":[{"heading":"Edible-Oil Brands & Private Label","body":"Reliable B2B oil sourcing for brands seeking consistent quality and dependable dispatch schedules."},{"heading":"FMCG, Wholesale & Agro-Feed Trade","body":"Bulk supply of edible oils, oilseeds, and de-oiled mustard cakes for food processors, distributors, and feed buyers."}]}'::jsonb,
   'Industries We Serve | Prime Fresh Oil Mills', 'Edible oils, seeds and de-oiled cakes for commercial B2B sectors.', 'Industries We Serve | Prime Fresh Oil Mills', 'B2B sectors served by Prime Fresh Oil Mills.', TRUE),
  ('contact', 'Contact Prime Fresh Oil Mills', 'Contact Us', 'Reach our Jaipur office and sales desk for bulk requirements.',
   '{"sections":[{"heading":"Sales & Trade Desk","body":"Submit an RFQ or Direct Wholesale Order Request online, or contact our Jaipur desk directly."},{"heading":"Business Hours","body":"[Editable placeholder — confirm official business hours in Admin → Website Pages → Contact Us]"}]}'::jsonb,
   'Contact Us | Prime Fresh Oil Mills', 'Contact Prime Fresh Oil Mills in Jaipur, Rajasthan.', 'Contact Us | Prime Fresh Oil Mills', 'Contact Prime Fresh Oil Mills.', TRUE),
  ('privacy', 'Privacy Policy', 'Legal', 'How Prime Fresh Oil Mills handles B2B enquiry and business contact information.',
   '{"sections":[{"heading":"Information Collected","body":"We collect submitted business contact and requirement details solely to respond to commercial enquiries and fulfil orders."},{"heading":"Policy Review","body":"[Editable in Admin → Website Pages → Privacy Policy]"}]}'::jsonb,
   'Privacy Policy | Prime Fresh Oil Mills', 'Privacy Policy for Prime Fresh Oil Mills.', 'Privacy Policy | Prime Fresh Oil Mills', 'Privacy Policy.', TRUE),
  ('terms', 'Terms & Conditions', 'Legal', 'Commercial terms governing website usage and B2B quotation requests.',
   '{"sections":[{"heading":"Quotations & Orders","body":"Final pricing, GST, freight, packaging, and delivery timelines are governed exclusively by formal written quotations and order confirmations issued by Prime Fresh Oil Mills."}]}'::jsonb,
   'Terms & Conditions | Prime Fresh Oil Mills', 'Terms and Conditions for Prime Fresh Oil Mills.', 'Terms & Conditions | Prime Fresh Oil Mills', 'Terms and Conditions.', TRUE)
ON CONFLICT (slug) DO NOTHING;

-- 8. Seed Existing Public Media Assets
INSERT INTO public.media_assets (file_name, original_name, url, mime_type, size_bytes, alt_text, folder) VALUES
  ('hero.jpg', 'hero.jpg', '/images/hero.jpg', 'image/jpeg', 0, 'Prime Fresh Oil Mills golden edible oil visual', 'hero'),
  ('quality.jpg', 'quality.jpg', '/images/quality.jpg', 'image/jpeg', 0, 'Edible oil clarity and quality visual', 'brand'),
  ('emblem.png', 'emblem.png', '/images/emblem.png', 'image/png', 0, 'Prime Fresh Oil Mills emblem', 'brand'),
  ('yellow-mustard-seeds.jpg', 'yellow-mustard-seeds.jpg', '/images/yellow-mustard-seeds.jpg', 'image/jpeg', 0, 'Yellow Mustard Seeds', 'products'),
  ('black-mustard-seeds.jpg', 'black-mustard-seeds.jpg', '/images/black-mustard-seeds.jpg', 'image/jpeg', 0, 'Black Mustard Seeds', 'products'),
  ('groundnut-seeds.jpg', 'groundnut-seeds.jpg', '/images/groundnut-seeds.jpg', 'image/jpeg', 0, 'Groundnut Seeds', 'products'),
  ('sesame-seeds.jpg', 'sesame-seeds.jpg', '/images/sesame-seeds.jpg', 'image/jpeg', 0, 'Sesame Seeds', 'products'),
  ('black-sesame-seeds.jpg', 'black-sesame-seeds.jpg', '/images/black-sesame-seeds.jpg', 'image/jpeg', 0, 'Black Sesame Seeds', 'products'),
  ('yellow-mustard-cake.jpg', 'yellow-mustard-cake.jpg', '/images/yellow-mustard-cake.jpg', 'image/jpeg', 0, 'Yellow Mustard Cake', 'products'),
  ('black-mustard-cake.jpg', 'black-mustard-cake.jpg', '/images/black-mustard-cake.jpg', 'image/jpeg', 0, 'Black Mustard Cake', 'products')
ON CONFLICT (file_name) DO NOTHING;


-- >>>>>>>>>>>>>>>>>>>> 004_factory_operations_and_accounting.sql <<<<<<<<<<<<<<<<<<<<

-- Prime Fresh Oil Mills — Supabase Migration 004
-- Phase 2: Factory Operations & Accounting Tables + Row Level Security (RLS)
-- Additive migration — does NOT modify or drop any existing tables.
-- Run once in Supabase SQL Editor.

-- ============================================================================
-- 1. SUPPLIERS (Seed, Packaging, Transport & Raw Material Vendors)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact_person TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  supply_type TEXT NOT NULL DEFAULT 'Raw Seeds' CHECK (
    supply_type IN ('Raw Seeds', 'Packaging', 'Transport', 'Other')
  ),
  notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_name ON public.suppliers(name);

-- ============================================================================
-- 2. RAW MATERIAL PURCHASES & PURCHASE ITEMS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_number TEXT NOT NULL UNIQUE,
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id),
  bill_number TEXT NOT NULL DEFAULT '',
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  warehouse TEXT NOT NULL DEFAULT 'Jaipur Main Mill',
  subtotal_paise BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_paise >= 0),
  payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (
    payment_status IN ('Unpaid', 'Partial', 'Paid')
  ),
  stock_updated BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchases_date ON public.purchases(purchase_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON public.purchases(supplier_id);

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'product' CHECK (item_type IN ('product', 'packaging')),
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'kg',
  unit_price_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_price_paise >= 0),
  gst_rate_bps INTEGER NOT NULL DEFAULT 500 CHECK (gst_rate_bps >= 0 AND gst_rate_bps <= 10000),
  line_subtotal_paise BIGINT NOT NULL DEFAULT 0,
  line_tax_paise BIGINT NOT NULL DEFAULT 0,
  line_total_paise BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON public.purchase_items(purchase_id);

-- ============================================================================
-- 3. PRODUCTION / CRUSHING BATCHES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.production_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_number TEXT NOT NULL UNIQUE,
  batch_date DATE NOT NULL DEFAULT CURRENT_DATE,
  warehouse TEXT NOT NULL DEFAULT 'Jaipur Main Mill',
  raw_material_name TEXT NOT NULL,
  raw_quantity NUMERIC(14,3) NOT NULL CHECK (raw_quantity > 0),
  raw_unit TEXT NOT NULL DEFAULT 'kg',
  oil_product_name TEXT NOT NULL,
  oil_quantity NUMERIC(14,3) NOT NULL CHECK (oil_quantity >= 0),
  oil_unit TEXT NOT NULL DEFAULT 'litres',
  cake_product_name TEXT NOT NULL DEFAULT '',
  cake_quantity NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (cake_quantity >= 0),
  cake_unit TEXT NOT NULL DEFAULT 'kg',
  stock_updated BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_production_date ON public.production_batches(batch_date DESC, created_at DESC);

-- ============================================================================
-- 4. PAYMENT TRANSACTION LEDGER (Customer Receipts & Supplier Payouts)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  direction TEXT NOT NULL CHECK (direction IN ('received', 'paid')),
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  purchase_id UUID REFERENCES public.purchases(id) ON DELETE SET NULL,
  party_name TEXT NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_mode TEXT NOT NULL DEFAULT 'Bank Transfer' CHECK (
    payment_mode IN ('UPI', 'NEFT/RTGS', 'Bank Transfer', 'Cash', 'Cheque')
  ),
  reference_number TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_date ON public.payment_transactions(payment_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_tx_order ON public.payment_transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_purchase ON public.payment_transactions(purchase_id);

-- ============================================================================
-- 5. BUSINESS EXPENSES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  category TEXT NOT NULL DEFAULT 'Other' CHECK (
    category IN ('Electricity', 'Labour', 'Transport', 'Maintenance', 'Packaging', 'Rent', 'Other')
  ),
  description TEXT NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL DEFAULT 'Bank Transfer' CHECK (
    payment_mode IN ('UPI', 'NEFT/RTGS', 'Bank Transfer', 'Cash', 'Cheque')
  ),
  reference_number TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON public.expenses(expense_date DESC, created_at DESC);

-- ============================================================================
-- 6. GST TAX INVOICES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_due_date DATE,
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  freight_paise BIGINT NOT NULL DEFAULT 0 CHECK (freight_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_order_unique ON public.invoices(order_id);
CREATE INDEX IF NOT EXISTS idx_invoices_date ON public.invoices(invoice_date DESC, created_at DESC);

-- ============================================================================
-- 7. ROW LEVEL SECURITY (RLS) — STRICT STAFF-ONLY ACCESS
-- ============================================================================

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff read suppliers" ON public.suppliers;
CREATE POLICY "Staff read suppliers" ON public.suppliers
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('inventory.view'));

DROP POLICY IF EXISTS "Staff manage suppliers" ON public.suppliers;
CREATE POLICY "Staff manage suppliers" ON public.suppliers
  FOR ALL TO authenticated
  USING (public.has_staff_permission('inventory.manage'))
  WITH CHECK (public.has_staff_permission('inventory.manage'));

DROP POLICY IF EXISTS "Staff read purchases" ON public.purchases;
CREATE POLICY "Staff read purchases" ON public.purchases
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('inventory.view'));

DROP POLICY IF EXISTS "Staff manage purchases" ON public.purchases;
CREATE POLICY "Staff manage purchases" ON public.purchases
  FOR ALL TO authenticated
  USING (public.has_staff_permission('inventory.manage'))
  WITH CHECK (public.has_staff_permission('inventory.manage'));

DROP POLICY IF EXISTS "Staff read purchase_items" ON public.purchase_items;
CREATE POLICY "Staff read purchase_items" ON public.purchase_items
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('inventory.view'));

DROP POLICY IF EXISTS "Staff manage purchase_items" ON public.purchase_items;
CREATE POLICY "Staff manage purchase_items" ON public.purchase_items
  FOR ALL TO authenticated
  USING (public.has_staff_permission('inventory.manage'))
  WITH CHECK (public.has_staff_permission('inventory.manage'));

DROP POLICY IF EXISTS "Staff read production_batches" ON public.production_batches;
CREATE POLICY "Staff read production_batches" ON public.production_batches
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('inventory.view'));

DROP POLICY IF EXISTS "Staff manage production_batches" ON public.production_batches;
CREATE POLICY "Staff manage production_batches" ON public.production_batches
  FOR ALL TO authenticated
  USING (public.has_staff_permission('inventory.manage'))
  WITH CHECK (public.has_staff_permission('inventory.manage'));

DROP POLICY IF EXISTS "Staff read payment_transactions" ON public.payment_transactions;
CREATE POLICY "Staff read payment_transactions" ON public.payment_transactions
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('orders.view'));

DROP POLICY IF EXISTS "Staff manage payment_transactions" ON public.payment_transactions;
CREATE POLICY "Staff manage payment_transactions" ON public.payment_transactions
  FOR ALL TO authenticated
  USING (public.has_staff_permission('orders.manage'))
  WITH CHECK (public.has_staff_permission('orders.manage'));

DROP POLICY IF EXISTS "Staff read expenses" ON public.expenses;
CREATE POLICY "Staff read expenses" ON public.expenses
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('reports.view'));

DROP POLICY IF EXISTS "Staff manage expenses" ON public.expenses;
CREATE POLICY "Staff manage expenses" ON public.expenses
  FOR ALL TO authenticated
  USING (public.has_staff_permission('orders.manage'))
  WITH CHECK (public.has_staff_permission('orders.manage'));

DROP POLICY IF EXISTS "Staff read invoices" ON public.invoices;
CREATE POLICY "Staff read invoices" ON public.invoices
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('orders.view'));

DROP POLICY IF EXISTS "Staff manage invoices" ON public.invoices;
CREATE POLICY "Staff manage invoices" ON public.invoices
  FOR ALL TO authenticated
  USING (public.has_staff_permission('orders.manage'))
  WITH CHECK (public.has_staff_permission('orders.manage'));


-- >>>>>>>>>>>>>>>>>>>> 005_b2b_customer_ordering.sql <<<<<<<<<<<<<<<<<<<<

-- Prime Fresh Oil Mills — Migration 005
-- B2B Website Ordering, Extended Order Statuses & Hardened Customer Access (RLS)
-- Additive & idempotent — preserves all existing customer, enquiry, and order records.
-- Does NOT modify or weaken any existing Staff / Super Admin RLS policies.

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cart_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_customers_auth_user ON public.customers(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_customers_email_lower ON public.customers(lower(email));

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS request_id UUID UNIQUE,
  ADD COLUMN IF NOT EXISTS pricing_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS customer_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'Admin';

CREATE INDEX IF NOT EXISTS idx_orders_customer_created
  ON public.orders(customer_id, created_at DESC);

UPDATE public.orders
SET pricing_confirmed = TRUE
WHERE total_paise > 0 AND pricing_confirmed = FALSE;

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

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatches ENABLE ROW LEVEL SECURITY;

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

NOTIFY pgrst, 'reload schema';


-- >>>>>>>>>>>>>>>>>>>> 006_quotation_revisions_otp_notifications.sql <<<<<<<<<<<<<<<<<<<<

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS billing_address TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS current_quotation_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS approved_quotation_version INTEGER;

CREATE TABLE IF NOT EXISTS public.order_quotation_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  status TEXT NOT NULL DEFAULT 'Sent' CHECK (
    status IN ('Sent', 'Accepted', 'Changes Requested', 'Rejected', 'Superseded')
  ),
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal_paise BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
  packaging_paise BIGINT NOT NULL DEFAULT 0 CHECK (packaging_paise >= 0),
  other_charges_paise BIGINT NOT NULL DEFAULT 0 CHECK (other_charges_paise >= 0),
  discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  freight_paise BIGINT NOT NULL DEFAULT 0 CHECK (freight_paise >= 0),
  total_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  payment_terms TEXT NOT NULL DEFAULT '',
  validity_date DATE,
  expected_delivery_date DATE,
  notes TEXT NOT NULL DEFAULT '',
  sent_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  sent_by_name TEXT NOT NULL DEFAULT '',
  customer_response_note TEXT NOT NULL DEFAULT '',
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_order_quotation_revisions_order
  ON public.order_quotation_revisions(order_id, version_number DESC);

CREATE TABLE IF NOT EXISTS public.order_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('admin', 'customer')),
  sender_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_messages_order
  ON public.order_messages(order_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.customer_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'order_received',
      'quotation_sent',
      'quotation_revised',
      'quotation_accepted',
      'changes_requested',
      'order_confirmed',
      'processing_started',
      'order_dispatched',
      'order_delivered'
    )
  ),
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms', 'email')),
  recipient TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'skipped_not_configured' CHECK (
    status IN ('sent', 'skipped_not_configured', 'failed')
  ),
  provider_name TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customer_notifications_order
  ON public.customer_notifications(order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.guest_otp_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose TEXT NOT NULL DEFAULT 'track_order' CHECK (purpose IN ('track_order', 'link_account')),
  order_number TEXT NOT NULL DEFAULT '',
  phone_normalized TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_otp_phone_created
  ON public.guest_otp_challenges(phone_normalized, created_at DESC);

ALTER TABLE public.order_quotation_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_otp_challenges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff read order_quotation_revisions" ON public.order_quotation_revisions;
CREATE POLICY "Staff read order_quotation_revisions" ON public.order_quotation_revisions
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('orders.view'));

DROP POLICY IF EXISTS "Staff manage order_quotation_revisions" ON public.order_quotation_revisions;
CREATE POLICY "Staff manage order_quotation_revisions" ON public.order_quotation_revisions
  FOR ALL TO authenticated
  USING (public.has_staff_permission('orders.manage'))
  WITH CHECK (public.has_staff_permission('orders.manage'));

DROP POLICY IF EXISTS "Staff read order_messages" ON public.order_messages;
CREATE POLICY "Staff read order_messages" ON public.order_messages
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('orders.view'));

DROP POLICY IF EXISTS "Staff manage order_messages" ON public.order_messages;
CREATE POLICY "Staff manage order_messages" ON public.order_messages
  FOR ALL TO authenticated
  USING (public.has_staff_permission('orders.manage'))
  WITH CHECK (public.has_staff_permission('orders.manage'));

DROP POLICY IF EXISTS "Staff read customer_notifications" ON public.customer_notifications;
CREATE POLICY "Staff read customer_notifications" ON public.customer_notifications
  FOR SELECT TO authenticated
  USING (public.has_staff_permission('orders.view'));

DROP POLICY IF EXISTS "Staff manage customer_notifications" ON public.customer_notifications;
CREATE POLICY "Staff manage customer_notifications" ON public.customer_notifications
  FOR ALL TO authenticated
  USING (public.has_staff_permission('orders.manage'))
  WITH CHECK (public.has_staff_permission('orders.manage'));

DROP POLICY IF EXISTS "Customer read own quotation revisions" ON public.order_quotation_revisions;
CREATE POLICY "Customer read own quotation revisions" ON public.order_quotation_revisions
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

DROP POLICY IF EXISTS "Customer read own order messages" ON public.order_messages;
CREATE POLICY "Customer read own order messages" ON public.order_messages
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

DROP POLICY IF EXISTS "Customer read own notifications" ON public.customer_notifications;
CREATE POLICY "Customer read own notifications" ON public.customer_notifications
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.customers c
      WHERE c.id = customer_id
        AND c.auth_user_id = auth.uid()
        AND c.archived_at IS NULL
    )
  );

NOTIFY pgrst, 'reload schema';

-- Keep the mill's intake decision independent of buyer approval and fulfillment.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SELECT pg_catalog.pg_advisory_xact_lock(804200008);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS intake_decision text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS reviewed_by text;

-- Refuse incompatible columns left by a partial or unrelated migration.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('intake_decision', 'text'::regtype),
      ('reviewed_at', 'timestamptz'::regtype),
      ('reviewed_by', 'text'::regtype)
    ) AS expected(name, data_type)
    JOIN pg_catalog.pg_attribute attribute
      ON attribute.attrelid = 'public.orders'::regclass
      AND attribute.attname = expected.name AND NOT attribute.attisdropped
    WHERE attribute.atttypid <> expected.data_type
  ) THEN
    RAISE EXCEPTION 'Incompatible order review columns. Inspect the production schema before migrating.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_intake_decision_valid_v008'
  ) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_intake_decision_valid_v008
      CHECK (intake_decision IN ('Accepted', 'Ignored')) NOT VALID;
  END IF;
END;
$$;
ALTER TABLE public.orders VALIDATE CONSTRAINT orders_intake_decision_valid_v008;

-- Serialize the initial FAQ import against concurrent FAQ writes.
LOCK TABLE public.faqs IN SHARE ROW EXCLUSIVE MODE;

-- Import the original storefront copy once, preserving edits and deletions on reruns.
WITH first_run AS (
  INSERT INTO public.business_settings (setting_key, value_json)
  VALUES ('storefront_faq_import_v1', 'true'::jsonb)
  ON CONFLICT (setting_key) DO NOTHING RETURNING 1
)
INSERT INTO public.faqs (question, answer, category, sort_order)
SELECT seed.question, seed.answer, 'Bulk Ordering', seed.position
FROM (VALUES
  ('Do I need to create an account to place a bulk order?', 'No. You can browse products, add items to your cart, and submit an order or bulk quotation request directly as a guest. After submission, you receive an order reference that you can track anytime on our Track Order page using mobile OTP verification.', 1),
  ('What is the minimum order quantity (MOQ)?', 'For edible oils (Yellow Mustard Oil, Black Mustard Oil, Groundnut Oil, and White Sesame Seed Oil), the minimum wholesale order quantity is 100 litres. Raw seeds and de-oiled cakes do not carry the 100-litre oil restriction.', 2),
  ('Are the listed product rates inclusive of GST, packaging, and transport?', 'All product rates listed on the website are ex-factory base rates from our Jaipur mill. Applicable GST, packaging charges, and transportation charges are calculated separately and confirmed in your formal quotation before order confirmation.', 3),
  ('How does quotation approval and order confirmation work?', 'Once you submit an order or bulk quote request, our mill team reviews your quantities, packaging, and delivery location and issues a formal quotation. Your order is confirmed only after you review and accept the latest quotation.', 4),
  ('What is the estimated delivery timeline?', 'Confirmed orders are targeted for delivery within 7 days, subject to stock availability, packaging readiness, delivery location, and transporter scheduling. Dispatch details including vehicle and LR number are shared once dispatched.', 5)
) AS seed(question, answer, position)
WHERE EXISTS (SELECT 1 FROM first_run)
  AND NOT EXISTS (SELECT 1 FROM public.faqs f WHERE f.question = seed.question);
-- One transaction updates the parent and all editable product details.
CREATE OR REPLACE FUNCTION public.save_catalog_product(payload jsonb, product_slug text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  product_key uuid;
  array_name text;
BEGIN
  -- This is a complete editor save. Omitted arrays must never erase child rows.
  IF jsonb_typeof(payload) IS DISTINCT FROM 'object'
     OR NOT payload ?& ARRAY['name','categoryId','shortDescription','description',
       'mainImageUrl','moq','applications','datasheetUrl','isActive','isFeatured',
       'additionalImages','specifications','packagingVariants'] THEN
    RAISE EXCEPTION 'A complete product payload is required.' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(btrim(payload->>'name'), '') IS NULL
     OR NULLIF(btrim(product_slug), '') IS NULL
     OR NULLIF(payload->>'categoryId', '') IS NULL
     OR jsonb_typeof(payload->'isActive') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(payload->'isFeatured') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'Invalid product name, slug, category, or visibility.' USING ERRCODE = '22023';
  END IF;
  FOREACH array_name IN ARRAY ARRAY['applications','additionalImages','specifications','packagingVariants'] LOOP
    IF jsonb_typeof(payload->array_name) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION '% must be an array.', array_name USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'applications') AS element
             WHERE jsonb_typeof(element) IS DISTINCT FROM 'string') THEN
    RAISE EXCEPTION 'Applications must contain strings.' USING ERRCODE = '22023';
  END IF;
  FOREACH array_name IN ARRAY ARRAY['additionalImages','specifications','packagingVariants'] LOOP
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->array_name) AS element
               WHERE jsonb_typeof(element) IS DISTINCT FROM 'object') THEN
      RAISE EXCEPTION '% must contain objects.', array_name USING ERRCODE = '22023';
    END IF;
  END LOOP;
  product_key := COALESCE((payload->>'id')::uuid, gen_random_uuid());
  IF payload->>'id' IS NULL THEN
    INSERT INTO public.products(id, slug, name, category_id)
    VALUES (product_key, product_slug, btrim(payload->>'name'), (payload->>'categoryId')::uuid);
  END IF;
  UPDATE public.products SET slug=product_slug, name=btrim(payload->>'name'), category_id=(payload->>'categoryId')::uuid,
    short_description=payload->>'shortDescription', description=payload->>'description',
    main_image_url=payload->>'mainImageUrl', moq=payload->>'moq', applications=payload->'applications',
    datasheet_url=payload->>'datasheetUrl', is_active=(payload->>'isActive')::boolean,
    is_featured=(payload->>'isFeatured')::boolean, updated_at=now()
    WHERE id=product_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product no longer exists.'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(payload->'packagingVariants') AS item
    JOIN public.packaging_variants variant ON variant.id = (item->>'id')::uuid
    WHERE variant.product_id <> product_key
  ) THEN
    RAISE EXCEPTION 'Packaging variant belongs to another product.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.product_images WHERE product_id=product_key;
  INSERT INTO public.product_images(product_id,image_url,alt_text,sort_order)
    SELECT product_key, btrim(item->>'imageUrl'), COALESCE(btrim(item->>'altText'), ''), position-1
    FROM jsonb_array_elements(payload->'additionalImages') WITH ORDINALITY AS t(item,position)
    WHERE btrim(item->>'imageUrl') <> '';
  DELETE FROM public.product_specifications WHERE product_id=product_key;
  INSERT INTO public.product_specifications(product_id,spec_key,spec_value,unit,sort_order)
    SELECT product_key,btrim(item->>'specKey'),btrim(item->>'specValue'),btrim(item->>'unit'),position-1
    FROM jsonb_array_elements(payload->'specifications') WITH ORDINALITY AS t(item,position)
    WHERE btrim(item->>'specKey') <> '' AND btrim(item->>'specValue') <> '';
  DELETE FROM public.packaging_variants WHERE product_id=product_key;
  INSERT INTO public.packaging_variants(id,product_id,name,pack_size,unit,material,notes,is_active)
    SELECT COALESCE((item->>'id')::uuid, gen_random_uuid()), product_key, btrim(item->>'name'),
      btrim(item->>'packSize'), btrim(item->>'unit'), btrim(item->>'material'), btrim(item->>'notes'),
      COALESCE((item->>'isActive')::boolean, true)
    FROM jsonb_array_elements(payload->'packagingVariants') AS item WHERE btrim(item->>'name') <> '';
  RETURN product_key;
END;
$$;
REVOKE ALL ON FUNCTION public.save_catalog_product(jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_catalog_product(jsonb,text) TO service_role;

-- Recheck visibility under a row lock when finalizing a website order.
CREATE OR REPLACE FUNCTION public.check_catalog_order_item() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders WHERE id=NEW.order_id AND source IN ('Guest Website Order','Website Bulk Order')) THEN
    PERFORM 1 FROM public.products WHERE id=NEW.product_id AND is_active AND archived_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product is no longer available.'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_catalog_order_item() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_catalog_order_item() TO service_role;
DROP TRIGGER IF EXISTS check_catalog_order_item ON public.order_items;
CREATE TRIGGER check_catalog_order_item BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.check_catalog_order_item();
NOTIFY pgrst, 'reload schema';
COMMIT;
