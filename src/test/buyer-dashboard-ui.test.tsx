import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  fetchMyOrdersMock,
  fetchMyAddressesMock,
  requestBuyerAuthOtpMock,
  verifyBuyerLoginOtpMock,
  requestLinkGuestOrdersOtpMock,
  updateMyProfileMock,
  respondMyOrderQuotationMock,
  cancelMyOrderMock,
} = vi.hoisted(() => ({
  fetchMyOrdersMock: vi.fn(),
  fetchMyAddressesMock: vi.fn(),
  requestBuyerAuthOtpMock: vi.fn(),
  verifyBuyerLoginOtpMock: vi.fn(),
  requestLinkGuestOrdersOtpMock: vi.fn(),
  updateMyProfileMock: vi.fn(),
  respondMyOrderQuotationMock: vi.fn(),
  cancelMyOrderMock: vi.fn(),
}));

vi.mock("@backend/routes/customer.routes", () => ({
  addMyOrderMessageFn: vi.fn(async () => ({ ok: true, data: {} })),
  cancelMyOrderFn: cancelMyOrderMock,
  clearGuestTrackingSessionFn: vi.fn(async () => ({ ok: true, data: true })),
  confirmMyOrderFn: vi.fn(async () => ({ ok: true, data: {} })),
  customerSignOutFn: vi.fn(async () => ({ ok: true, data: true })),
  deleteMyAddressFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchMyAddressesFn: fetchMyAddressesMock,
  fetchMyOrdersFn: fetchMyOrdersMock,
  getGuestTrackedOrdersFn: vi.fn(async () => ({
    ok: true,
    data: { verified: false, orders: [], emailMasked: "", phoneMasked: "" },
  })),
  requestBuyerAuthOtpFn: requestBuyerAuthOtpMock,
  requestLinkGuestOrdersOtpFn: requestLinkGuestOrdersOtpMock,
  respondGuestOrderQuotationFn: vi.fn(async () => ({ ok: true, data: {} })),
  respondMyOrderQuotationFn: respondMyOrderQuotationMock,
  saveMyAddressFn: vi.fn(async () => ({ ok: true, data: {} })),
  updateMyProfileFn: updateMyProfileMock,
  verifyAndLinkGuestOrdersFn: vi.fn(async () => ({
    ok: true,
    data: { linkedOrderCount: 1, linkedOrderNumbers: ["PF-ORD-2026-0009"] },
  })),
  verifyBuyerLoginOtpFn: verifyBuyerLoginOtpMock,
  verifyBuyerSignUpOtpFn: vi.fn(async () => ({ ok: true, data: {} })),
}));

import { MyOrdersDrawer } from "@frontend/components/storefront/MyOrdersDrawer";

