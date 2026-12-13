# Prime Fresh Oil Mills — Database Architecture

PostgreSQL database hosted on **Supabase** (`fmjrkcsefixnneqawufz.supabase.co`).

## Files
- `schema.sql` — Complete consolidated SQL file combining all migrations (`001`–`005`), ready for full-schema reference or fresh environment setup.
- `migrations/001_prime_fresh_b2b_schema.sql` — Core B2B tables (Staff/RBAC, Catalog, Customers, Enquiries, Quotations, Orders, Inventory, Dispatches, CMS, Documents, Settings, Audit Logs) + baseline RLS.
- `migrations/002_supabase_auth_wholesale_and_storage.sql` — Supabase Auth linkage, atomic sequence RPC (`next_sequence_number`), granular staff RBAC RLS policies, and Storage buckets (`public-media`, `confidential-docs`).
- `migrations/003_seed_verified_data.sql` — Verified business profile, 5 system roles, 24 permissions, 3 product categories, 9 core products, and 7 published CMS pages.
- `migrations/004_factory_operations_and_accounting.sql` — Factory operations & accounting tables (`suppliers`, `purchases`, `purchase_items`, `production_batches`, `payment_transactions`, `expenses`, `invoices`) + strict staff-only RLS.
- `migrations/005_b2b_customer_ordering.sql` — B2B website bulk ordering extensions (`customers.auth_user_id`, `customers.cart_json`, `orders.request_id`, `orders.pricing_confirmed`, `orders.customer_confirmed_at`, `orders.source`, expanded `orders.status` CHECK constraint) + strict per-customer RLS policies.

## Security Model
- **Row Level Security (RLS)** is enabled on all 38 tables.
- Public (Publishable Key) access is strictly limited to published catalog/CMS tables (`products`, `product_categories`, `website_pages`, `faqs`, `testimonials`).
- All private operational and financial tables require either an authenticated staff user with matching `has_staff_permission(...)` or server-side privileged access (`SUPABASE_SECRET_KEY`, never exposed to browser code).
