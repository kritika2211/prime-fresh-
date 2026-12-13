# Prime Fresh Oil Mills — Deployment, Security & Handover Guide

Technical checklist for deploying the Prime Fresh B2B platform to production and completing final owner handover.

---

## 1. Architecture Summary
- **Stack:** TanStack Start (React 19 + TypeScript + Vite 8 + Nitro SSR) + Supabase (PostgreSQL + Auth + Storage + RLS)
- **Public Routes:**
  - `/` — Storefront Homepage, Product Catalogue, Catalogue PDF Download, Bulk Quote Form, FAQs, Contact
  - `/track` — Guest OTP-Verified Order Tracking & Quotation Approval
  - `/quote/:id` — Direct Bulk Quotation Review & Accept/Reject/Revise Page
  - `/privacy`, `/terms`, `/shipping`, `/refunds` — Legal & Policy Pages
  - `/robots.txt`, `/sitemap.xml` — Search Engine Directives
- **Admin Route:**
  - `/admin` — Role-Protected B2B Management System (disallowed from search indexing)

---

## 2. Database Setup (Supabase)
All 6 SQL migrations live in `database/migrations/` and are idempotent/non-destructive:
1. `001_prime_fresh_b2b_schema.sql` — Core B2B tables, RLS, RBAC roles & permissions
2. `002_supabase_auth_wholesale_and_storage.sql` — Supabase Auth profiles & storage buckets
3. `003_seed_verified_data.sql` — Verified Prime Fresh business info & base catalog
4. `004_factory_operations_and_accounting.sql` — Suppliers, purchases, production, payments, expenses, GST invoices
5. `005_b2b_customer_ordering.sql` — Optional buyer portal accounts, saved addresses & cart sync
6. `006_quotation_revisions_otp_notifications.sql` — Versioned quotation revisions, order messages, notification logs, server-only OTP challenges

Reference seed: `database/seeds/002_vendor_pricing_and_catalog.sql`.

---

## 3. Production Environment Variables
Set these in your hosting dashboard (Cloudflare Pages, Vercel, or Render). **Never commit `.env.local` to Git.**

| Variable | Visibility | Required | Purpose |
|---|---|---|---|
| `SUPABASE_URL` | Server | Yes | Supabase project URL (`https://xxxx.supabase.co`) |
| `VITE_SUPABASE_URL` | Client + Server | Yes | Same Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client + Server | Yes | Supabase publishable / anon key |
| `SUPABASE_SECRET_KEY` | **Server Only** | Yes | Supabase secret / service-role key (never prefix with `VITE_`) |
| `EMAIL_FROM` | Server | For live email | Verified sender email address |
| `RESEND_API_KEY` | Server | For live email | Resend API key (or use `SMTP_WEBHOOK_URL` + `SMTP_API_KEY`) |
| `SMS_API_URL` & `SMS_API_KEY` | Server | For live OTP SMS | SMS gateway endpoint & key (e.g. MSG91 / Twilio) |
| `WHATSAPP_API_TOKEN` & `WHATSAPP_PHONE_NUMBER_ID` | Server | Optional | Meta WhatsApp Cloud API automated alerts |

---

## 4. Build & Deployment Commands
```bash
# Install dependencies
npm install

# Type-check & run full automated test suite
npx tsc --noEmit
npm test

# Production build (outputs client + Nitro server to .output/)
npm run build
```

Recommended production hosts:
- **Cloudflare Workers / Pages:** Nitro generates `.output/server/wrangler.json` automatically; deploy via `npx nitro deploy --prebuilt` or GitHub integration.
- **Vercel / Render / Node VPS:** Connect the GitHub repository (`main` branch), configure build command `npm run build`, add all required environment variables, and attach your custom domain with SSL/HTTPS enabled.

After connecting the live domain:
1. Update `<loc>` URLs in `public/sitemap.xml` and `Sitemap:` in `public/robots.txt` to your production domain (e.g., `https://primefreshoilmills.com`).
2. Add your production domain to **Supabase → Authentication → URL Configuration** (`Site URL` and `Redirect URLs`).
3. Verify your domain in **Google Search Console** and submit `/sitemap.xml`.

---

## 5. Backups & Security Verification
- **Database Backups:** Enable scheduled daily backups in **Supabase → Database → Backups**, and download a manual SQL export (`pg_dump`) at handover.
- **Security Controls Active:**
  - Server-side RBAC + PostgreSQL Row Level Security (RLS) on all tables
  - `guest_otp_challenges` has zero public/buyer RLS policies (server-only)
  - CSRF protection enabled on all TanStack server functions
  - Sliding-window rate limiting on public bulk quote, order, and OTP routes
  - Zod schema validation on all API inputs
  - Zero server secrets in `.output/public` client bundle

---

## 6. Final Owner Handover Sign-Off Checklist
- [ ] Domain registered and DNS/SSL active under owner's account
- [ ] Hosting account & Supabase project transferred/owned by business
- [ ] Production `.env` variables configured (Supabase + live Email/SMS keys)
- [ ] Owner's GST %, packaging charges, delivery zones, and Bank/UPI details entered in `/admin`
- [ ] Final Super Admin account created for owner and any temporary/test accounts removed
- [ ] All synthetic test enquiries/orders cleared from Supabase
- [ ] End-to-end live test completed on mobile & desktop (browse → cart → guest order → OTP track → admin quote → customer accept → invoice PDF → dispatch challan PDF → payment receipt PDF)
- [ ] GitHub repository access, Owner Admin Manual (`docs/OWNER_ADMIN_MANUAL.md`), and initial DB backup handed over
