import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { getServerEnv, isProductionRuntime } from "@backend/config/env.server";
import { assertSupabaseConfiguredForProduction } from "@backend/config/supabase.server";
import { BUSINESS } from "@backend/utils/business";
import { PRODUCTS } from "@backend/utils/catalog";
import { buildVendorSeedPricingConfig } from "@backend/models/pricing";
import { ALL_PERMISSIONS, ROLE_DEFAULT_PERMISSIONS, SYSTEM_ROLES } from "@backend/middlewares/rbac";
import { runInTransaction, type DbClient } from "./sqlite-driver.server";

export const STOREFRONT_FAQS = [
  {
    question: "Do I need to create an account to place a bulk order?",
    answer:
      "No. You can browse products, add items to your cart, and submit an order or bulk quotation request directly as a guest. After submission, you receive an order reference that you can track anytime on our Track Order page using mobile OTP verification.",
  },
  {
    question: "What is the minimum order quantity (MOQ)?",
    answer:
      "For edible oils (Yellow Mustard Oil, Black Mustard Oil, Groundnut Oil, and White Sesame Seed Oil), the minimum wholesale order quantity is 100 litres. Raw seeds and de-oiled cakes do not carry the 100-litre oil restriction.",
  },
  {
    question: "Are the listed product rates inclusive of GST, packaging, and transport?",
    answer:
      "All product rates listed on the website are ex-factory base rates from our Jaipur mill. Applicable GST, packaging charges, and transportation charges are calculated separately and confirmed in your formal quotation before order confirmation.",
  },
  {
    question: "How does quotation approval and order confirmation work?",
    answer:
      "Once you submit an order or bulk quote request, our mill team reviews your quantities, packaging, and delivery location and issues a formal quotation. Your order is confirmed only after you review and accept the latest quotation.",
  },
  {
    question: "What is the estimated delivery timeline?",
    answer:
      "Confirmed orders are targeted for delivery within 7 days, subject to stock availability, packaging readiness, delivery location, and transporter scheduling. Dispatch details including vehicle and LR number are shared once dispatched.",
  },
];

