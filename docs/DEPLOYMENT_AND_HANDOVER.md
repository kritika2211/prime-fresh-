# Prime Fresh Oil Mills — Permanent Production Deployment & Owner Handover Guide

Complete operational runbook for deploying the **Prime Fresh Oil Mills** B2B platform permanently on **Cloudflare Pages** (or **Cloudflare Workers with Static Assets**), backed by **Supabase** and connected to **GitHub** for automatic deployments.

> **Do NOT use Cloudflare Tunnel (`cloudflared`) or `localhost:8080` for production.** Follow the permanent architecture and steps below.

---

## 1. Project Architecture

Prime Fresh Oil Mills is a unified full-stack SSR + B2B web application:

- **Frontend Framework:** React 19 + TypeScript + Tailwind CSS v4 + TanStack Router / TanStack Start (`@tanstack/react-start`) + Vite 8.
- **Server / Backend Runtime:** TanStack Start Server Functions (`createServerFn`) compiled by **Nitro v3** into Cloudflare's edge runtime (`cloudflare-pages` `_worker.js` on Cloudflare Pages, or `cloudflare-module` Worker with Static Assets on Cloudflare Workers) with `nodejs_compat`.
- **Database, Auth & File Storage:** **Supabase** (`fmjrkcsefixnneqawufz.supabase.co`) — PostgreSQL with Row Level Security (RLS), Supabase Auth (separate staff & optional buyer accounts), and Supabase Storage (`public-media` public bucket + `confidential-docs` private bucket).
- **Separate Backend Server Needed?** **No.** All 50+ server functions, PDF generators (Quotation, Proforma, GST Tax Invoice, Order Confirmation, Payment Receipt, Delivery Challan), rate limiters, OTP verification, and privileged Supabase calls execute directly inside Cloudflare Pages Functions / Cloudflare Workers.
- **Public Routes:**
  - `/` — Homepage, Product Catalogue (fixed 5% GST, pending packaging/transport clearly marked), Guest Bulk Order Checkout, Bulk Quote Form, FAQs, Contact, JSON-LD SEO
  - `/track` — Guest OTP-verified Order Tracking, Quotation Approval / Revisions & PDF Download
  - `/quote/:id` — Direct Bulk Quotation Review Page
  - `/privacy`, `/terms`, `/shipping`, `/refunds` — Legal & Policy Pages
  - `/robots.txt`, `/sitemap.xml` — Search engine directives
- **Admin Route:**
  - `/admin` — Role-Based Access Control (RBAC) Business Management System (`noindex, nofollow`, `private, no-store`)

---

## 2. Hosting Requirements & Accounts Needed

| Account | Tier / Cost | Ownership Recommendation |
|---|---|---|
| **GitHub** | Free (repository already live at `kritika2211/prime-fresh-`) | Transfer or grant admin access to the business owner at handover |
| **Cloudflare** | Free plan supports Cloudflare Pages + Workers + Custom Domain + Free Universal SSL + GitHub auto-deploys | Create under the business owner's email |
| **Supabase** | Existing project (`fmjrkcsefixnneqawufz.supabase.co`); Pro plan recommended before high traffic for automatic daily backups & no pause | Owned by / transferred to the business owner |
| **Domain Registrar** | Official business domain (e.g. Cloudflare Registrar, GoDaddy, Namecheap, BigRock) | Registered in the business owner's name |
| **Email Provider (Resend)** | Free tier (3,000 emails/month) — required for live order & quotation emails | Under owner's business email |
| **SMS / OTP Provider** | MSG91, Fast2SMS, or Twilio — required for live OTP SMS on `/track` (DLT registration applies in India) | Under business GST/entity |
| **WhatsApp Business Cloud API** *(Optional)* | Meta Business Manager — required only if automated WhatsApp messages are desired (click-to-chat WhatsApp works without API keys) | Under business Meta account |
| **Google Search Console** | Free | Under business Google account |

---

## 3. Exact Production Deployment Order

Perform the steps in this exact sequence:

1. **Verify GitHub `main` branch** contains the latest production-ready commit (with Linux-compatible `package.json`, `.nvmrc` = `22`, `public/_headers`, and Cloudflare `env` bridge).
2. **Verify Supabase production readiness** (all 6 migrations applied, RLS active, both storage buckets present, test/dummy orders removed once approved).
3. **Create the Cloudflare Pages project** connected to GitHub `kritika2211/prime-fresh-`.
4. **Configure Cloudflare build settings & compatibility flags** (`NODE_VERSION=22`, `nodejs_compat`, `compatibility_date = 2025-09-01`).
5. **Add all required Production & Preview environment variables** in Cloudflare.
6. **Trigger the initial Cloudflare deployment** and test on the `*.pages.dev` preview URL.
7. **Connect the official business domain & verify SSL/HTTPS** in Cloudflare DNS.
8. **Update `SITE_URL` / `VITE_SITE_URL`, `public/sitemap.xml`, `public/robots.txt`, and Supabase Auth URLs** to the official HTTPS domain, then redeploy.
9. **Configure Email (Resend), SMS OTP, and optional WhatsApp API** credentials in Cloudflare and verify live delivery.
10. **Verify Google Search Console & submit `sitemap.xml`**.
11. **Enable Supabase backups & run the full Production E2E Test Checklist**.
12. **Hand over owner Super Admin credentials, manuals, and account access**.

---

## 4. GitHub Connection Instructions

1. Sign in to **Cloudflare Dashboard** (`https://dash.cloudflare.com`).
2. Go to **Workers & Pages → Create → Pages → Import an existing Git repository**.
3. Click **Connect GitHub**, authorize the Cloudflare Pages GitHub App, and grant access to repository `kritika2211/prime-fresh-`.
4. Select `kritika2211/prime-fresh-` and set:
   - **Production branch:** `main`
   - **Automatic Preview Deployments:** Enabled for non-`main` branches and Pull Requests.
5. From this point onward, every push to `main` automatically runs a clean production build and deploys globally with zero downtime.

---

## 5. Cloudflare Configuration (Production & Preview)

### Recommended Target: **Cloudflare Pages (Full-Stack with Pages Functions)**

Nitro v3 automatically detects `CF_PAGES=1` in Cloudflare Pages CI and compiles both static assets and the `_worker.js` server bundle into `dist/`.

| Setting | Exact Value |
|---|---|
| **Framework preset** | `None` |
| **Build command** | `npm run build` *(or explicitly `npm run build:cf-pages`)* |
| **Build output directory** | `dist` |
| **Root directory** | `/` *(leave blank)* |
| **Node.js version** | Set env var `NODE_VERSION` = `22` *(also pinned in `.nvmrc`)* |
| **Compatibility flags** *(Settings → Functions → Compatibility flags — set for BOTH Production AND Preview)* | `nodejs_compat` |
| **Compatibility date** *(Settings → Functions → Compatibility date — set for BOTH Production AND Preview)* | `2025-09-01` *(must NOT be a future date)* |

### Production vs. Preview Environments
- **Production (`main` branch):** Uses live Supabase credentials, `SITE_URL=https://<your-official-domain>`, and live Resend / SMS / WhatsApp credentials.
- **Preview (feature branches / PRs):** Configure under **Settings → Environment variables → Preview**. Keep `RESEND_API_KEY`, `SMS_API_KEY`, and `WHATSAPP_API_TOKEN` unset in Preview so test orders never accidentally send live SMS/WhatsApp messages to customers.

