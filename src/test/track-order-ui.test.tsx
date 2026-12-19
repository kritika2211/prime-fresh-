import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getGuestTrackedOrdersMock,
  getCustomerAuthStateMock,
  requestGuestOrderOtpMock,
  verifyGuestOrderOtpMock,
  respondGuestOrderQuotationMock,
  addGuestOrderMessageMock,
  clearGuestTrackingSessionMock,
} = vi.hoisted(() => ({
  getGuestTrackedOrdersMock: vi.fn(),
  getCustomerAuthStateMock: vi.fn(async () => ({ authenticated: false, customer: null })),
  requestGuestOrderOtpMock: vi.fn(),
  verifyGuestOrderOtpMock: vi.fn(),
  respondGuestOrderQuotationMock: vi.fn(),
  addGuestOrderMessageMock: vi.fn(),
  clearGuestTrackingSessionMock: vi.fn(async () => ({ ok: true, data: true })),
}));

vi.mock("@backend/routes/customer.routes", () => ({
  getGuestTrackedOrdersFn: getGuestTrackedOrdersMock,
  getCustomerAuthStateFn: getCustomerAuthStateMock,
  requestGuestOrderOtpFn: requestGuestOrderOtpMock,
  verifyGuestOrderOtpFn: verifyGuestOrderOtpMock,
  respondGuestOrderQuotationFn: respondGuestOrderQuotationMock,
  addGuestOrderMessageFn: addGuestOrderMessageMock,
  clearGuestTrackingSessionFn: clearGuestTrackingSessionMock,
  requestBuyerAuthOtpFn: vi.fn(),
  verifyBuyerLoginOtpFn: vi.fn(),
  verifyBuyerSignUpOtpFn: vi.fn(),
  linkCurrentGuestSessionFn: vi.fn(),
}));

import { TrackOrderPage } from "@frontend/pages/TrackOrderPage";

