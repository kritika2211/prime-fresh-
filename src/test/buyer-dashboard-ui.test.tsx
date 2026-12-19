import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  fetchMyOrdersMock,
  fetchMyAddressesMock,
  fetchMyNotificationsMock,
  markMyNotificationsReadMock,
  requestBuyerAuthOtpMock,
  verifyBuyerLoginOtpMock,
  requestLinkGuestOrdersOtpMock,
  updateMyProfileMock,
  respondMyOrderQuotationMock,
  cancelMyOrderMock,
  customerSignOutMock,
} = vi.hoisted(() => ({
  fetchMyOrdersMock: vi.fn(),
  fetchMyAddressesMock: vi.fn(),
  fetchMyNotificationsMock: vi.fn(),
  markMyNotificationsReadMock: vi.fn(),
  requestBuyerAuthOtpMock: vi.fn(),
  verifyBuyerLoginOtpMock: vi.fn(),
  requestLinkGuestOrdersOtpMock: vi.fn(),
  updateMyProfileMock: vi.fn(),
  respondMyOrderQuotationMock: vi.fn(),
  cancelMyOrderMock: vi.fn(),
  customerSignOutMock: vi.fn(),
}));

vi.mock("@backend/routes/customer.routes", () => ({
  addMyOrderMessageFn: vi.fn(async () => ({ ok: true, data: {} })),
  cancelMyOrderFn: cancelMyOrderMock,
  clearGuestTrackingSessionFn: vi.fn(async () => ({ ok: true, data: true })),
  confirmMyOrderFn: vi.fn(async () => ({ ok: true, data: {} })),
  customerSignOutFn: customerSignOutMock,
  deleteMyAddressFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchMyAddressesFn: fetchMyAddressesMock,
  fetchMyNotificationsFn: fetchMyNotificationsMock,
  fetchMyOrdersFn: fetchMyOrdersMock,
  getGuestTrackedOrdersFn: vi.fn(async () => ({
    ok: true,
    data: { verified: false, orders: [], emailMasked: "", phoneMasked: "" },
  })),
  markMyNotificationsReadFn: markMyNotificationsReadMock,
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
import { NotificationsPage } from "@frontend/pages/NotificationsPage";

const SAMPLE_CUSTOMER = {
  id: "cust-1",
  customerCode: "PF-CUST-2026-0001",
  businessName: "Sharma Foods Pvt. Ltd.",
  contactPerson: "Rajesh Sharma",
  email: "rajesh@sharmafoods.in",
  phone: "9876543210",
  gstin: "",
  cartJson: [],
};

const SAMPLE_ORDER = {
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
  notes: "Payment Method: NEFT",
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
};

describe("My Orders, Account Drawer with Logout Confirmation, and Full-Screen Notifications Page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMyOrdersMock.mockResolvedValue({ ok: true, data: [] });
    fetchMyAddressesMock.mockResolvedValue({ ok: true, data: [] });
    fetchMyNotificationsMock.mockResolvedValue({
      ok: true,
      data: { authenticated: true, notifications: [], unreadCount: 0 },
    });
    markMyNotificationsReadMock.mockResolvedValue({ ok: true, data: { markedCount: 1 } });
    customerSignOutMock.mockResolvedValue({ ok: true, data: true });
  });

  it("handles Email OTP sign-in and displays exact incorrect OTP message with retry and Resend OTP", async () => {
    requestBuyerAuthOtpMock.mockResolvedValueOnce({
      ok: true,
      data: { maskedEmail: "b***@company.com", deliveredViaProvider: true },
    });
    verifyBuyerLoginOtpMock.mockResolvedValueOnce({
      ok: false,
      message: "Incorrect OTP. Please try again or resend OTP.",
    });

    render(
      <MyOrdersDrawer
        open
        mode="orders"
        onClose={() => {}}
        customer={null}
        onAuthChange={() => {}}
      />,
    );

    expect(screen.getByText("Track a Guest Order")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Track Order" })).toHaveAttribute("href", "/track");
    expect(screen.getByRole("heading", { name: "Buyer Account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email Address *")).toBeInTheDocument();
    expect(screen.queryByText(/Use password instead/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email Address *"), {
      target: { value: "buyer@company.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Email Login OTP" }));

    await waitFor(() => {
      expect(screen.getByLabelText("6-Digit Email OTP *")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("6-Digit Email OTP *"), {
      target: { value: "000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify & Sign In" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Incorrect OTP. Please try again or resend OTP.",
      );
    });
    expect(screen.getByRole("button", { name: "Resend OTP" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Verify & Sign In" })).not.toBeDisabled();
  });

  it("renders My Orders with ONLY My Orders and Help & Support sections (no Account or Notifications)", async () => {
    fetchMyOrdersMock.mockResolvedValueOnce({ ok: true, data: [SAMPLE_ORDER] });

    render(
      <MyOrdersDrawer
        open
        mode="orders"
        onClose={() => {}}
        customer={SAMPLE_CUSTOMER}
        supportContact={{
          email: "support@primefreshoilmill.com",
          phone: "+91 98290 00000",
          phoneHref: "tel:+919829000000",
        }}
        onAuthChange={() => {}}
      />,
    );

    // Strictly 2 sections in My Orders: My Orders and Help & Support
    expect(screen.getByRole("button", { name: /^My Orders$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Help & Support/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /My Account/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Notifications/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Log Out/i })).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your Orders" })).toBeInTheDocument();
      expect(screen.getByText("PF-ORD-2026-0101")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "View Details" }));
    expect(screen.getByText(/Formal Quotation v1/i)).toBeInTheDocument();
    expect(screen.getByText("Plot 12, Sitapura, Jaipur, Rajasthan, 302022")).toBeInTheDocument();
    expect(screen.queryByText(/Billing:/i)).not.toBeInTheDocument();

    // Messages collapsed by default, opens on click
    expect(screen.queryByPlaceholderText("Message Prime Fresh…")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Messages$/i }));
    expect(screen.getByPlaceholderText("Message Prime Fresh…")).toBeInTheDocument();

    // Cancel Order confirmation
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

    // Help & Support section
    fireEvent.click(screen.getByRole("button", { name: /Help & Support/i }));
    expect(screen.getByRole("link", { name: "support@primefreshoilmill.com" })).toHaveAttribute(
      "href",
      "mailto:support@primefreshoilmill.com",
    );
  });

  it("renders simplified Account drawer without duplicate Account Info or pencil button, hides empty GSTIN, and keeps Edit Details + Logout confirmation", async () => {
    const onAuthChange = vi.fn();
    fetchMyAddressesMock.mockResolvedValueOnce({
      ok: true,
      data: [
        {
          id: "addr-1",
          addressType: "shipping",
          line1: "Plot 12, Sitapura",
          line2: "",
          city: "Jaipur",
          state: "Rajasthan",
          postalCode: "302022",
          isDefault: true,
        },
        {
          id: "addr-2",
          addressType: "shipping",
          line1: "45 Industrial Area",
          line2: "",
          city: "Kota",
          state: "Rajasthan",
          postalCode: "324001",
          isDefault: false,
        },
      ],
    });

    render(
      <MyOrdersDrawer
        open
        mode="account"
        onClose={() => {}}
        customer={SAMPLE_CUSTOMER}
        onAuthChange={onAuthChange}
      />,
    );

    expect(screen.getByRole("heading", { name: "My Account" })).toBeInTheDocument();
    expect(screen.getByText("Business Details")).toBeInTheDocument();
    expect(screen.getByText("Delivery Address")).toBeInTheDocument();

    // No separate Account Information accordion, no duplicate pencil edit button, no empty GSTIN row
    expect(screen.queryByRole("button", { name: /Account Information/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit account details/i })).not.toBeInTheDocument();
    expect(screen.queryByText("GSTIN")).not.toBeInTheDocument();

    // Shows default delivery address cleanly without repeated DELIVERY / DEFAULT pills, plus minimal +1 more link
    await waitFor(() => {
      expect(screen.getByText("Plot 12, Sitapura, Jaipur, Rajasthan, 302022")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /\+1 more · Manage/i })).toBeInTheDocument();
    });

    // Collapsible Link Guest Orders
    const linkBtn = screen.getByRole("button", { name: /Link Guest Orders/i });
    expect(linkBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(linkBtn);
    expect(screen.getByRole("button", { name: "By Email" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "By Mobile (Legacy)" })).toBeInTheDocument();

    // Single Edit Details button opens unified form
    fireEvent.click(screen.getByRole("button", { name: "Edit Details" }));
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeInTheDocument();
    expect(screen.getByText("Saved Delivery Addresses")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add Address/i })).toBeInTheDocument();

    // Logout confirmation dialog: No keeps user signed in, Yes signs out
    fireEvent.click(screen.getByRole("button", { name: /Log Out/i }));
    expect(screen.getByText("Do you want to log out?")).toBeInTheDocument();
    expect(customerSignOutMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(screen.queryByText("Do you want to log out?")).not.toBeInTheDocument();
    expect(customerSignOutMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Log Out/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    await waitFor(() => {
      expect(customerSignOutMock).toHaveBeenCalledTimes(1);
      expect(onAuthChange).toHaveBeenCalledWith(null);
    });
  });

  it("renders dedicated full-screen NotificationsPage with Back button, auto-marks viewed notifications as read, and deduplicates", async () => {
    fetchMyNotificationsMock.mockResolvedValueOnce({
      ok: true,
      data: {
        authenticated: true,
        unreadCount: 1,
        notifications: [
          {
            id: "notif-1",
            orderId: "ord-1",
            orderNumber: "PF-ORD-2026-0101",
            eventType: "order_confirmed",
            channel: "in_app",
            recipient: "rajesh@sharmafoods.in",
            subject: "Order Confirmed | Prime Fresh Oil Mills",
            body: "Verbose body",
            status: "sent",
            providerName: "Prime Fresh Website",
            errorMessage: "",
            isRead: false,
            readAt: null,
            createdAt: "2026-12-19T05:12:00.000Z",
          },
          {
            id: "notif-dup",
            orderId: "ord-1",
            orderNumber: "PF-ORD-2026-0101",
            eventType: "order_confirmed",
            channel: "in_app",
            recipient: "rajesh@sharmafoods.in",
            subject: "Order Confirmed | Prime Fresh Oil Mills",
            body: "Duplicate",
            status: "sent",
            providerName: "Prime Fresh Website",
            errorMessage: "",
            isRead: true,
            readAt: "2026-12-19T05:13:00.000Z",
            createdAt: "2026-12-19T05:11:00.000Z",
          },
        ],
      },
    });

    render(<NotificationsPage />);

    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Notifications" })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getAllByText("Order Confirmed")).toHaveLength(1);
      expect(screen.getByText("Your order PF-ORD-2026-0101 is confirmed.")).toBeInTheDocument();
      expect(markMyNotificationsReadMock).toHaveBeenCalledWith({ data: {} });
    });
  });
});