### Alternative Target: **Cloudflare Workers with Static Assets**
If you choose **Workers & Pages → Create → Import a repository (Workers Builds)** instead of Pages:
- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy` *(reads `.wrangler/deploy/config.json` → `.output/server/wrangler.json`)*
- **Node.js version:** `NODE_VERSION=22`
- Add all server secrets under **Worker → Settings → Variables and Secrets**.

---

## 6. Supabase Production Configuration

### Verified Existing State (`fmjrkcsefixnneqawufz.supabase.co`)
All 6 additive SQL migrations in `database/migrations/` are applied:
1. `001_prime_fresh_b2b_schema.sql` — Core B2B tables, RLS, RBAC roles & permissions
2. `002_supabase_auth_wholesale_and_storage.sql` — Auth profiles & storage buckets
3. `003_seed_verified_data.sql` — Verified business details & catalog
4. `004_factory_operations_and_accounting.sql` — Suppliers, purchases, production, payments, expenses, GST invoices
5. `005_b2b_customer_ordering.sql` — Buyer portal accounts, addresses, cart sync & restricted buyer update RLS
6. `006_quotation_revisions_otp_notifications.sql` — Versioned quotations, order messages, notification logs, server-only `guest_otp_challenges`

### Required Manual Supabase Settings Before Launch
1. **Authentication → URL Configuration:**
   - **Site URL:** `https://<your-official-domain>`
   - **Redirect URLs:** Add `https://<your-official-domain>/**` (and `https://www.<your-official-domain>/**` if using `www`).
   - Remove any temporary `http://localhost:8080` URLs once local development is finished (or keep only if needed for local testing).
2. **Storage Verification:**
   - Confirm bucket `public-media` exists and is **Public** (product photos, public datasheets).
   - Confirm bucket `confidential-docs` exists and is **Private** (PODs, GST/FSSAI compliance vault — streamed strictly via authenticated admin server routes).
3. **RLS Verification:**
   - Confirm RLS is enabled on all tables (`orders`, `customers`, `enquiries`, `profiles`, `audit_logs`, `payment_transactions`, `expenses`, `invoices`, `guest_otp_challenges`, `customer_notifications`, etc.).
   - Never run destructive `DROP TABLE` or `TRUNCATE` scripts in production.
4. **Clear Synthetic Test Data (Only After Owner Approval):**
   - Review any test orders/enquiries in `/admin` and remove only test records prior to live launch.

---

## 7. Required Environment Variables

Configure these in **Cloudflare → Project → Settings → Environment variables** (use **Encrypt / Secret** for all server-only keys). Reference template: `.env.example`.

| Variable | Visibility | Required | Where to Get It / Purpose |
|---|---|---|---|
| `NODE_VERSION` | Build | **Yes** | Set to `22` (required by Vite 8 + Rolldown) |
| `SITE_URL` | Server | **Yes (once domain live)** | Official HTTPS origin with no trailing slash, e.g. `https://primefreshoilmill.com` (used for clickable links in order notifications) |
| `VITE_SITE_URL` | Build + Client | **Yes (once domain live)** | Same official HTTPS origin |
| `SUPABASE_URL` | Server | **Yes** | Supabase → Project Settings → API (`https://fmjrkcsefixnneqawufz.supabase.co`) |
| `VITE_SUPABASE_URL` | Build + Client | **Yes** | Same Supabase Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Build + Client | **Yes** | Supabase → Project Settings → API → Publishable / `anon` key |
| `SUPABASE_SECRET_KEY` | **Server Secret ONLY** | **Yes** | Supabase → Project Settings → API → Secret / `service_role` key (**NEVER prefix with `VITE_`**) |
| `GUEST_SESSION_SECRET` | **Server Secret ONLY** | **Strongly Recommended** | Dedicated 64-char random hex string (`openssl rand -hex 32`) for signing OTP guest tracking cookies |
| `EMAIL_FROM` | Server | For live email | Verified sender address, e.g. `Prime Fresh Oil Mills <orders@yourdomain.com>` |
| `RESEND_API_KEY` | **Server Secret ONLY** | For live email | Resend dashboard API key *(or use `SMTP_WEBHOOK_URL` + `SMTP_API_KEY`)* |
| `SMS_API_URL` | Server | For live SMS OTP | Your SMS gateway HTTP POST endpoint (`{ to, message }`) |
| `SMS_API_KEY` | **Server Secret ONLY** | For live SMS OTP | Bearer / `x-api-key` secret from your SMS provider |
| `WHATSAPP_API_TOKEN` | **Server Secret ONLY** | Optional | Meta WhatsApp Cloud API permanent system user token |
| `WHATSAPP_PHONE_NUMBER_ID` | Server | Optional | Meta WhatsApp Cloud API Phone Number ID *(or set `WHATSAPP_API_URL` for a custom webhook)* |
| `ADMIN_ALERT_EMAIL` | Server | Optional | Override email for new-order / new-enquiry alerts (otherwise uses Admin → Settings) |
| `ADMIN_ALERT_WHATSAPP` | Server | Optional | Override WhatsApp number for admin alerts |
| `ADMIN_ACCESS_KEY` | **Server Secret ONLY** | **Yes, to create the first admin** | At least 32 random characters (`openssl rand -hex 32`). The one-time setup screen asks for it; it also enables emergency key login while set |