describe("TrackOrderPage — Email OTP Verification & Quotation Approval UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGuestTrackedOrdersMock.mockResolvedValue({
      ok: true,
      data: { verified: false, emailMasked: "", phoneMasked: "", orders: [] },
    });
  });

  it("verifies a guest order via Email OTP, displays honest unconfigured email notice, shows quotation breakdown, and accepts latest quotation", async () => {
    requestGuestOrderOtpMock.mockResolvedValue({
      ok: true,
      data: {
        orderNumber: "PF-ORD-2026-0099",
        maskedEmail: "ra****@jaipurspice.in",
        maskedPhone: "******5511",
        expiresInSeconds: 600,
        deliveredViaProvider: false,
        channels: [
          {
            channel: "email",
            status: "skipped_not_configured",
            providerName: "Not configured",
            errorMessage: "Email provider not configured",
          },
        ],
        devPreviewOtp: "654321",
      },
    });

    const sampleOrder = {
      id: "99999999-9999-4999-8999-999999999999",
      orderNumber: "PF-ORD-2026-0099",
      businessName: "Jaipur Spice Traders",
      contactPerson: "Ramesh",
      phoneMasked: "******5511",
      email: "",
      gstin: "",
      isGuestOrder: true,
      status: "Awaiting Customer Confirmation",
      paymentStatus: "Unpaid",
      pricingConfirmed: true,
      customerConfirmedAt: null,
      currentQuotationVersion: 2,
      approvedQuotationVersion: null,
      subtotalPaise: 3720000,
      discountPaise: 0,
      taxPaise: 180000,
      freightPaise: 150000,
      totalPaise: 4050000,
      paidPaise: 0,
      billingAddress: "12 Johari Bazar, Jaipur",
      deliveryAddress: "Plot 9, Sitapura, Jaipur",
      expectedDeliveryDate: "2026-12-22",
      notes: "",
      createdAt: "2026-12-12T10:00:00Z",
      updatedAt: "2026-12-12T11:00:00Z",
      items: [
        {
          id: "oi-1",
          productId: null,
          productName: "Yellow Mustard Oil",
          packaging: "10 × 15L Tin",
          quantity: 150,
          unit: "litres",
          unitPricePaise: 24000,
          gstRateBps: 500,
          lineTotalPaise: 3780000,
        },
      ],
      dispatches: [],
      revisions: [
        {
          id: "rev-2",
          orderId: "99999999-9999-4999-8999-999999999999",
          versionNumber: 2,
          status: "Sent",
          items: [
            {
              productName: "Yellow Mustard Oil",
              packaging: "10 × 15L Tin",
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
          packagingPaise: 120000,
          otherChargesPaise: 0,
          discountPaise: 0,
          taxPaise: 180000,
          freightPaise: 150000,
          totalPaise: 4050000,
          paymentTerms: "50% advance",
          validityDate: "2026-12-31",
          expectedDeliveryDate: "2026-12-22",
          notes: "Revised freight included",
          sentByName: "Puneet Garg",
          customerResponseNote: "",
          respondedAt: null,
          createdAt: "2026-12-12T11:00:00Z",
        },
        {
          id: "rev-1",
          orderId: "99999999-9999-4999-8999-999999999999",
          versionNumber: 1,
          status: "Superseded",
          items: [],
          subtotalPaise: 3600000,
          packagingPaise: 120000,
          otherChargesPaise: 0,
          discountPaise: 0,
          taxPaise: 180000,
          freightPaise: 180000,
          totalPaise: 4080000,
          paymentTerms: "",
          validityDate: null,
          expectedDeliveryDate: null,
          notes: "",
          sentByName: "Puneet Garg",
          customerResponseNote: "Please reduce freight",
          respondedAt: "2026-12-12T10:30:00Z",
          createdAt: "2026-12-12T10:15:00Z",
        },
      ],
      messages: [],
      notifications: [],
    };

    verifyGuestOrderOtpMock.mockResolvedValue({
      ok: true,
      data: {
        verified: true,
        token: "signed-token",
        emailMasked: "ra****@jaipurspice.in",
        phoneMasked: "******5511",
        focusedOrderNumber: "PF-ORD-2026-0099",
        orders: [sampleOrder],
      },
    });

    respondGuestOrderQuotationMock.mockResolvedValue({
      ok: true,
      data: {
        orderId: sampleOrder.id,
        orderNumber: sampleOrder.orderNumber,
        versionNumber: 2,
        status: "Confirmed",
        revisionStatus: "Accepted",
        respondedAt: "2026-12-12T11:15:00Z",
      },
    });

    render(<TrackOrderPage />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/PF-ORD-2026-0001/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/PF-ORD-2026-0001/i), {
      target: { value: "PF-ORD-2026-0099" },
    });
    fireEvent.change(screen.getByPlaceholderText(/orders@company\.com/i), {
      target: { value: "ramesh@jaipurspice.in" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send Email Verification OTP/i }));

    await waitFor(() => {
      expect(screen.getByText(/Live email delivery is not yet configured/i)).toBeInTheDocument();
      expect(screen.getByText("654321")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/Enter 6-digit code/i), {
      target: { value: "654321" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Verify & Open Order/i }));

    await waitFor(() => {
      expect(screen.getByText(/Formal Quotation — Version v2/i)).toBeInTheDocument();
      expect(screen.getByText(/Previous Quotation Versions \(1\)/i)).toBeInTheDocument();
      expect(screen.getByText("12 Johari Bazar, Jaipur")).toBeInTheDocument();
    });

    getGuestTrackedOrdersMock.mockResolvedValue({
      ok: true,
      data: {
        verified: true,
        phoneMasked: "******5511",
        orders: [{ ...sampleOrder, status: "Confirmed", approvedQuotationVersion: 2 }],
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /Accept Quotation \(v2\)/i }));

    await waitFor(() => {
      expect(respondGuestOrderQuotationMock).toHaveBeenCalledWith({
        data: {
          orderId: sampleOrder.id,
          versionNumber: 2,
          decision: "accept",
          note: "",
        },
      });
      expect(
        screen.getByText(/Quotation v2 accepted! Order PF-ORD-2026-0099 is now Confirmed/i),
      ).toBeInTheDocument();
    });
  });
});
