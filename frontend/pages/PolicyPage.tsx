import { ArrowLeft } from "lucide-react";
import { useBusiness } from "@frontend/services/business-context";

export type PolicySlug = "privacy" | "terms" | "shipping" | "refunds";

type PolicyDoc = {
  eyebrow: string;
  title: string;
  intro: string;
  sections: { heading: string; body: string[] }[];
};

const policies = (business: ReturnType<typeof useBusiness>): Record<PolicySlug, PolicyDoc> => ({
  privacy: {
    eyebrow: "Legal & Compliance",
    title: "Privacy Policy",
    intro: `This Privacy Policy explains how ${business.legalName} collects, uses, and protects the business and contact information you submit when browsing our website, requesting a bulk quotation, or placing a B2B order.`,
    sections: [
      {
        heading: "1. Information We Collect",
        body: [
          "When you submit a bulk order request, request a quotation, or create an optional buyer account, we collect your business/company name, contact person name, mobile number, email address, GSTIN (where provided), billing and delivery addresses, and product order specifications.",
          "If you place an order as a guest, no account password is required. Only the details necessary to process, quote, dispatch, and invoice your commercial order are collected.",
        ],
      },
      {
        heading: "2. How We Use Your Information",
        body: [
          "We use your details solely to prepare formal quotations, confirm pricing and packaging availability, coordinate dispatch and logistics, issue GST-compliant invoices and receipts, verify order ownership via OTP when tracking orders, and respond to commercial enquiries.",
          "We do not sell, rent, or trade buyer contact details to third-party marketing brokers.",
        ],
      },
      {
        heading: "3. Data Storage & Security",
        body: [
          "Order records, customer profiles, and quotations are stored in access-controlled databases with role-based staff permissions and row-level isolation so buyers can only access their own orders.",
        ],
      },
      {
        heading: "4. Your Rights & Contact",
        body: [
          `To request correction or deletion of your contact records, or for any privacy questions, contact ${business.legalName} at ${business.email} or ${business.phone}.`,
        ],
      },
    ],
  },
  terms: {
    eyebrow: "Legal & Compliance",
    title: "Terms & Conditions of Sale",
    intro: `These commercial terms govern wholesale enquiries, quotations, and bulk orders placed with ${business.legalName} (GSTIN: ${business.gstin} · FSSAI: ${business.fssai}).`,
    sections: [
      {
        heading: "1. Commercial Quotations & Order Confirmation",
        body: [
          `Submitting a bulk order request or quotation enquiry through this website does not constitute a binding contract until ${business.tradeName} reviews availability, issues a formal quotation with confirmed pricing, applicable GST, packaging, and freight charges, and the buyer accepts the latest quotation.`,
          "If pricing, packaging, or freight is revised prior to confirmation, the latest quotation version supersedes all earlier versions and requires buyer acceptance.",
        ],
      },
      {
        heading: "2. Ex-Factory Pricing, Taxes & Minimum Order Quantities",
        body: [
          "Product rates displayed on the website are ex-factory base rates unless stated otherwise. Applicable GST, packaging charges, and transportation charges are calculated separately and confirmed in the formal quotation and GST Tax Invoice.",
          "Edible oil wholesale orders are subject to a minimum order quantity of 100 litres. Minimum quantities for raw seeds and de-oiled cakes are configured per product or agreed in the quotation.",
        ],
      },
      {
        heading: "3. Payment Terms",
        body: [
          "Accepted payment modes (NEFT/RTGS, Bank Transfer, UPI, or agreed commercial terms) and advance/credit payment schedules are specified on each formal quotation and GST Tax Invoice.",
        ],
      },
      {
        heading: "4. Governing Jurisdiction",
        body: [
          "All commercial transactions and disputes arising out of sales from our Jaipur manufacturing facility are governed by applicable Indian commercial laws and subject to Jaipur, Rajasthan jurisdiction.",
        ],
      },
    ],
  },
  shipping: {
    eyebrow: "Logistics & Dispatch",
    title: "Shipping & Delivery Policy",
    intro: `This policy outlines dispatch timelines, transportation charges, and delivery procedures for wholesale orders supplied by ${business.legalName}.`,
    sections: [
      {
        heading: "1. Dispatch & Estimated Delivery Window",
        body: [
          "Confirmed bulk orders are generally targeted for delivery within 7 days from order confirmation and receipt of agreed payment terms, subject to stock availability, packaging readiness, delivery location, and transporter scheduling.",
          "Exact dispatch dates and expected arrival windows are communicated once your order is scheduled for dispatch.",
        ],
      },
      {
        heading: "2. Transportation Charges & Documentation",
        body: [
          "All website product prices are ex-factory rates from our Jaipur mill. Freight and forwarding charges depend on shipment weight, quantity, packaging type, and destination, and are confirmed in your quotation before dispatch.",
          "Dispatched shipments are accompanied by applicable commercial documentation including GST Tax Invoice, Delivery Challan, LR / Bilty consignment details, and E-Way Bill where required by law.",
        ],
      },
      {
        heading: "3. Receiving & Inspection at Delivery",
        body: [
          "Buyers or authorized consignees are advised to verify seal integrity, tin/drum/bag count, and packaging condition at the time of unloading and note any transit discrepancy on the transporter's receipt immediately.",
        ],
      },
    ],
  },
  refunds: {
    eyebrow: "Commercial Support",
    title: "Cancellation & Refund Policy",
    intro: `Because edible oils, raw oilseeds, and de-oiled cakes are commercial food-grade bulk commodities often packed to order, cancellations and claims follow the terms below.`,
    sections: [
      {
        heading: "1. Order Cancellation Before Confirmation or Dispatch",
        body: [
          "Unconfirmed order requests or pending quotations may be cancelled at any time without charge through your order tracking page (/track) or by contacting our Jaipur mill desk.",
          "Once an order is confirmed and packed/loaded for dispatch, cancellation requests are subject to actual packaging, handling, or transport costs already incurred, as agreed directly with our sales desk.",
        ],
      },
      {
        heading: "2. Transit Damage, Leakage, or Shortage Claims",
        body: [
          `In the event of transit leakage, damaged packaging, or quantity discrepancy, please notify ${business.legalName} within 24 hours of delivery at ${business.phone} or ${business.email} along with the Order Number, LR/Challan copy, and photographs of the affected lot.`,
        ],
      },
      {
        heading: "3. Approved Adjustments & Refunds",
        body: [
          "Where a verified cancellation, shortage adjustment, or refund is approved by management, settlement is processed via bank transfer (NEFT/RTGS) or adjusted against the buyer's commercial ledger in accordance with mutually agreed terms.",
        ],
      },
    ],
  },
});

