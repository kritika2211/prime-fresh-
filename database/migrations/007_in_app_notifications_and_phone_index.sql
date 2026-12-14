-- Prime Fresh Oil Mills — Migration 007
-- In-App Customer Notification Centre (Read/Unread State + Full Lifecycle Events)
-- and Indexed Customer Phone Normalization for Scalable Guest Order Tracking
-- Additive & idempotent — preserves all existing customer, staff, enquiry, and order records.
-- Does NOT modify or weaken any existing Staff / Super Admin or Customer RLS policies.

-- ============================================================================
-- 1. INDEXED NORMALIZED 10-DIGIT PHONE ON CUSTOMERS (FOR SCALABLE /track LOOKUPS)
-- ============================================================================

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS phone_normalized TEXT NOT NULL DEFAULT '';

UPDATE public.customers
SET phone_normalized = CASE
  WHEN length(regexp_replace(COALESCE(phone, ''), '\D', '', 'g')) >= 10
    THEN right(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), 10)
  ELSE regexp_replace(COALESCE(phone, ''), '\D', '', 'g')
END
WHERE phone_normalized = '' AND COALESCE(phone, '') <> '';

CREATE INDEX IF NOT EXISTS idx_customers_phone_normalized
  ON public.customers(phone_normalized);

-- ============================================================================
-- 2. EXTEND CUSTOMER_NOTIFICATIONS FOR IN-APP NOTIFICATION CENTRE
-- ============================================================================

ALTER TABLE public.customer_notifications
  ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS phone_normalized TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS order_number TEXT NOT NULL DEFAULT '';

-- Backfill phone_normalized & order_number for any existing notification rows
UPDATE public.customer_notifications cn
SET order_number = o.order_number
FROM public.orders o
WHERE cn.order_id = o.id AND cn.order_number = '';

UPDATE public.customer_notifications cn
SET phone_normalized = c.phone_normalized
FROM public.customers c
WHERE cn.customer_id = c.id AND cn.phone_normalized = '' AND c.phone_normalized <> '';

-- Expand channel CHECK constraint to allow 'in_app'
ALTER TABLE public.customer_notifications
  DROP CONSTRAINT IF EXISTS customer_notifications_channel_check;

ALTER TABLE public.customer_notifications
  ADD CONSTRAINT customer_notifications_channel_check
  CHECK (channel IN ('whatsapp', 'sms', 'email', 'in_app'));

-- Expand event_type CHECK constraint to include all lifecycle events
ALTER TABLE public.customer_notifications
  DROP CONSTRAINT IF EXISTS customer_notifications_event_type_check;

ALTER TABLE public.customer_notifications
  ADD CONSTRAINT customer_notifications_event_type_check
  CHECK (
    event_type IN (
      'order_received',
      'quotation_sent',
      'quotation_revised',
      'quotation_accepted',
      'quotation_rejected',
      'changes_requested',
      'order_confirmed',
      'payment_received',
      'processing_started',
      'order_dispatched',
      'order_delivered',
      'order_cancelled'
    )
  );

CREATE INDEX IF NOT EXISTS idx_customer_notifications_customer_read
  ON public.customer_notifications(customer_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_notifications_phone_read
  ON public.customer_notifications(phone_normalized, is_read, created_at DESC);

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