describe("My Orders / Buyer Account & Registered Buyer Dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMyOrdersMock.mockResolvedValue({ ok: true, data: [] });
    fetchMyAddressesMock.mockResolvedValue({ ok: true, data: [] });
  });

  it("renders simplified unauthenticated Buyer Account with compact Guest Tracking, Email OTP sign-in, and no password toggle", async () => {
    requestBuyerAuthOtpMock.mockResolvedValueOnce({
      ok: true,
      data: { maskedEmail: "b***@company.com", deliveredViaProvider: true },
    });

    render(
      <MyOrdersDrawer
        open
        onClose={() => {}}
        customer={null}
        onAuthChange={() => {}}
      />,
    );

    expect(screen.getByText("Track a Guest Order")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Track Order" })).toHaveAttribute("href", "/track");
    expect(screen.getByRole("heading", { name: "Buyer Account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email Address *")).toBeInTheDocument();
    expect(screen.queryByText(/Use password instead/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email Address *"), {
      target: { value: "buyer@company.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Email Login OTP" }));

    await waitFor(() => {
      expect(screen.getByLabelText("6-Digit Email OTP *")).toBeInTheDocument();
    });
  });

  it("renders refined Registered Buyer Dashboard with collapsible Account Info, 3 tabs, collapsible Link Guest Orders, single View Order button, and Need Help?", async () => {
    fetchMyOrdersMock.mockResolvedValueOnce({
      ok: true,
      data: [
        {
          id: "ord-1",
          orderNumber: "PF-ORD-2026-0101",
          status: "Confirmed",
          paymentStatus: "Unpaid",
          pricingConfirmed: true,
          subtotalPaise: 1500000,
          taxPaise: 75000,
          freightPaise: 50000,
          totalPaise: 1625000,
          deliveryAddress: "Plot 12, Sitapura, Jaipur, Rajasthan, Jaipur, Rajasthan, 302022, 302022",
          billingAddress: "Plot 12, Sitapura, Jaipur, Rajasthan, 302022",
          notes: "",
          createdAt: "2026-12-19T05:00:00.000Z",
          items: [
            {
              id: "item-1",
              productId: "prod-1",
              productName: "Mustard Oil",
              packaging: "15 Litre Tin",
              quantity: 150,
              unit: "litres",
              unitPricePaise: 10000,
              gstRateBps: 500,
              lineTotalPaise: 1500000,
            },
          ],
          dispatches: [],
          revisions: [
            {
              id: "rev-1",
              versionNumber: 1,
              status: "Accepted",
              subtotalPaise: 1500000,
              packagingPaise: 0,
              otherChargesPaise: 0,
              discountPaise: 0,
              taxPaise: 75000,
              freightPaise: 50000,
              totalPaise: 1625000,
              notes: "Ready for dispatch",
              createdAt: "2026-12-19T05:10:00.000Z",
            },
          ],
          messages: [],
        },
      ],
    });

    render(
      <MyOrdersDrawer
        open
        onClose={() => {}}
        customer={{
          id: "cust-1",
          customerCode: "PF-CUST-2026-0001",
          businessName: "Sharma Foods Pvt. Ltd.",
          contactPerson: "Rajesh Sharma",
          email: "rajesh@sharmafoods.in",
          phone: "9876543210",
          gstin: "",
          cartJson: [],
        }}
        supportContact={{
          email: "support@primefreshoilmill.com",
          phone: "+91 98290 00000",
          phoneHref: "tel:+919829000000",
        }}
        onAuthChange={() => {}}
      />,
    );

    // Collapsible Account Information (no prominent Refresh button)
    const accountBtn = screen.getByRole("button", { name: /Account Information/i });
    expect(accountBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: /Refresh/i })).not.toBeInTheDocument();
    fireEvent.click(accountBtn);
    expect(accountBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Rajesh Sharma/)).toBeInTheDocument();
    expect(screen.getByText(/9876543210/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign Out/i })).toBeInTheDocument();

    // 3 primary tabs: Orders, Addresses, Profile
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Orders \(1\)/i })).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Addresses \(0\)/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Profile$/i })).toBeInTheDocument();

    // Collapsible Link Guest Orders below navigation
    const linkBtn = screen.getByRole("button", { name: /Link Guest Orders/i });
    expect(linkBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(linkBtn);
    expect(screen.getByRole("button", { name: "By Email" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "By Mobile (Legacy)" })).toBeInTheDocument();

    // Your Orders heading + single View Order button (replaces separate Track & Details)
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your Orders" })).toBeInTheDocument();
      expect(screen.getByText("PF-ORD-2026-0101")).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: /^Track$/i })).not.toBeInTheDocument();
    const viewOrderBtn = screen.getByRole("button", { name: "View Order" });
    fireEvent.click(viewOrderBtn);
    expect(screen.getByText(/Formal Quotation v1/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide Order" })).toBeInTheDocument();

    // Compact Delivery location without repeated city/state/PIN and no Billing address block
    expect(screen.getByText(/Delivery:/i)).toBeInTheDocument();
    expect(
      screen.getByText("Plot 12, Sitapura, Jaipur, Rajasthan, 302022"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Billing:/i)).not.toBeInTheDocument();

    // Messages panel collapsed by default; opens on click
    expect(screen.queryByPlaceholderText("Message Prime Fresh…")).not.toBeInTheDocument();
    const messagesBtn = screen.getByRole("button", { name: /^Messages$/i });
    fireEvent.click(messagesBtn);
    expect(screen.getByPlaceholderText("Message Prime Fresh…")).toBeInTheDocument();

    // Cancel Order is separate from Hide Order and requires confirmation
    cancelMyOrderMock.mockResolvedValueOnce({
      ok: true,
      data: { cancelled: true, cancelledAt: "2026-12-19T06:00:00.000Z" },
    });
    fetchMyOrdersMock.mockResolvedValueOnce({ ok: true, data: [] });
    fireEvent.click(screen.getByRole("button", { name: "Cancel Order" }));
    expect(screen.getByText(/Cancel order PF-ORD-2026-0101\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Cancel" }));
    await waitFor(() => {
      expect(cancelMyOrderMock).toHaveBeenCalledWith({ data: { orderId: "ord-1" } });
    });

    // Addresses tab empty state + Add Address
    fireEvent.click(screen.getByRole("button", { name: /Addresses \(0\)/i }));
    expect(screen.getByText(/No saved addresses yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add Address/i })).toBeInTheDocument();

    // Profile tab
    fireEvent.click(screen.getByRole("button", { name: /^Profile$/i }));
    expect(screen.getByRole("button", { name: "Save Profile" })).toBeInTheDocument();

    // Need Help? support section
    expect(screen.getByText("Need Help?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Contact Support" })).toHaveAttribute(
      "href",
      "mailto:support@primefreshoilmill.com",
    );
  });
});