> **Security Rule:** Never commit `.env` or `.env.local` to GitHub. Never expose `SUPABASE_SECRET_KEY`, `GUEST_SESSION_SECRET`, `RESEND_API_KEY`, `SMS_API_KEY`, or `WHATSAPP_API_TOKEN` with a `VITE_` prefix.

---

## 8. Domain & SSL/HTTPS Setup

1. In Cloudflare Pages, open **Custom domains → Set up a custom domain**.
2. Enter your root domain (e.g. `primefreshoilmill.com`) and optionally `www.primefreshoilmill.com`.
3. **DNS Setup:**
   - **Best option (Cloudflare DNS):** Add the domain to Cloudflare DNS and update nameservers at your registrar — Cloudflare automatically creates the proxied `CNAME` record for both root and `www`.
   - **External DNS:** Create the exact `CNAME` record Cloudflare displays pointing to `<your-project>.pages.dev`.
4. **SSL/TLS:**
   - In Cloudflare → **SSL/TLS → Overview**, set encryption mode to **Full (strict)**.
   - Under **SSL/TLS → Edge Certificates**, enable **Always Use HTTPS** and **Automatic HTTPS Rewrites**.
5. Once live on HTTPS, update `<loc>` entries in `public/sitemap.xml` and `Sitemap:` in `public/robots.txt` to include your full `https://<your-official-domain>` prefix, commit, and push to `main`.

---

## 9. Email, OTP, SMS & WhatsApp Setup

### Email (Resend — Recommended)
1. Create a Resend account (`https://resend.com`) and add your official domain under **Domains**.
2. Add the SPF, DKIM, and DMARC DNS records Resend provides into Cloudflare DNS and click **Verify**.
3. Create a sending API key, add `RESEND_API_KEY` and `EMAIL_FROM` (`Prime Fresh Oil Mills <orders@yourdomain.com>`) in Cloudflare environment variables, and redeploy.
4. Enable Email Notifications in **Admin → Settings → Business & GST → Configurable Integrations**.

### Guest OTP & Order SMS
1. For Indian mobile numbers, register your sender ID and transactional OTP/order templates on an Indian DLT portal (e.g. Airtel/Jio/Vodafone DLT) via a gateway such as **MSG91**, **Fast2SMS**, or **Twilio**.
2. Point `SMS_API_URL` and `SMS_API_KEY` in Cloudflare to your gateway webhook accepting JSON `{ "to": "91XXXXXXXXXX", "message": "..." }`.
3. Note: In production (`import.meta.env.DEV === false`), `devPreviewOtp` is **strictly disabled** for security — guests MUST receive their 6-digit OTP via configured SMS and/or WhatsApp.

### WhatsApp Business Cloud API *(Optional)*
1. Note: The website's **Chat on WhatsApp** button (`wa.me/919057292529`) works out-of-the-box with zero API setup.
2. For automated order/quotation/OTP WhatsApp messages, create a Meta Developer App with WhatsApp Business Cloud API, verify your business phone number, generate a permanent System User token, and set `WHATSAPP_API_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` in Cloudflare.
3. Verify delivery outcomes in **Admin → Settings → Activity Log → Notification Delivery Logs**.