export const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_system INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role_id TEXT NOT NULL REFERENCES roles(id),
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_sessions (
  token_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS login_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_history (
  id TEXT PRIMARY KEY,
  profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  succeeded INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  category_id TEXT NOT NULL REFERENCES product_categories(id),
  short_description TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  main_image_url TEXT NOT NULL DEFAULT '',
  moq TEXT NOT NULL DEFAULT '',
  applications_json TEXT NOT NULL DEFAULT '[]',
  datasheet_url TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  is_featured INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active, archived_at);

CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS packaging_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pack_size TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_specifications (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  spec_key TEXT NOT NULL,
  spec_value TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  customer_code TEXT NOT NULL UNIQUE,
  business_name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL,
  phone_normalized TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Wholesale Distributor',
  notes TEXT NOT NULL DEFAULT '',
  source_enquiry_id TEXT,
  auth_user_id TEXT UNIQUE,
  password_hash TEXT NOT NULL DEFAULT '',
  cart_json TEXT NOT NULL DEFAULT '[]',
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customer_sessions (
  token_hash TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_customers_business ON customers(business_name);
CREATE INDEX IF NOT EXISTS idx_customers_phone_norm ON customers(phone_normalized);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  address_type TEXT NOT NULL CHECK (address_type IN ('billing','shipping')),
  line1 TEXT NOT NULL,
  line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'India',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  enquiry_code TEXT NOT NULL UNIQUE,
  request_id TEXT UNIQUE,
  full_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL,
  phone_normalized TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  buyer_category TEXT NOT NULL DEFAULT '',
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  packaging_preference TEXT NOT NULL DEFAULT '',
  delivery_location TEXT NOT NULL,
  requirements TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'Website',
  request_type TEXT NOT NULL DEFAULT 'rfq' CHECK (request_type IN ('rfq','direct_order')),
  status TEXT NOT NULL DEFAULT 'New' CHECK (
    status IN ('New','Contacted','Requirement Confirmed','Quotation Sent','Negotiation','Won','Lost')
  ),
  lost_reason TEXT NOT NULL DEFAULT '',
  assigned_to TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  next_follow_up_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_enquiries_assigned ON enquiries(assigned_to);

CREATE TABLE IF NOT EXISTS enquiry_notes (
  id TEXT PRIMARY KEY,
  enquiry_id TEXT NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS follow_ups (
  id TEXT PRIMARY KEY,
  enquiry_id TEXT NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  assigned_to TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  scheduled_at TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Completed','Cancelled')),
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS quotations (
  id TEXT PRIMARY KEY,
  quotation_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  enquiry_id TEXT REFERENCES enquiries(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Sent','Accepted','Rejected','Expired')),
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  freight_paise INTEGER NOT NULL DEFAULT 0 CHECK (freight_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
  payment_terms TEXT NOT NULL DEFAULT '',
  validity_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id TEXT PRIMARY KEY,
  quotation_id TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  packaging TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  gst_rate_bps INTEGER NOT NULL DEFAULT 500 CHECK (gst_rate_bps >= 0 AND gst_rate_bps <= 10000),
  line_subtotal_paise INTEGER NOT NULL,
  line_tax_paise INTEGER NOT NULL,
  line_total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  quotation_id TEXT UNIQUE REFERENCES quotations(id) ON DELETE SET NULL,
  source_enquiry_id TEXT REFERENCES enquiries(id) ON DELETE SET NULL,
  request_id TEXT UNIQUE,
  pricing_confirmed INTEGER NOT NULL DEFAULT 0,
  customer_confirmed_at TEXT,
  source TEXT NOT NULL DEFAULT 'Admin',
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (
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
  ),
  payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (payment_status IN ('Unpaid','Partial','Paid')),
  paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (paid_paise >= 0),
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  freight_paise INTEGER NOT NULL DEFAULT 0 CHECK (freight_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
  delivery_address TEXT NOT NULL DEFAULT '',
  billing_address TEXT NOT NULL DEFAULT '',
  current_quotation_version INTEGER NOT NULL DEFAULT 0,
  approved_quotation_version INTEGER,
  expected_delivery_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  packaging TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  gst_rate_bps INTEGER NOT NULL DEFAULT 500,
  line_total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory (
  id TEXT PRIMARY KEY,
  warehouse TEXT NOT NULL,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'product' CHECK (item_type IN ('product','packaging')),
  unit TEXT NOT NULL,
  quantity_milliunits INTEGER NOT NULL DEFAULT 0,
  reorder_level_milliunits INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (warehouse, product_name, item_type, unit)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  inventory_id TEXT NOT NULL REFERENCES inventory(id) ON DELETE CASCADE,
  warehouse TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  delta_milliunits INTEGER NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('receipt','adjustment','dispatch','return')),
  reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dispatches (
  id TEXT PRIMARY KEY,
  dispatch_number TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL REFERENCES orders(id),
  warehouse TEXT NOT NULL DEFAULT '',
  transporter_name TEXT NOT NULL DEFAULT '',
  vehicle_number TEXT NOT NULL DEFAULT '',
  lr_number TEXT NOT NULL DEFAULT '',
  dispatch_date TEXT NOT NULL,
  expected_arrival TEXT,
  delivery_confirmed_at TEXT,
  delivery_notes TEXT NOT NULL DEFAULT '',
  document_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled','In Transit','Delivered')),
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('FSSAI','GST','Datasheet','Quality','Certificate','Dispatch')),
  file_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  is_confidential INTEGER NOT NULL DEFAULT 1,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS website_pages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  eyebrow TEXT NOT NULL DEFAULT '',
  subtitle TEXT NOT NULL DEFAULT '',
  content_json TEXT NOT NULL DEFAULT '{}',
  meta_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  og_title TEXT NOT NULL DEFAULT '',
  og_description TEXT NOT NULL DEFAULT '',
  is_published INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  file_name TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  url TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  alt_text TEXT NOT NULL DEFAULT '',
  folder TEXT NOT NULL DEFAULT 'general',
  uploaded_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS testimonials (
  id TEXT PRIMARY KEY,
  author_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  role_title TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL,
  is_published INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS faqs (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  is_published INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'info',
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS business_settings (
  setting_key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sequences (
  seq_key TEXT PRIMARY KEY,
  current_value INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS order_quotation_revisions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  status TEXT NOT NULL DEFAULT 'Sent' CHECK (
    status IN ('Sent', 'Accepted', 'Changes Requested', 'Rejected', 'Superseded')
  ),
  items_json TEXT NOT NULL DEFAULT '[]',
  subtotal_paise INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
  packaging_paise INTEGER NOT NULL DEFAULT 0 CHECK (packaging_paise >= 0),
  other_charges_paise INTEGER NOT NULL DEFAULT 0 CHECK (other_charges_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  freight_paise INTEGER NOT NULL DEFAULT 0 CHECK (freight_paise >= 0),
  total_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  payment_terms TEXT NOT NULL DEFAULT '',
  validity_date TEXT,
  expected_delivery_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  sent_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  sent_by_name TEXT NOT NULL DEFAULT '',
  customer_response_note TEXT NOT NULL DEFAULT '',
  responded_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (order_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_order_quotation_revisions_order
  ON order_quotation_revisions(order_id, version_number DESC);

CREATE TABLE IF NOT EXISTS order_messages (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('admin', 'customer')),
  sender_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_order_messages_order
  ON order_messages(order_id, created_at ASC);

CREATE TABLE IF NOT EXISTS customer_notifications (
  id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  order_number TEXT NOT NULL DEFAULT '',
  phone_normalized TEXT NOT NULL DEFAULT '',
  email_normalized TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL CHECK (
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
  ),
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms', 'email', 'in_app')),
  recipient TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'skipped_not_configured' CHECK (
    status IN ('sent', 'skipped_not_configured', 'failed')
  ),
  provider_name TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_customer_notifications_order
  ON customer_notifications(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_notifications_customer_read
  ON customer_notifications(customer_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_notifications_phone_read
  ON customer_notifications(phone_normalized, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS guest_otp_challenges (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL DEFAULT 'track_order' CHECK (
    purpose IN ('track_order', 'link_account', 'buyer_login', 'buyer_signup')
  ),
  order_number TEXT NOT NULL DEFAULT '',
  phone_normalized TEXT NOT NULL DEFAULT '',
  email_normalized TEXT NOT NULL DEFAULT '',
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_guest_otp_phone_created
  ON guest_otp_challenges(phone_normalized, created_at DESC);
`;

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const DEFAULT_BUSINESS_PROFILE = {
  legalName: "PRIME FRESH OIL MILLS",
  tradeName: "PRIME FRESH OIL MILLS",
  addressLine1: "Plot 56, Shree Krishna Vihar,",
  addressLine2: "Village Laxminarayanpura, Delhi–Ajmer Express Highway,",
  city: "Jaipur",
  state: "Rajasthan",
  country: "India",
  gstin: "08ABKFP4312R1ZN",
  fssai: "22226067009835",
  phone: BUSINESS.phone,
  email: BUSINESS.email,
  whatsappNumber: "",
  quotationPrefix: "PF-QT",
  orderPrefix: "PF-ORD",
  enquiryPrefix: "PF-ENQ",
  dispatchPrefix: "PF-DSP",
  defaultGstRatePercent: 5,
  defaultPaymentTerms: "To be confirmed per commercial agreement.",
  inventoryWorkflowNote:
    "Inventory and dispatch workflows are configurable. Confirm unit tracking and warehouse rules with operations management.",
  businessHours: "",
  bankAccountName: "",
  bankName: "",
  bankAccountNumber: "",
  bankIfsc: "",
  bankBranch: "",
  upiId: "",
};

export const DEFAULT_HOMEPAGE_CMS = {
  heroEyebrow: "PRIME FRESH OIL MILLS · JAIPUR, RAJASTHAN",
  heroHeadline: "Reliable B2B Supply of Edible Oils, Seeds & De-Oiled Cakes.",
  heroAccent: "Direct from the mill.",
  heroDescription:
    "Wholesale and private-label sourcing partner for edible-oil brands, FMCG companies, food processors, and bulk trade buyers.",
  heroImage: "/images/hero.jpg",
  introEyebrow: "Company Overview",
  introHeading: "From seed selection to bulk dispatch — one dependable mill partner.",
  introBody:
    "Operating from Plot 56, Shree Krishna Vihar, Village Laxminarayanpura on the Delhi–Ajmer Express Highway in Jaipur, Rajasthan, Prime Fresh Oil Mills focuses on B2B supply of edible oils, oilseeds, and de-oiled cakes. Detailed company history and verified production figures can be published directly through the Admin CMS.",
  manufacturingEyebrow: "Manufacturing & Infrastructure",
  manufacturingHeading: "Built for consistent B2B trade fulfilment.",
  manufacturingBody:
    "[Placeholder — awaiting verified mill specifications] Update verified plant machinery, extraction lines, storage tanks, and dispatch bay capacity in Admin → Website Pages → Manufacturing.",
  qualityEyebrow: "Quality & Compliance",
  qualityHeading: "Registered, traceable, and transparent.",
  qualityBody:
    "Prime Fresh Oil Mills operates under registered statutory credentials (GSTIN: 08ABKFP4312R1ZN · FSSAI: 22226067009835). Verified laboratory test standards and downloadable quality certificates can be managed in Admin → Documents & Compliance.",
  industriesEyebrow: "Industries We Serve",
  industriesHeading: "Structured supply for commercial buyers.",
  industriesItems: [
    {
      title: "Edible-Oil & Private-Label Brands",
      description:
        "Bulk edible oils supplied for regional and national brands seeking a dependable milling partner.",
    },
    {
      title: "FMCG & Packaged Food Processors",
      description:
        "Consistent commercial lots of edible oils and cleaned oilseeds for food manufacturing.",
    },
    {
      title: "Wholesale Distributors & Traders",
      description:
        "Scheduled bulk orders and transparent commercial quotations tailored to trade volumes.",
    },
    {
      title: "Feed & Agro-Processing Buyers",
      description:
        "De-oiled mustard cakes supplied directly from the mill for commercial feed and agricultural supply chains.",
    },
  ],
  whyChooseEyebrow: "Why Choose Prime Fresh",
  whyChooseHeading: "Direct communication, verified credentials, clear commercial terms.",
  whyChooseItems: [
    {
      title: "Direct Mill Sourcing",
      description:
        "Work directly with our Jaipur facility along the Delhi–Ajmer Express Highway corridor.",
    },
    {
      title: "Verified Statutory Compliance",
      description:
        "Active GSTIN (08ABKFP4312R1ZN) and FSSAI registration (22226067009835) documented on every quotation.",
    },
    {
      title: "Structured B2B Quotation Workflow",
      description:
        "Submit bulk requirements online and receive itemized GST quotations with clear terms and validity.",
    },
    {
      title: "Flexible Bulk & Private-Label Supply",
      description:
        "Discuss packaging preferences, delivery schedules, and repeat lot requirements with one point of contact.",
    },
  ],
  ctaHeading: "Ready to discuss your bulk requirement?",
  ctaDescription:
    "Send your product, quantity, packaging preference, and delivery location to receive a formal B2B quotation from our sales desk.",
};

export const DEFAULT_INTEGRATIONS = {
  email: {
    enabled: false,
    provider: "Not configured",
    fromAddress: "",
    notifyAdminEmail: BUSINESS.email,
    statusNote:
      "Configure SMTP/API credentials in environment variables to activate automated email notifications.",
  },
  whatsapp: {
    enabled: false,
    phoneNumber: "",
    apiProvider: "Click-to-Chat (Manual)",
    statusNote:
      "WhatsApp Business API credentials not configured. Staff can still open WhatsApp click-to-chat from enquiries.",
  },
  maps: {
    enabled: true,
    embedUrl: "",
    searchUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      "Plot 56, Shree Krishna Vihar, Village Laxminarayanpura, Delhi-Ajmer Express Highway, Jaipur, Rajasthan, India",
    )}`,
    statusNote:
      "Uses Google Maps address search link until a verified coordinate pin / embed URL is saved.",
  },
  analytics: {
    enabled: false,
    provider: "None",
    measurementId: "",
    statusNote: "No third-party analytics script is loaded until configured.",
  },
};

const DEFAULT_PAGES = [
  {
    slug: "about",
    title: "About Prime Fresh Oil Mills",
    eyebrow: "About Us",
    subtitle: "A Jaipur-based edible oil, oilseed, and de-oiled cake B2B supplier.",
    meta_title: "About Us | Prime Fresh Oil Mills",
    meta_description:
      "Learn about Prime Fresh Oil Mills, Jaipur, Rajasthan — GSTIN 08ABKFP4312R1ZN, FSSAI 22226067009835.",
    sections: [
      {
        heading: "Who We Are",
        body: "Prime Fresh Oil Mills operates from Plot 56, Shree Krishna Vihar, Village Laxminarayanpura on the Delhi–Ajmer Express Highway in Jaipur, Rajasthan, India. We supply edible oils, oilseeds, and de-oiled cakes to commercial buyers, edible-oil brands, FMCG processors, and wholesale distributors.",
      },
      {
        heading: "Company Background & Leadership",
        body: "[Editable placeholder — pending verified company history] Add verified founding year, leadership message, and company milestones via Admin → Website Pages → About Us.",
      },
      {
        heading: "Statutory Identity",
        body: "Legal Business Name: PRIME FRESH OIL MILLS\nGSTIN: 08ABKFP4312R1ZN\nFSSAI Registration: 22226067009835\nLocation: Plot 56, Shree Krishna Vihar, Village Laxminarayanpura, Delhi–Ajmer Express Highway, Jaipur, Rajasthan, India.",
      },
    ],
  },
  {
    slug: "manufacturing",
    title: "Manufacturing & Infrastructure",
    eyebrow: "Infrastructure",
    subtitle: "Facility location and operational capabilities at Jaipur, Rajasthan.",
    meta_title: "Manufacturing & Infrastructure | Prime Fresh Oil Mills",
    meta_description:
      "Manufacturing and B2B supply infrastructure at Prime Fresh Oil Mills, Delhi-Ajmer Express Highway, Jaipur.",
    sections: [
      {
        heading: "Strategic Highway Location",
        body: "Located at Plot 56, Shree Krishna Vihar, Village Laxminarayanpura along the Delhi–Ajmer Express Highway in Jaipur, Rajasthan, supporting regional and interstate commercial transport.",
      },
      {
        heading: "Extraction, Milling & Processing Capacity",
        body: "[Editable placeholder — pending verified technical data] Update verified machinery details, daily crushing/extraction capacity, filtration stages, and bulk storage capacity through Admin → Website Pages → Manufacturing & Infrastructure.",
      },
      {
        heading: "Packaging & Dispatch Readiness",
        body: "[Editable placeholder — pending verified packaging lines] Update verified bulk tanker loading, tin/jar filling lines, and warehouse dispatch details in the Admin CMS.",
      },
    ],
  },
  {
    slug: "quality",
    title: "Quality & Compliance",
    eyebrow: "Compliance",
    subtitle: "Statutory registrations, food safety alignment, and quality documentation.",
    meta_title: "Quality & Compliance | Prime Fresh Oil Mills",
    meta_description:
      "FSSAI 22226067009835 and GSTIN 08ABKFP4312R1ZN compliance information for Prime Fresh Oil Mills.",
    sections: [
      {
        heading: "Verified Registrations",
        body: "Prime Fresh Oil Mills holds FSSAI Registration Number 22226067009835 and GSTIN 08ABKFP4312R1ZN. All commercial quotations and tax invoices carry verified business credentials.",
      },
      {
        heading: "Testing & Quality Control Procedures",
        body: "[Editable placeholder — pending verified lab procedures] Publish verified batch testing protocols, moisture/FFA testing parameters, and third-party lab certificates via Admin → Website Pages & Documents.",
      },
    ],
  },
  {
    slug: "industries",
    title: "Industries We Serve",
    eyebrow: "B2B Sectors",
    subtitle: "Tailored commercial supply across food, retail brand, and agro-trade sectors.",
    meta_title: "Industries We Serve | Prime Fresh Oil Mills",
    meta_description:
      "Edible oils, seeds and de-oiled cakes for edible-oil brands, FMCG companies, private-label buyers and traders.",
    sections: [
      {
        heading: "Edible-Oil Brands & Private Label",
        body: "Reliable B2B oil sourcing for brands seeking consistent quality and dependable dispatch schedules under commercial agreements.",
      },
      {
        heading: "FMCG & Food Manufacturing",
        body: "Bulk supply of mustard oil, sesame oil, and oilseeds for commercial kitchens, snacks, condiments, and packaged food manufacturers.",
      },
      {
        heading: "Wholesale Distribution & Agro-Feed Trade",
        body: "Direct trade quantities of seeds and de-oiled mustard cakes for wholesalers, commodity traders, and animal feed suppliers.",
      },
    ],
  },
  {
    slug: "contact",
    title: "Contact Prime Fresh Oil Mills",
    eyebrow: "Contact Us",
    subtitle: "Reach our Jaipur office and sales desk for bulk requirements.",
    meta_title: "Contact Us | Prime Fresh Oil Mills",
    meta_description:
      "Contact Prime Fresh Oil Mills in Jaipur, Rajasthan for bulk edible oil, seed, and de-oiled cake enquiries.",
    sections: [
      {
        heading: "Sales & Trade Desk",
        body: "For wholesale quotations, packaging discussions, and scheduled supply enquiries, submit our Request a Bulk Quote form or contact our Jaipur office directly using the verified phone and email listed on this page.",
      },
      {
        heading: "Business Hours",
        body: "[Editable placeholder — confirm official business hours in Admin → Website Pages → Contact Us]",
      },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy Policy",
    eyebrow: "Legal",
    subtitle: "How Prime Fresh Oil Mills handles B2B enquiry and business contact information.",
    meta_title: "Privacy Policy | Prime Fresh Oil Mills",
    meta_description: "Privacy Policy for Prime Fresh Oil Mills B2B website and enquiry portal.",
    sections: [
      {
        heading: "Information Collected",
        body: "When you submit a bulk quote enquiry, we collect your name, company name, email address, phone number, optional GSTIN, delivery location, and product requirement details solely to respond to your commercial request.",
      },
      {
        heading: "Use & Protection of Business Data",
        body: "Submitted enquiry details are stored securely for our authorized sales and operations staff to prepare quotations, manage orders, and communicate with you. We do not sell or rent customer contact data to third parties.",
      },
      {
        heading: "Policy Review",
        body: "[Editable in Admin → Website Pages → Privacy Policy] Have legal counsel review and update this policy to match your final operational requirements.",
      },
    ],
  },
  {
    slug: "terms",
    title: "Terms & Conditions",
    eyebrow: "Legal",
    subtitle: "Commercial terms governing website usage and B2B quotation requests.",
    meta_title: "Terms & Conditions | Prime Fresh Oil Mills",
    meta_description:
      "Terms and Conditions for Prime Fresh Oil Mills commercial enquiries and quotations.",
    sections: [
      {
        heading: "Quotations & Commercial Offers",
        body: "Product listings on this website are for B2B informational and enquiry purposes. Final pricing, applicable GST, freight charges, packaging, and delivery timelines are governed exclusively by formal written quotations issued by Prime Fresh Oil Mills.",
      },
      {
        heading: "Order Confirmation & Dispatch",
        body: "Orders become binding only upon written confirmation and agreed payment terms. Dispatch schedules are subject to availability, transport arrangements, and statutory documentation.",
      },
      {
        heading: "Jurisdiction",
        body: "[Editable in Admin → Website Pages → Terms & Conditions] Update commercial jurisdiction and legal clauses with your legal advisor via the Admin CMS.",
      },
    ],
  },
];

const SEEDED_MEDIA = [
  {
    file_name: "hero.jpg",
    alt_text: "Prime Fresh Oil Mills golden edible oil visual",
    folder: "hero",
  },
  { file_name: "quality.jpg", alt_text: "Edible oil clarity and quality visual", folder: "brand" },
  { file_name: "emblem.png", alt_text: "Prime Fresh Oil Mills emblem", folder: "brand" },
  { file_name: "yellow-mustard-seeds.jpg", alt_text: "Yellow Mustard Seeds", folder: "products" },
  { file_name: "black-mustard-seeds.jpg", alt_text: "Black Mustard Seeds", folder: "products" },
  { file_name: "groundnut-seeds.jpg", alt_text: "Groundnut Seeds", folder: "products" },
  { file_name: "sesame-seeds.jpg", alt_text: "Sesame Seeds", folder: "products" },
  { file_name: "black-sesame-seeds.jpg", alt_text: "Black Sesame Seeds", folder: "products" },
  { file_name: "yellow-mustard-cake.jpg", alt_text: "Yellow Mustard Cake", folder: "products" },
  { file_name: "black-mustard-cake.jpg", alt_text: "Black Mustard Cake", folder: "products" },
];

export async function initializeSchemaAndSeed(db: DbClient) {
  await db.exec(SQLITE_SCHEMA);

  // Additive column migration for existing local SQLite databases
  const enqCols = await db.all<{ name: string }>("PRAGMA table_info(enquiries)");
  if (!enqCols.some((c) => c.name === "request_type")) {
    await db.exec("ALTER TABLE enquiries ADD COLUMN request_type TEXT NOT NULL DEFAULT 'rfq'");
  }
  const ordCols = await db.all<{ name: string }>("PRAGMA table_info(orders)");
  if (!ordCols.some((c) => c.name === "source_enquiry_id")) {
    await db.exec("ALTER TABLE orders ADD COLUMN source_enquiry_id TEXT");
  }
  if (!ordCols.some((c) => c.name === "billing_address")) {
    await db.exec("ALTER TABLE orders ADD COLUMN billing_address TEXT NOT NULL DEFAULT ''");
  }
  if (!ordCols.some((c) => c.name === "current_quotation_version")) {
    await db.exec(
      "ALTER TABLE orders ADD COLUMN current_quotation_version INTEGER NOT NULL DEFAULT 0",
    );
  }
  if (!ordCols.some((c) => c.name === "approved_quotation_version")) {
    await db.exec("ALTER TABLE orders ADD COLUMN approved_quotation_version INTEGER");
  }

  for (const [name, definition] of [
    ["intake_decision", "TEXT CHECK (intake_decision IN ('Accepted', 'Ignored'))"],
    ["reviewed_at", "TEXT"],
    ["reviewed_by", "TEXT"],
  ]) {
    if (!ordCols.some((column) => column.name === name)) {
      await db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${definition}`);
    }
  }

  // Additive migration for existing local SQLite DBs: expand customer_notifications and
  // guest_otp_challenges with email_normalized + expanded CHECK constraints (preserve all rows!)
  const notifTableRow = await db.get<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='customer_notifications'",
  );
  if (notifTableRow?.sql && !notifTableRow.sql.includes("email_normalized")) {
    await db.exec(`
      ALTER TABLE customer_notifications RENAME TO customer_notifications_legacy;
      CREATE TABLE customer_notifications (
        id TEXT PRIMARY KEY,
        order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
        customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
        order_number TEXT NOT NULL DEFAULT '',
        phone_normalized TEXT NOT NULL DEFAULT '',
        email_normalized TEXT NOT NULL DEFAULT '',
        event_type TEXT NOT NULL CHECK (
          event_type IN (
            'order_received','order_accepted','status_updated',
            'quotation_sent','quotation_revised','quotation_accepted','quotation_rejected','changes_requested',
            'order_confirmed','payment_received','processing_started','ready_for_dispatch',
            'delivery_scheduled','order_dispatched','order_delivered','order_cancelled',
            'enquiry_received','account_welcome','account_otp'
          )
        ),
        channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms', 'email', 'in_app')),
        recipient TEXT NOT NULL DEFAULT '',
        subject TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'skipped_not_configured' CHECK (
          status IN ('sent', 'skipped_not_configured', 'failed')
        ),
        provider_name TEXT NOT NULL DEFAULT '',
        error_message TEXT NOT NULL DEFAULT '',
        is_read INTEGER NOT NULL DEFAULT 0,
        read_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO customer_notifications (
        id, order_id, customer_id, order_number, phone_normalized, email_normalized,
        event_type, channel, recipient, subject, body, status, provider_name, error_message,
        is_read, read_at, created_at
      )
      SELECT
        id, order_id, customer_id, order_number, phone_normalized,
        CASE WHEN channel = 'email' THEN LOWER(TRIM(recipient)) ELSE '' END,
        event_type, channel, recipient, subject, body, status, provider_name, error_message,
        is_read, read_at, created_at
      FROM customer_notifications_legacy;
      DROP TABLE customer_notifications_legacy;
      CREATE INDEX IF NOT EXISTS idx_customer_notifications_order ON customer_notifications(order_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_customer_notifications_customer_read ON customer_notifications(customer_id, is_read, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_customer_notifications_phone_read ON customer_notifications(phone_normalized, is_read, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_customer_notifications_email_read ON customer_notifications(email_normalized, is_read, created_at DESC);
    `);
  }

  const otpTableRow = await db.get<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='guest_otp_challenges'",
  );
  if (otpTableRow?.sql && !otpTableRow.sql.includes("email_normalized")) {
    await db.exec(`
      ALTER TABLE guest_otp_challenges RENAME TO guest_otp_challenges_legacy;
      CREATE TABLE guest_otp_challenges (
        id TEXT PRIMARY KEY,
        purpose TEXT NOT NULL DEFAULT 'track_order' CHECK (
          purpose IN ('track_order', 'link_account', 'buyer_login', 'buyer_signup')
        ),
        order_number TEXT NOT NULL DEFAULT '',
        phone_normalized TEXT NOT NULL DEFAULT '',
        email_normalized TEXT NOT NULL DEFAULT '',
        otp_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        expires_at TEXT NOT NULL,
        verified_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO guest_otp_challenges (
        id, purpose, order_number, phone_normalized, email_normalized,
        otp_hash, attempts, max_attempts, expires_at, verified_at, created_at
      )
      SELECT
        id, purpose, order_number, phone_normalized, '',
        otp_hash, attempts, max_attempts, expires_at, verified_at, created_at
      FROM guest_otp_challenges_legacy;
      DROP TABLE guest_otp_challenges_legacy;
      CREATE INDEX IF NOT EXISTS idx_guest_otp_phone_created ON guest_otp_challenges(phone_normalized, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_guest_otp_email_created ON guest_otp_challenges(email_normalized, purpose, created_at DESC);
    `);
  }

  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_customer_notifications_email_read
      ON customer_notifications(email_normalized, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_guest_otp_email_created
      ON guest_otp_challenges(email_normalized, purpose, created_at DESC);
  `);

  // 1. Seed Roles & Permissions idempotently
  const roleIds = new Map<string, string>();
  for (const role of SYSTEM_ROLES) {
    const existing = await db.get<{ id: string }>("SELECT id FROM roles WHERE name = ?", [
      role.name,
    ]);
    if (existing) {
      roleIds.set(role.name, existing.id);
    } else {
      const id = crypto.randomUUID();
      await db.run("INSERT INTO roles (id, name, description, is_system) VALUES (?, ?, ?, 1)", [
        id,
        role.name,
        role.description,
      ]);
      roleIds.set(role.name, id);
    }
  }

  const permIds = new Map<string, string>();
  for (const perm of ALL_PERMISSIONS) {
    const existing = await db.get<{ id: string }>("SELECT id FROM permissions WHERE code = ?", [
      perm.code,
    ]);
    if (existing) {
      permIds.set(perm.code, existing.id);
    } else {
      const id = crypto.randomUUID();
      await db.run("INSERT INTO permissions (id, code, module, description) VALUES (?, ?, ?, ?)", [
        id,
        perm.code,
        perm.module,
        perm.description,
      ]);
      permIds.set(perm.code, id);
    }
  }

  // Only seed default role_permissions if a role has 0 permissions assigned yet
  for (const [roleName, permCodes] of Object.entries(ROLE_DEFAULT_PERMISSIONS)) {
    const roleId = roleIds.get(roleName);
    if (!roleId) continue;
    const countRow = await db.get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM role_permissions WHERE role_id = ?",
      [roleId],
    );
    if (Number(countRow?.n ?? 0) === 0) {
      for (const code of permCodes) {
        const permId = permIds.get(code);
        if (permId) {
          await db.run(
            "INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)",
            [roleId, permId],
          );
        }
      }
    }
  }

  // 2. Seed Business Settings (only verified facts, never overwriting admin edits)
  const settingsSeeds: [string, unknown][] = [
    ["business_profile", DEFAULT_BUSINESS_PROFILE],
    ["homepage_cms", DEFAULT_HOMEPAGE_CMS],
    ["integrations", DEFAULT_INTEGRATIONS],
  ];
  for (const [key, value] of settingsSeeds) {
    await db.run(
      "INSERT OR IGNORE INTO business_settings (setting_key, value_json) VALUES (?, ?)",
      [key, JSON.stringify(value)],
    );
  }

  await db.run("BEGIN IMMEDIATE");
  try {
    const migration = await db.run(
      "INSERT OR IGNORE INTO business_settings (setting_key,value_json) VALUES ('storefront_faq_import_v1','true')",
    );
    if (migration.changes) {
      for (const [index, { question, answer }] of STOREFRONT_FAQS.entries()) {
        await db.run(
          "INSERT INTO faqs (id,question,answer,category,sort_order) SELECT ?,?,?,'Bulk Ordering',? WHERE NOT EXISTS (SELECT 1 FROM faqs WHERE question=?)",
          [crypto.randomUUID(), question, answer, index + 1, question],
        );
      }
    }
    await db.run("COMMIT");
  } catch (error) {
    await db.run("ROLLBACK");
    throw error;
  }

  // 3. Seed Product Categories (the 3 verified families from existing catalog)
  const catSeeds = [
    {
      legacyKey: "Oils",
      slug: "edible-oils",
      name: "Edible Oils",
      description: "Bulk and private-label edible oils milled in Jaipur.",
      image_url: "/images/quality.jpg",
      sort_order: 1,
    },
    {
      legacyKey: "Seeds",
      slug: "edible-seeds",
      name: "Edible Seeds",
      description: "Commercial oilseeds for food processors, mills, and trade buyers.",
      image_url: "/images/yellow-mustard-seeds.jpg",
      sort_order: 2,
    },
    {
      legacyKey: "Cakes",
      slug: "de-oiled-cakes",
      name: "De-oiled Cakes",
      description: "Mustard oil cakes available for bulk feed and agricultural supply.",
      image_url: "/images/yellow-mustard-cake.jpg",
      sort_order: 3,
    },
  ];
  const categoryIds = new Map<string, string>();
  const existingCatCount = await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM product_categories",
  );
  if (Number(existingCatCount?.n ?? 0) === 0) {
    for (const cat of catSeeds) {
      const id = crypto.randomUUID();
      await db.run(
        "INSERT INTO product_categories (id, slug, name, description, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)",
        [id, cat.slug, cat.name, cat.description, cat.image_url, cat.sort_order],
      );
      categoryIds.set(cat.legacyKey, id);
    }
  } else {
    const rows = await db.all<{ id: string; slug: string }>(
      "SELECT id, slug FROM product_categories",
    );
    for (const cat of catSeeds) {
      const found = rows.find((r) => r.slug === cat.slug);
      if (found) categoryIds.set(cat.legacyKey, found.id);
    }
  }

  // 4. Seed products & initial vendor pricing ONLY if products table is empty (zero fabricated GST/pack/transport rates)
  const existingProductCount = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM products");
  const seededForPricing: { id: string; name: string; family: "Oils" | "Seeds" | "Cakes" }[] = [];
  if (
    Number(existingProductCount?.n ?? 0) === 0 &&
    !(await db.get("SELECT 1 FROM business_settings WHERE setting_key = 'pricing_logistics'"))
  ) {
    for (const item of PRODUCTS) {
      const catId = categoryIds.get(item.cat);
      if (!catId) continue;
      const id = crypto.randomUUID();
      const imageUrl = item.img ? `/images/${item.img}` : "";
      await db.run(
        `INSERT INTO products (
          id, slug, name, category_id, short_description, description,
          main_image_url, moq, applications_json, datasheet_url, is_active, is_featured
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', '', 1, ?)`,
        [
          id,
          slugify(item.name),
          item.name,
          catId,
          item.note,
          `${item.note} Contact Prime Fresh Oil Mills for verified specifications, bulk packaging options, and commercial quotations.`,
          imageUrl,
          item.moq ?? "",
          item.best ? 1 : 0,
        ],
      );
      seededForPricing.push({ id, name: item.name, family: item.cat });
    }
  }

  const existingPricingSetting = await db.get<{ setting_key: string }>(
    "SELECT setting_key FROM business_settings WHERE setting_key = 'pricing_logistics'",
  );
  if (!existingPricingSetting && seededForPricing.length > 0) {
    const initialPricing = buildVendorSeedPricingConfig(seededForPricing);
    await db.run(
      "INSERT OR IGNORE INTO business_settings (setting_key, value_json) VALUES ('pricing_logistics', ?)",
      [JSON.stringify(initialPricing)],
    );
  }

  // 5. Seed CMS Website Pages idempotently
  for (const page of DEFAULT_PAGES) {
    await db.run(
      `INSERT OR IGNORE INTO website_pages (
        id, slug, title, eyebrow, subtitle, content_json,
        meta_title, meta_description, og_title, og_description, is_published
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        crypto.randomUUID(),
        page.slug,
        page.title,
        page.eyebrow,
        page.subtitle,
        JSON.stringify({ sections: page.sections }),
        page.meta_title,
        page.meta_description,
        page.meta_title,
        page.meta_description,
      ],
    );
  }

  // 6. Seed Media Library with existing verified public/images assets
  for (const asset of SEEDED_MEDIA) {
    await db.run(
      `INSERT OR IGNORE INTO media_assets (id, file_name, original_name, url, mime_type, size_bytes, alt_text, folder)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        crypto.randomUUID(),
        asset.file_name,
        asset.file_name,
        `/images/${asset.file_name}`,
        asset.file_name.endsWith(".png") ? "image/png" : "image/jpeg",
        asset.alt_text,
        asset.folder,
      ],
    );
  }
}

export async function withB2BDb<T>(operation: (db: DbClient) => Promise<T>): Promise<T> {
  if (!import.meta.env.DEV || isProductionRuntime()) {
    assertSupabaseConfiguredForProduction();
    throw new Error(
      "Local filesystem storage (.enquiries.local) is disabled in production. All persistent records must use Supabase.",
    );
  }
  return runInTransaction(
    async (db) => {
      return operation(db);
    },
    { init: initializeSchemaAndSeed },
  );
}

export async function nextSequenceNumber(
  db: DbClient,
  seqKey: string,
  prefix: string,
): Promise<string> {
  const year = new Date().getFullYear();
  const key = `${seqKey}:${year}`;
  await db.run(
    "INSERT INTO sequences (seq_key, current_value) VALUES (?, 1) ON CONFLICT(seq_key) DO UPDATE SET current_value = current_value + 1",
    [key],
  );
  const row = await db.get<{ current_value: number }>(
    "SELECT current_value FROM sequences WHERE seq_key = ?",
    [key],
  );
  const num = String(row?.current_value ?? 1).padStart(4, "0");
  return `${prefix}-${year}-${num}`;
}

export function getConfidentialStorageDir(): string {
  const override = getServerEnv("PRIME_FRESH_DB_PATH");
  const base = override ? dirname(override) : join(process.cwd(), ".enquiries.local");
  const dir = join(base, "confidential");
  return dir;
}

export function getUploadsDir(): string {
  return join(process.cwd(), "public", "uploads");
}

export function hasLegacyQuotesDb(): boolean {
  if (!import.meta.env.DEV || isProductionRuntime()) return false;
  return existsSync(join(process.cwd(), ".enquiries.local", "quotes.sqlite"));
}
