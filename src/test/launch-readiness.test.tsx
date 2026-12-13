import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS_PROFILE } from "@backend/config/database.server";
import {
  generateDeliveryChallanPdfBytes,
  generatePaymentReceiptPdfBytes,
  generateQuotationPdfBytes,
} from "@backend/services/pdf.server";
import {
  _resetRateLimiterForTests,
  enforceRateLimit,
} from "@backend/middlewares/rate-limit.server";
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
});