---

## 10. Google Search Console & Sitemap

1. Open [Google Search Console](https://search.google.com/search-console) and click **Add property → Domain**.
2. Copy the `TXT` verification record and add it to Cloudflare DNS.
3. Click **Verify**.
4. Open **Sitemaps**, submit `https://<your-official-domain>/sitemap.xml`, and verify status is **Success**.
5. Confirm `https://<your-official-domain>/robots.txt` shows `Disallow: /admin` and that `/admin` returns header `X-Robots-Tag: noindex, nofollow`.

---

## 11. Database Backups & Restoration Procedures

1. **Automated Backups:** In **Supabase → Database → Backups**, enable Daily Backups (Pro plan includes daily backups + optional Point-in-Time Recovery).
2. **Manual Logical Backup (Before Major Changes or Handover):**
   ```bash
   # Requires Supabase Direct DB connection string from Supabase -> Project Settings -> Database
   pg_dump "$SUPABASE_DB_URL" \
     --schema=public \
     --no-owner \
     --no-privileges \
     --format=custom \
     --file="prime-fresh-backup-$(date +%Y%m%d).dump"
   ```
3. **Export Business CSV Snapshots:** Monthly export of Customers, Sales, Payments, and Stock CSVs from **Admin → Reports** and **Admin → Customers** for offline accounting archive.
4. **Restoration Procedure:**
   - **Managed restore:** In **Supabase → Database → Backups**, choose the restore point and confirm restoration (note: temporarily puts DB in maintenance mode).
   - **Logical restore to a staging project first (recommended):**
     ```bash
     pg_restore --clean --if-exists --no-owner --dbname="$STAGING_DB_URL" prime-fresh-backup-YYYYMMDD.dump
     ```
     Verify row counts and `/admin` integrity before cutting over.

---

## 12. Production Verification & E2E Testing Checklist

Run this complete walkthrough on the live HTTPS domain (desktop + mobile) before announcing launch:

- [ ] Homepage loads cleanly over HTTPS with valid SSL lock icon and all 11 product photos
- [ ] All category filters fit on mobile without horizontal scrolling. The pricing note and filtered product count remain visible.
- [ ] Product Detail Modal enforces 100L MOQ on edible oils, allows seeds/cakes without 100L restriction, shows **GST (5%)**, **Packaging Charges: To be confirmed**, **Transportation: To be confirmed**, and the admin confirmation notice
- [ ] Add multiple categories to **Order Basket**, verify unit separation (litres vs kg never mixed), verify **Estimated Subtotal (incl. 5% GST)** excludes pending charges
- [ ] Complete **Guest Checkout** (no account required) → unique `PF-ORD-YYYY-XXXX` generated
- [ ] Submit **Ordering in Bulk?** quote form → strictly 10-digit numeric mobile input, success banner shown, fields clear cleanly
- [ ] Open `/admin` → sign in as Super Admin → verify new order & enquiry appear immediately
- [ ] In Admin Orders, enter confirmed Packaging + Transportation charges → verify live recalculated **Final Payable Amount** → send Quotation v1
- [ ] Verify buyer receives notification (check **Settings → Activity Log → Notification Delivery Logs**)
- [ ] Open `/track` → verify OTP flow → review Quotation v1 → download **Quotation PDF** → accept quotation → order becomes **Confirmed**
- [ ] Revise quotation to v2 → confirm v1 becomes Superseded and buyer must approve v2
- [ ] Record customer payment → download **Payment Receipt PDF** → verify balance updates
- [ ] Generate **Proforma PDF**, **Confirmation PDF**, and **GST Tax Invoice PDF**
- [ ] Record dispatch with transporter/LR/E-Way Bill → download **Delivery Challan PDF** → upload & view **Proof of Delivery (POD)**
- [ ] Verify `/privacy`, `/terms`, `/shipping`, `/refunds`, `/robots.txt`, `/sitemap.xml` all load cleanly
- [ ] Verify HTTP security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`) and `X-Robots-Tag: noindex, nofollow` on `/admin`

---

## 13. Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| Build fails with `EBADPLATFORM` on Cloudflare | Platform-specific native package accidentally re-added to `devDependencies` | Keep platform bindings out of `package.json`; rely on `rolldown`'s `optionalDependencies` |
| Build fails with Node version error (`Vite requires Node 20.19+ or 22.12+`) | Cloudflare Pages defaulted to Node 18/20.18 | Set `NODE_VERSION=22` in Cloudflare Environment Variables (and keep `.nvmrc` = `22`) |
| `500` error or `"Supabase server credentials are not configured"` in production | `SUPABASE_URL` / `SUPABASE_SECRET_KEY` missing in Cloudflare Environment Variables, or `nodejs_compat` flag missing | Verify all required vars in Cloudflare **Production** environment, enable `nodejs_compat`, and redeploy |
| Guest OTP never arrives in production | `SMS_API_URL` / `SMS_API_KEY` (or WhatsApp API) not configured | Check **Admin → Settings → Activity Log → Notification Delivery Logs** for exact provider error and configure credentials |
| Product images fail to upload in `/admin` | `public-media` Storage bucket missing or secret key invalid | Verify `public-media` bucket exists in Supabase Storage and `SUPABASE_SECRET_KEY` is valid |
| `404` on `/admin` or `/track` after deploy | Deployed static-only preset instead of full-stack `cloudflare-pages` / `cloudflare-module` | Verify build output directory is `dist` (Pages, with `dist/_worker.js/`) and `nodejs_compat` is enabled |

---

## 14. Rollback Instructions

### Instant Frontend / Server Rollback (Cloudflare — ~10 seconds)
1. Open **Cloudflare Dashboard → Workers & Pages → Prime Fresh → Deployments**.
2. Locate the last known healthy production deployment.
3. Click **`...` → Rollback to this deployment**.
4. Cloudflare switches live traffic back immediately without needing a rebuild.

### Git Code Rollback
```bash
git checkout main
git pull origin main
git revert <bad-commit-sha>
git push origin main
```
Pushing the revert commit triggers a clean automatic Cloudflare production build.

---

## 15. Future Update Procedure

1. Make changes locally in your repository checkout on a feature branch (e.g. `git checkout -b feat/your-update`).
2. Run full verification locally before pushing:
   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   ```
3. Push the feature branch and inspect the automatic **Cloudflare Preview URL** before merging.
4. Merge into `main` (via GitHub Pull Request or fast-forward merge). Cloudflare automatically deploys the verified build to production.
5. Never alter live database tables destructively — write additive, idempotent SQL migrations in `database/migrations/` and back up Supabase before applying any schema update.

---

## 16. Current Production Setup & Docker

### What runs in Cloudflare (read from the account on 2026-12-19)

- **Pages project `prime-fresh`**, connected to GitHub `kritika2211/prime-fresh-`. **Every push to `main` deploys to production**; other branches create preview deployments.
- Domains: `primefreshoilmill.com`, `www.primefreshoilmill.com`, `prime-fresh.pages.dev`.
- DNS zone with the Resend email records, SPF/DKIM/DMARC and Google site verification.
- No Workers, KV, D1 or R2. The database, auth and file storage are in Supabase.
- Preview deployments have only the public Supabase variables. They cannot sign in or take orders until server secrets are added for Preview. Point them at a separate Supabase project, not production.

### Docker (alternative to Cloudflare Pages)

Copy `.env.example` to `.env.production`, fill it in, then:

```bash
docker compose --env-file .env.production up -d --build          # http://127.0.0.1:3000
SITE_DOMAIN=your-domain docker compose --env-file .env.production --profile tls up -d --build
```

The second command adds Caddy with automatic HTTPS; the domain's DNS must point at the server. Sign-in cookies require HTTPS (or `localhost`). Run a single app instance: rate limits are held in memory.

