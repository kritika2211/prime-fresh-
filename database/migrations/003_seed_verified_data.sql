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
