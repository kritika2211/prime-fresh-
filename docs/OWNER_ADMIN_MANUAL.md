# Prime Fresh Oil Mills — Owner Admin Usage Manual

A simple, everyday guide to running the Prime Fresh B2B Website & Admin Panel (`/admin`).

---

## 1. Signing In
1. Open `https://your-domain.com/admin` (or `http://localhost:8080/admin` locally).
2. Enter your **Admin Email** and **Password** and click **Sign In**.
3. To leave securely when done, click **Sign out** in the top-right corner.

---

## 2. Understanding Your Main Dashboard
When you sign in, you see 4 headline numbers and everything needing your attention today:
1. **New Enquiries** — Bulk quote requests waiting for your reply.
2. **Active Orders** — Orders waiting for pricing, confirmation, processing, or dispatch.
3. **Pending Payments** — Total money still to be collected from confirmed orders.
4. **Available Stock** — Current stock items and low-stock alerts.

Below that:
- **Needs Attention** lists urgent items — click any item to open it directly.
- **4 Quick Actions:** `View Enquiries`, `View Orders`, `Update Stock`, and `Record Payment`.
- **Left Sidebar:** Gives 1-click access to `Dashboard`, `Customers`, `Quotations`, `Deliveries`, `Purchases`, `Production Records`, `Suppliers`, `Pricing & Delivery`, `Products & Packaging`, `Reports`, `Settings`, and `Open Website`.

---

## 3. Handling Customer Enquiries & Bulk Quotes
1. Click **View Enquiries** (or open from Dashboard).
2. Use the simple top tabs (`All`, `New`, `Quote Sent`, `Converted`) or Search to find a buyer.
3. Click an enquiry to view buyer contact details, product, quantity, packaging, and delivery city.
4. You can:
   - Save the buyer to your **Customers** directory,
   - Add follow-up notes or schedule a reminder,
   - Click **Create Quotation** to send a formal price offer, or
   - Click **Export** to download Enquiries to Excel/CSV.

**Sharing a quote page:** open the enquiry and press **Copy quote link**. Customers can only open their quote with this link; the enquiry reference number alone no longer works, because reference numbers are easy to guess.

---

## 4. Managing Orders & Sending Quotations
1. Click **View Orders** (or select an order from Dashboard).
2. Use the tabs (`All Orders`, `Needs Price / Review`, `In Progress`, `Completed`) or search by order number, customer, phone, or date.
3. **To quote or revise prices on an incoming website order:**
   - Click **Send Quotation** (or **Revise Quotation v2+** if revising).
   - Confirm or adjust per-unit rates, packaging charges, GST %, freight, discount, and expected delivery date.
   - Click **Send Quotation** — the buyer can review and click **Accept**, **Request Changes**, or **Reject** online at `/track`.
   - Orders become **Confirmed** only after the latest quotation is accepted (or if you click **Mark Confirmed** after phone confirmation).
4. **Downloadable Order Documents:**
   - Click **Proforma PDF** on any priced order to send a Proforma Invoice before advance payment.
   - Click **Dispatch Order** once ready to ship.
   - Click **Record Payment** when money arrives.

---

## 5. Updating Prices, GST, Packaging & Delivery Charges
1. Click **Pricing & Delivery** in the left sidebar.
2. You will see a clean list of all products with their current ex-factory rate and status.
3. Click **Edit** next to any product to update:
   - **Ex-Factory Price (₹)** & **Unit** (`Per Litre` / `Per Kg`)
   - **GST (%)** *(leave blank if not finalized yet)*
   - **Min. Order Quantity** *(100 litres for Edible Oils)*
   - **Availability** (`Available`, `Limited Stock`, `Out of Stock`)
   - **Packaging Options & Per-Pack Prices** (1L bottle, 5L jar, 15L tin, 200L drum, 25 kg / 50 kg bags)
4. Switch to **Delivery Charges** to set transport rates by state or PIN code, or **Delivery Time & GST** for default delivery window.
5. Click **Save Changes**. Updates appear in the public product catalogue.

---

## 6. Factory Stock, Purchases & Production
- **Stock:** Click **Update Stock** to add or deduct oil, seed, cake, or packaging stock and set low-stock alerts.
- **Suppliers:** Add your raw seed, tin/drum packaging, and transport suppliers under **Suppliers**.
- **Purchases:** Record raw material bills under **Purchases** — tick **Update Stock** to add incoming stock automatically.
- **Production Records:** Log crushing batches (raw seeds used → oil + de-oiled cake produced) under **Production Records** to update raw & finished stock in one step.

---

## 7. Dispatch & Deliveries
1. Click **Deliveries** in the left sidebar (or click **Dispatch Order** on an order).
2. Enter Transporter Name, Vehicle Number, LR / Bilty Number, optional **E-Way Bill No.**, and Dispatch Date.
3. Click **Save Dispatch** (automatically deducts order stock once if checked).
4. On any dispatch row:
   - Click **Challan PDF** to print/share the official Delivery Challan.
   - Click **Upload POD** to attach a signed Proof of Delivery photo or PDF (and **View POD** anytime).
   - Click **Confirm Delivery** once unloaded at the buyer's location.

---

## 8. Payments, GST Invoices & Expenses
Click **Record Payment** (from Dashboard) to open the Money screen:
- **Money Customers Owe:** Click **Record Payment** next to any unpaid/partially paid order, enter amount, mode (`UPI`, `NEFT/RTGS`, `Bank Transfer`, `Cash`, `Cheque`) and UTR/Reference ID. Balances update automatically.
- **Money We Owe Suppliers:** Track and record supplier bill payments.
- **Business Expenses:** Log electricity, labour, transport, maintenance, packaging, or rent expenses.
- **GST Invoices:** Click **Create GST Invoice** from any confirmed order and click **Invoice PDF** to download.
- **Payment History:** View all received & paid transactions and click **PDF** to download an official **Payment Receipt PDF**.

---

## 9. Reports & Settings
- **Reports:** Switch cleanly between **Sales**, **Pending Payments**, **Stock**, and **Purchases & Expenses**. Every table has a **CSV** download button for Excel/accountant sharing.
- **Settings → Business & GST:** Update company phone, email, business hours, default payment terms, and **Bank Account / IFSC / UPI Details** (which automatically print on Quotations, Proforma Invoices, and GST Tax Invoices).
- **Settings → Documents:** Upload FSSAI licences, GST certificates, or lab test reports.
- **Settings → Staff & Access:** Add staff accounts and control exactly which screens each role can view or edit.
- **Settings → Activity Log:** View a complete audit trail of all admin actions.
