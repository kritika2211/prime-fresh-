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