export function PolicyPage({ slug }: { slug: PolicySlug }) {
  const business = useBusiness();
  const doc = policies(business)[slug];

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-6">
          <a href="/" aria-label={business.tradeName + " home"} className="shrink-0">
            <img src="/images/emblem.png" alt="" className="size-10" />
          </a>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3.5 py-2 text-xs font-medium text-foreground transition hover:border-primary hover:text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Website
          </a>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-16 md:py-20">
        <p className="eyebrow">{doc.eyebrow}</p>
        <h1 className="mt-3 font-display text-4xl leading-tight md:text-5xl">{doc.title}</h1>
        <p className="mt-5 text-base leading-relaxed text-muted-foreground">{doc.intro}</p>

        <div className="mt-10 space-y-8 border-t border-border pt-10">
          {doc.sections.map((sec) => (
            <section key={sec.heading} className="space-y-3">
              <h2 className="font-display text-2xl text-foreground">{sec.heading}</h2>
              {sec.body.map((p, idx) => (
                <p key={idx} className="text-sm leading-relaxed text-muted-foreground">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>

        <div className="mt-14 rounded-2xl border border-border bg-card p-6 text-xs text-muted-foreground space-y-1.5">
          <p className="font-semibold text-foreground">{business.legalName}</p>
          <p>{business.addressLines.join(", ")}</p>
          <p>
            Phone:{" "}
            <a href={business.phoneHref} className="text-foreground hover:text-primary">
              {business.phone}
            </a>{" "}
            · Email:{" "}
            <a href={`mailto:${business.email}`} className="text-foreground hover:text-primary">
              {business.email}
            </a>
          </p>
          <p>
            GSTIN: <span className="text-foreground">{business.gstin}</span> · FSSAI Reg. No.:{" "}
            <span className="text-foreground">{business.fssai}</span>
          </p>
        </div>
      </main>

      <footer className="border-t border-border px-6 py-6 text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4">
          <span>
            © {new Date().getFullYear()} {business.legalName}. All rights reserved.
          </span>
          <nav className="flex flex-wrap gap-4">
            <a href="/privacy" className="hover:text-foreground">
              Privacy Policy
            </a>
            <a href="/terms" className="hover:text-foreground">
              Terms of Sale
            </a>
            <a href="/shipping" className="hover:text-foreground">
              Shipping Policy
            </a>
            <a href="/refunds" className="hover:text-foreground">
              Refund Policy
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
