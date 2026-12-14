import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BUSINESS_PROFILE, withB2BDb } from "@backend/config/database.server";
import {
  generateDeliveryChallanPdfBytes,
  generatePaymentReceiptPdfBytes,
  generateProductCataloguePdfBytes,
  generateQuotationPdfBytes,
} from "@backend/services/pdf.server";
import {
  _resetRateLimiterForTests,
  enforceRateLimit,
} from "@backend/middlewares/rate-limit.server";
import {
  buildNotificationCopy,
  dispatchAdminNewActivityAlert,
} from "@backend/services/notifications.server";
import {
  getPublicSiteUrl,
  getServerEnv,
  isProductionRuntime,
  runWithServerEnv,
} from "@backend/config/env.server";
import {
  getMissingSupabaseServerEnvVars,
  isSupabaseConfigured,
} from "@backend/config/supabase.server";
import { signInStaff } from "@backend/middlewares/auth.middleware";
import { computeReservedQuantityForUnit } from "@backend/models/pricing";
import { PolicyPage } from "@frontend/pages/PolicyPage";

describe("Launch Readiness — PDFs, Rate Limiting, and Legal Policy Pages", () => {
  it("generates valid GST Tax Invoice, Payment Receipt, and Delivery Challan PDFs", () => {
    const invoicePdf = generateQuotationPdfBytes({
      documentKind: "invoice",
      quotationNumber: "PF-INV-2026-0001",
      issueDate: "14 Dec 2026",
      validityDate: "21 Dec 2026",
      status: "Unpaid",
      business: DEFAULT_BUSINESS_PROFILE,
      customer: {
        businessName: "Jaipur Agro Foods",
        contactPerson: "Rajesh Sharma",
        email: "rajesh@jaipuragro.in",
        phone: "9876543210",
        gstin: "08ABCDE1234F1Z5",
        billingAddress: "Sitapura, Jaipur",
      },
      items: [
        {
          productName: "Yellow Mustard Oil",
          packaging: "15 Litre Tin",
          quantity: 150,
          unit: "litres",
          unitPricePaise: 24000,
          gstRateBps: 500,
          lineSubtotalPaise: 3600000,
          lineTaxPaise: 180000,
          lineTotalPaise: 3780000,
        },
      ],
      subtotalPaise: 3600000,
      discountPaise: 0,
      taxPaise: 180000,
      freightPaise: 0,
      totalPaise: 3780000,
      paymentTerms: "Due within 7 days",
      notes: "Ex-factory dispatch",
    });
    const invoiceText = new TextDecoder().decode(invoicePdf);
    expect(invoiceText.startsWith("%PDF-1.4")).toBe(true);
    expect(invoiceText).toContain("INVOICE DETAILS");
    expect(invoiceText).toContain("PF-INV-2026-0001");
    expect(invoiceText).toContain("08ABKFP4312R1ZN");

    const receiptPdf = generatePaymentReceiptPdfBytes({
      receiptNumber: "PF-RCPT-1234ABCD",
      paymentDate: "14 Dec 2026",
      direction: "received",
      partyName: "Jaipur Agro Foods",
      amountPaise: 3780000,
      paymentMode: "NEFT/RTGS",
      referenceNumber: "UTR9988776655",
      orderNumber: "PF-ORD-2026-0001",
      notes: "Full payment received",
      business: DEFAULT_BUSINESS_PROFILE,
    });
    const receiptText = new TextDecoder().decode(receiptPdf);
    expect(receiptText.startsWith("%PDF-1.4")).toBe(true);
    expect(receiptText).toContain("RECEIPT");
    expect(receiptText).toContain("UTR9988776655");
    expect(receiptText).toContain("INR 37,800.00");

    const challanPdf = generateDeliveryChallanPdfBytes({
      dispatchNumber: "PF-DSP-2026-0001",
      orderNumber: "PF-ORD-2026-0001",
      dispatchDate: "14 Dec 2026",
      expectedArrival: "16 Dec 2026",
      status: "In Transit",
      warehouse: "Jaipur Main Mill",
      transporterName: "Rajasthan Freight Carriers",
      vehicleNumber: "RJ14GA1234",
      lrNumber: "LR-4501",
      ewayBillNumber: "EWB123456789012",
      deliveryNotes: "Handle tins upright",
      business: DEFAULT_BUSINESS_PROFILE,
      customer: {
        businessName: "Jaipur Agro Foods",
        contactPerson: "Rajesh Sharma",
        phone: "9876543210",
        gstin: "08ABCDE1234F1Z5",
        deliveryAddress: "Sitapura, Jaipur",
      },
      items: [
        {
          productName: "Yellow Mustard Oil",
          packaging: "10 × 15 Litre Tin",
          quantity: 150,
          unit: "litres",
        },
      ],
    });
    const challanText = new TextDecoder().decode(challanPdf);
    expect(challanText.startsWith("%PDF-1.4")).toBe(true);
    expect(challanText).toContain("DELIVERY CHALLAN");
    expect(challanText).toContain("EWB123456789012");
    expect(challanText).toContain("RJ14GA1234");

    const proformaPdf = generateQuotationPdfBytes({
      documentKind: "proforma",
      quotationNumber: "PF-PI-2026-0001",
      issueDate: "14 Dec 2026",
      validityDate: "21 Dec 2026",
      status: "Confirmed",
      business: {
        ...DEFAULT_BUSINESS_PROFILE,
        bankAccountName: "PRIME FRESH OIL MILLS",
        bankName: "HDFC Bank",
        bankAccountNumber: "50200012345678",
        bankIfsc: "HDFC0001234",
        upiId: "primefresh@hdfcbank",
      },
      customer: {
        businessName: "Jaipur Agro Foods",
        contactPerson: "Rajesh Sharma",
        email: "rajesh@jaipuragro.in",
        phone: "9876543210",
        gstin: "08ABCDE1234F1Z5",
        billingAddress: "Sitapura, Jaipur",
      },
      items: [
        {
          productName: "Yellow Mustard Oil",
          packaging: "15 Litre Tin",
          quantity: 150,
          unit: "litres",
          unitPricePaise: 24000,
          gstRateBps: 500,
          lineSubtotalPaise: 3600000,
          lineTaxPaise: 180000,
          lineTotalPaise: 3780000,
        },
      ],
      subtotalPaise: 3600000,
      discountPaise: 0,
      taxPaise: 180000,
      freightPaise: 0,
      totalPaise: 3780000,
      paymentTerms: "50% advance, 50% before dispatch",
      notes: "",
    });
    const proformaText = new TextDecoder().decode(proformaPdf);
    expect(proformaText.startsWith("%PDF-1.4")).toBe(true);
    expect(proformaText).toContain("PROFORMA DETAILS");
    expect(proformaText).toContain("PF-PI-2026-0001");
    expect(proformaText).toContain("BANK & PAYMENT DETAILS");
    expect(proformaText).toContain("HDFC0001234");
    expect(proformaText).toContain("primefresh@hdfcbank");

    const cataloguePdf = generateProductCataloguePdfBytes({
      generatedDate: "14 Dec 2026",
      business: DEFAULT_BUSINESS_PROFILE,
      pricingNote: "Prices mentioned are ex-factory rates.",
      products: [
        {
          name: "Yellow Mustard Oil",
          category: "Edible Oils",
          rateLabel: "INR 240.00 / litre",
          moqLabel: "100 litres",
          packagingLabel: "15 Litre Tin, 5 Litre Jar",
        },
        {
          name: "Black Sesame Seeds",
          category: "Raw Seeds",
          rateLabel: "INR 160.00 / kg",
          moqLabel: "No min.",
          packagingLabel: "25 kg Bag, 50 kg Bag",
        },
      ],
    });
    const catalogueText = new TextDecoder().decode(cataloguePdf);
    expect(catalogueText.startsWith("%PDF-1.4")).toBe(true);
    expect(catalogueText).toContain("CATALOGUE");
    expect(catalogueText).toContain("Yellow Mustard Oil");
    expect(catalogueText).toContain("Black Sesame Seeds");
    expect(catalogueText).toContain("08ABKFP4312R1ZN");

    const confirmPdf = generateQuotationPdfBytes({
      documentKind: "confirmation",
      quotationNumber: "PF-ORD-2026-0001",
      issueDate: "14 Dec 2026",
      validityDate: "21 Dec 2026",
      status: "Confirmed",
      business: DEFAULT_BUSINESS_PROFILE,
      customer: {
        businessName: "Jaipur Agro Foods",
        contactPerson: "Rajesh Sharma",
        email: "rajesh@jaipuragro.in",
        phone: "9876543210",
        gstin: "08ABCDE1234F1Z5",
        billingAddress: "Sitapura, Jaipur",
      },
      items: [
        {
          productName: "Yellow Mustard Oil",
          packaging: "15 Litre Tin",
          quantity: 150,
          unit: "litres",
          unitPricePaise: 24000,
          gstRateBps: 500,
          lineSubtotalPaise: 3600000,
          lineTaxPaise: 180000,
          lineTotalPaise: 3780000,
        },
      ],
      subtotalPaise: 3600000,
      discountPaise: 0,
      taxPaise: 180000,
      freightPaise: 0,
      totalPaise: 3780000,
      paymentTerms: "50% advance, 50% before dispatch",
      notes: "Confirmed via /track",
    });
    const confirmText = new TextDecoder().decode(confirmPdf);
    expect(confirmText.startsWith("%PDF-1.4")).toBe(true);
    expect(confirmText).toContain("CONFIRMATION DETAILS");
    expect(confirmText).toContain("PF-ORD-2026-0001");
  });

  it("enforces sliding-window rate limits cleanly on public endpoints", () => {
    _resetRateLimiterForTests();
    for (let i = 0; i < 3; i++) {
      enforceRateLimit({ scope: "test_scope", key: "ip-1", maxRequests: 3, windowMs: 60_000 });
    }
    expect(() =>
      enforceRateLimit({ scope: "test_scope", key: "ip-1", maxRequests: 3, windowMs: 60_000 }),
    ).toThrow(/Too many requests/i);
    // Isolated by key
    expect(() =>
      enforceRateLimit({ scope: "test_scope", key: "ip-2", maxRequests: 3, windowMs: 60_000 }),
    ).not.toThrow();
    _resetRateLimiterForTests();
  });

  it("renders all 4 legal policy pages with verified Prime Fresh legal credentials", () => {
    const pages: ["privacy" | "terms" | "shipping" | "refunds", string][] = [
      ["privacy", "Privacy Policy"],
      ["terms", "Terms & Conditions of Sale"],
      ["shipping", "Shipping & Delivery Policy"],
      ["refunds", "Cancellation & Refund Policy"],
    ];

    for (const [slug, heading] of pages) {
      const { unmount } = render(<PolicyPage slug={slug} />);
      expect(screen.getByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      expect(screen.getAllByText(/08ABKFP4312R1ZN/).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/22226067009835/).length).toBeGreaterThanOrEqual(1);
      unmount();
    }
  });

  it("reports honest unconfigured admin alert status without throwing when live provider keys are absent", async () => {
    const res = await dispatchAdminNewActivityAlert({
      kind: "new_order",
      referenceCode: "PF-ORD-2026-0099",
      companyName: "Jaipur Agro Foods",
      contactName: "Rajesh Sharma",
      phone: "9876543210",
      summary: "1 product line · Jaipur",
      notifyEmail: "owner@example.com",
      notifyWhatsapp: "919057292529",
    });
    expect(res.deliveredAny).toBe(false);
    expect(res.emailDelivered).toBe(false);
    expect(res.whatsappDelivered).toBe(false);
  });

  it("computes reserved stock strictly within compatible units without mixing litres and kg", () => {
    const reservedLines = [
      { productName: "Yellow Mustard Oil", quantity: 150, unit: "litres" },
      { productName: "Yellow Mustard Oil", quantity: 200, unit: "kg" }, // incompatible unit — must NOT mix
      { productName: "Yellow Mustard Seeds", quantity: 1.5, unit: "tonnes" },
      { productName: "Yellow Mustard Seeds", quantity: 250, unit: "kg" },
    ];
    expect(computeReservedQuantityForUnit(reservedLines, "Yellow Mustard Oil", "litres")).toBe(150);
    expect(computeReservedQuantityForUnit(reservedLines, "Yellow Mustard Seeds", "kg")).toBe(1750);
    expect(computeReservedQuantityForUnit(reservedLines, "Groundnut Oil", "litres")).toBe(0);
  });

  it("formats customer notification copy for payment confirmation and cancellation events", () => {
    const payCopy = buildNotificationCopy({
      eventType: "payment_received",
      orderNumber: "PF-ORD-2026-0010",
      businessName: "Jaipur Agro Foods",
      totalPaise: 2500000,
      note: "NEFT/RTGS · Ref: UTR123",
    });
    expect(payCopy.subject).toContain("Payment Received");
    expect(payCopy.body).toContain("PF-ORD-2026-0010");
    expect(payCopy.body).toContain("UTR123");

    const cancelCopy = buildNotificationCopy({
      eventType: "order_cancelled",
      orderNumber: "PF-ORD-2026-0010",
      businessName: "Jaipur Agro Foods",
      note: "Buyer requested cancellation",
    });
    expect(cancelCopy.subject).toContain("Order Cancelled");
    expect(cancelCopy.body).toContain("Buyer requested cancellation");
  });

  it("resolves Cloudflare runtime env bindings via AsyncLocalStorage and builds production notification URLs from SITE_URL", async () => {
    const result = await runWithServerEnv(
      {
        SITE_URL: "https://primefreshoilmills.com/",
        CUSTOM_CF_BINDING: "cf-runtime-secret-ok",
      },
      () => {
        const val = getServerEnv("CUSTOM_CF_BINDING");
        const siteUrl = getPublicSiteUrl();
        const copy = buildNotificationCopy({
          eventType: "quotation_sent",
          orderNumber: "PF-ORD-2026-0042",
          businessName: "Jaipur Agro Foods",
          versionNumber: 1,
          totalPaise: 3780000,
        });
        return { val, siteUrl, copy };
      },
    );
    expect(result.val).toBe("cf-runtime-secret-ok");
    expect(result.siteUrl).toBe("https://primefreshoilmills.com");
    expect(result.copy.body).toContain(
      "https://primefreshoilmills.com/track?ref=PF-ORD-2026-0042",
    );
  });

  it("never attempts to create /bundle/.enquiries.local on Cloudflare Pages and uses Supabase runtime bindings", async () => {
    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue("/bundle");
    const envBackup = {
      SUPABASE_URL: process.env["SUPABASE_URL"],
      VITE_SUPABASE_URL: process.env["VITE_SUPABASE_URL"],
      SUPABASE_SECRET_KEY: process.env["SUPABASE_SECRET_KEY"],
      SUPABASE_SERVICE_ROLE_KEY: process.env["SUPABASE_SERVICE_ROLE_KEY"],
      PRIME_FRESH_DB_PATH: process.env["PRIME_FRESH_DB_PATH"],
    };
    delete process.env["SUPABASE_URL"];
    delete process.env["VITE_SUPABASE_URL"];
    delete process.env["SUPABASE_SECRET_KEY"];
    delete process.env["SUPABASE_SERVICE_ROLE_KEY"];
    delete process.env["PRIME_FRESH_DB_PATH"];

    try {
      expect(isProductionRuntime()).toBe(true);
      expect(isSupabaseConfigured()).toBe(false);
      expect(getMissingSupabaseServerEnvVars()).toContain("SUPABASE_SECRET_KEY");

      // Calling withB2BDb or signInStaff in /bundle MUST throw a clean Supabase config error — NEVER mkdir /bundle/.enquiries.local
      await expect(withB2BDb(async () => "nope")).rejects.toThrow(
        /Production database is not configured/i,
      );
      await expect(
        signInStaff({ email: "owner@example.com", password: "wrong-password" }),
      ).rejects.toThrow(/Production database is not configured/i);

      // When Cloudflare runtime env bindings supply SUPABASE_URL + SUPABASE_SECRET_KEY, Supabase is active
      await runWithServerEnv(
        {
          SUPABASE_URL: "https://example.supabase.co",
          SUPABASE_SECRET_KEY: "sb_secret_runtime_test_only",
        },
        () => {
          expect(isSupabaseConfigured()).toBe(true);
          expect(getMissingSupabaseServerEnvVars()).toEqual([]);
        },
      );
    } finally {
      cwdSpy.mockRestore();
      for (const [k, v] of Object.entries(envBackup)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
