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

  it("switches between orders dynamically, renders the 5-step tracker, hides duplicate billing/policy cards, and sends compact chat messages", async () => {
    const orderA = {
      id: "aaaa1111-1111-4111-8111-111111111111",
      orderNumber: "PF-ORD-2026-0101",
      businessName: "Jaipur Spice Traders",
      contactPerson: "Ramesh",
      phoneMasked: "******5511",
      email: "ramesh@jaipurspice.in",
      gstin: "",
      isGuestOrder: false,
      status: "Dispatched",
      paymentStatus: "Paid",
      pricingConfirmed: true,
      customerConfirmedAt: "2026-12-10T12:00:00Z",
      currentQuotationVersion: 1,
      approvedQuotationVersion: 1,
      subtotalPaise: 2400000,
      discountPaise: 0,
      taxPaise: 120000,
      freightPaise: 80000,
      totalPaise: 2600000,
      paidPaise: 2600000,
      billingAddress: "Plot 9, Sitapura, Jaipur",
      deliveryAddress: "Plot 9, Sitapura, Jaipur",
      expectedDeliveryDate: "2026-12-20",
      notes: "",
      createdAt: "2026-12-10T10:00:00Z",
      updatedAt: "2026-12-14T11:00:00Z",
      items: [
        {
          id: "oi-a1",
          productId: null,
          productName: "Yellow Mustard Oil",
          packaging: "15L Tin",
          quantity: 100,
          unit: "litres",
          unitPricePaise: 24000,
          gstRateBps: 500,
          lineTotalPaise: 2520000,
        },
      ],
      dispatches: [],
      revisions: [],
      messages: [
        {
          id: "msg-a1",
          orderId: "aaaa1111-1111-4111-8111-111111111111",
          senderRole: "admin",
          senderName: "Mill Desk",
          body: "Vehicle left Alwar mill.",
          createdAt: "2026-12-14T09:00:00Z",
        },
      ],
      notifications: [],
    };

    const orderB = {
      ...orderA,
      id: "bbbb2222-2222-4222-8222-222222222222",
      orderNumber: "PF-ORD-2026-0102",
      status: "Request Received",
      pricingConfirmed: false,
      currentQuotationVersion: 0,
      approvedQuotationVersion: null,
      totalPaise: 0,
      billingAddress: "HO, MI Road, Jaipur",
      deliveryAddress: "Warehouse 4, VKI, Jaipur",
      expectedDeliveryDate: null,
      items: [
        {
          id: "oi-b1",
          productId: null,
          productName: "Mustard Oil Cake (Khal)",
          packaging: "50kg Bag",
          quantity: 500,
          unit: "kg",
          unitPricePaise: 0,
          gstRateBps: 0,
          lineTotalPaise: 0,
        },
      ],
      messages: [],
    };

    getGuestTrackedOrdersMock.mockResolvedValue({
      ok: true,
      data: {
        verified: true,
        emailMasked: "ra****@jaipurspice.in",
        phoneMasked: "******5511",
        orders: [orderA, orderB],
      },
    });
    addGuestOrderMessageMock.mockResolvedValue({ ok: true, data: { id: "msg-new" } });

    render(<TrackOrderPage />);

    // Order A loads initially
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "PF-ORD-2026-0101" })).toBeInTheDocument();
    });

    // 5-step tracker labels present
    expect(screen.getByText("Received")).toBeInTheDocument();
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
    expect(screen.getByText("Processing")).toBeInTheDocument();
    expect(screen.getByText("Delivered")).toBeInTheDocument();
    expect(screen.getByLabelText("Order progress: Dispatched")).toBeInTheDocument();

    // Order Confirmation PDF available for Dispatched order
    expect(screen.getByRole("button", { name: /Order Confirmation PDF/i })).toBeInTheDocument();

    // Same delivery & billing address -> Billing Address not repeated
    expect(screen.getByText("Plot 9, Sitapura, Jaipur")).toBeInTheDocument();
    expect(screen.queryByText(/Billing Address/i)).not.toBeInTheDocument();

    // Removed policy/payment clutter must not exist
    expect(screen.queryByText(/Approved Payment Methods/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Storage Care/i)).not.toBeInTheDocument();

    // Message for order A visible
    expect(screen.getByText("Vehicle left Alwar mill.")).toBeInTheDocument();

    // Click Order B in Order History
    fireEvent.click(screen.getByRole("button", { name: /PF-ORD-2026-0102/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "PF-ORD-2026-0102" })).toBeInTheDocument();
    });

    // Dynamic status, tracker, separate billing address, no PDF button, and empty messages for Order B
    expect(screen.getByLabelText("Order progress: Received")).toBeInTheDocument();
    expect(screen.getByText("Warehouse 4, VKI, Jaipur")).toBeInTheDocument();
    expect(screen.getByText("HO, MI Road, Jaipur")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Order Confirmation PDF/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Quotation PDF/i })).not.toBeInTheDocument();
    expect(screen.queryByText("Vehicle left Alwar mill.")).not.toBeInTheDocument();

    // Send a message on Order B
    fireEvent.change(screen.getByPlaceholderText(/Message Prime Fresh/i), {
      target: { value: "Please deliver before 5 PM" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/i }));

    await waitFor(() => {
      expect(addGuestOrderMessageMock).toHaveBeenCalledWith({
        data: { orderId: orderB.id, body: "Please deliver before 5 PM" },
      });
    });

    // Clicking Close inside the expanded order collapses the accordion cleanly
    fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "PF-ORD-2026-0102" })).not.toBeInTheDocument();
      expect(screen.queryByPlaceholderText(/Message Prime Fresh/i)).not.toBeInTheDocument();
    });
  });
});
