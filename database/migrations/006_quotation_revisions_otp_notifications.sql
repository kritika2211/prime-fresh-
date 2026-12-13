-- Prime Fresh Oil Mills — Migration 006
-- Versioned Quotation Approvals, Order Messages, Customer Notification Logs & Guest OTP Verification
-- Additive & idempotent — preserves all existing customer, staff, enquiry, and order records.
-- Does NOT modify or weaken any existing Staff / Super Admin or Customer RLS policies.

-- ============================================================================
-- 1. EXTEND ORDERS WITH BILLING ADDRESS & QUOTATION VERSION TRACKING
-- ============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS billing_address TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS current_quotation_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS approved_quotation_version INTEGER;

-- ============================================================================
-- 2. VERSIONED ORDER QUOTATION REVISIONS (IMMUTABLE AUDIT TRAIL PER VERSION)
-- ============================================================================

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

-- ============================================================================
-- 3. ADMIN <-> CUSTOMER ORDER MESSAGES
-- ============================================================================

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

-- ============================================================================
-- 4. CUSTOMER NOTIFICATION DELIVERY LOG (WHATSAPP / SMS / EMAIL)
-- ============================================================================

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

-- ============================================================================
-- 5. GUEST OTP CHALLENGES (SERVER-ONLY — ZERO PUBLIC OR BUYER RLS POLICIES)
-- ============================================================================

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

-- ============================================================================
-- 6. ROW LEVEL SECURITY (RLS)
-- ============================================================================

ALTER TABLE public.order_quotation_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_otp_challenges ENABLE ROW LEVEL SECURITY;

-- Staff policies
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

-- Registered customer read-only policies (strictly own non-archived records)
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

-- Refresh PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
