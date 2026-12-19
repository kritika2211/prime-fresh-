-- Prime Fresh B2B Portal — Migration 009
-- Email-First Customer Notifications & Buyer Email OTP Authentication
-- Self-contained, additive, and idempotent: safe to run on production databases
-- directly after Migration 006 (even if Migration 007 was not previously applied)
-- and safe to re-run without affecting existing data or RLS policies.

-- ============================================================================
-- 1. EXTEND GUEST_OTP_CHALLENGES FOR EMAIL OTP AUTH & TRACKING
-- ============================================================================

ALTER TABLE public.guest_otp_challenges
  ADD COLUMN IF NOT EXISTS email_normalized TEXT NOT NULL DEFAULT '';

ALTER TABLE public.guest_otp_challenges
  ALTER COLUMN phone_normalized SET DEFAULT '';

ALTER TABLE public.guest_otp_challenges
  DROP CONSTRAINT IF EXISTS guest_otp_challenges_purpose_check;

ALTER TABLE public.guest_otp_challenges
  ADD CONSTRAINT guest_otp_challenges_purpose_check
  CHECK (purpose IN ('track_order', 'link_account', 'buyer_login', 'buyer_signup'));

CREATE INDEX IF NOT EXISTS idx_guest_otp_challenges_email_created
  ON public.guest_otp_challenges (email_normalized, purpose, created_at DESC)
  WHERE email_normalized <> '';

-- Keep OTP table strictly server-side (service_role only — zero anon/authenticated access)
ALTER TABLE public.guest_otp_challenges ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. EXTEND CUSTOMERS WITH NORMALIZED PHONE & EMAIL INDEXES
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
  ON public.customers (phone_normalized)
  WHERE phone_normalized <> '';

CREATE INDEX IF NOT EXISTS idx_customers_email_lower
  ON public.customers (LOWER(TRIM(email)))
  WHERE email IS NOT NULL AND TRIM(email) <> '';

-- ============================================================================
-- 3. EXTEND CUSTOMER_NOTIFICATIONS (SAFE EVEN IF MIGRATION 007 WAS SKIPPED)
-- ============================================================================

ALTER TABLE public.customer_notifications
  ADD COLUMN IF NOT EXISTS order_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS phone_normalized TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email_normalized TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

-- Backfill new metadata columns on any existing rows without modifying existing data
UPDATE public.customer_notifications cn
SET order_number = o.order_number
FROM public.orders o
WHERE cn.order_id = o.id AND cn.order_number = '';

UPDATE public.customer_notifications cn
SET phone_normalized = c.phone_normalized
FROM public.customers c
WHERE cn.customer_id = c.id AND cn.phone_normalized = '' AND c.phone_normalized <> '';

UPDATE public.customer_notifications cn
SET email_normalized = LOWER(TRIM(cn.recipient))
WHERE cn.channel = 'email' AND cn.email_normalized = '' AND COALESCE(TRIM(cn.recipient), '') <> '';

UPDATE public.customer_notifications cn
SET email_normalized = LOWER(TRIM(c.email))
FROM public.customers c
WHERE cn.customer_id = c.id AND cn.email_normalized = '' AND COALESCE(TRIM(c.email), '') <> '';

-- Allow 'in_app' alongside 'whatsapp', 'sms', and 'email'
ALTER TABLE public.customer_notifications
  DROP CONSTRAINT IF EXISTS customer_notifications_channel_check;

ALTER TABLE public.customer_notifications
  ADD CONSTRAINT customer_notifications_channel_check
  CHECK (channel IN ('whatsapp', 'sms', 'email', 'in_app'));

-- Allow all email & in-app lifecycle notification events
ALTER TABLE public.customer_notifications
  DROP CONSTRAINT IF EXISTS customer_notifications_event_type_check;

ALTER TABLE public.customer_notifications
  ADD CONSTRAINT customer_notifications_event_type_check
  CHECK (
    event_type IN (
      'order_received',
      'order_accepted',
      'status_updated',
      'quotation_sent',
      'quotation_revised',
      'quotation_accepted',
      'quotation_rejected',
      'changes_requested',
      'order_confirmed',
      'payment_received',
      'processing_started',
      'ready_for_dispatch',
      'delivery_scheduled',
      'order_dispatched',
      'order_delivered',
      'order_cancelled',
      'enquiry_received',
      'account_welcome',
      'account_otp'
    )
  );

-- Indexes for fast buyer inbox and email/phone notification lookups
CREATE INDEX IF NOT EXISTS idx_customer_notifications_customer_read
  ON public.customer_notifications (customer_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_notifications_phone_read
  ON public.customer_notifications (phone_normalized, is_read, created_at DESC)
  WHERE phone_normalized <> '';

CREATE INDEX IF NOT EXISTS idx_customer_notifications_email_read
  ON public.customer_notifications (email_normalized, is_read, created_at DESC)
  WHERE email_normalized <> '';

-- Re-assert strict tenant-isolated RLS on customer_notifications:
-- Logged-in buyers can ONLY read their own customer_id notifications (never another customer's).
-- Existing staff RLS policies from Migration 006 remain untouched.
ALTER TABLE public.customer_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customer read own notifications" ON public.customer_notifications;
CREATE POLICY "Customer read own notifications" ON public.customer_notifications
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = customer_notifications.customer_id
        AND c.auth_user_id = auth.uid()
        AND c.archived_at IS NULL
    )
  );

-- Immediately refresh PostgREST schema cache so the API recognizes new columns
NOTIFY pgrst, 'reload schema';
