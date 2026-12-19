import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_PERMISSIONS } from "@backend/middlewares/rbac";
import type { OrderStatus, StaffPrincipal } from "@backend/models/types";
import {
  getValidNextOrderStatuses,
  humanizeActionLabel,
} from "@frontend/components/admin/admin-ui";

const {
  getAdminAuthStateMock,
  fetchAdminDashboardMock,
  markNotificationsReadMock,
  fetchAdminEnquiriesMock,
  fetchAdminOrdersMock,
  fetchAdminInventoryMock,
  fetchAdminCatalogMock,
  fetchAdminCustomersMock,
  fetchAdminQuotationsMock,
  fetchAdminPricingLogisticsMock,
  fetchAdminSettingsMock,
  fetchAdminAuditLogsMock,
  saveAdminProductMock,
  saveAdminSettingsMock,
  recordStockMovementMock,
} = vi.hoisted(() => ({
  getAdminAuthStateMock: vi.fn(),
  fetchAdminDashboardMock: vi.fn(),
  markNotificationsReadMock: vi.fn(async () => ({ ok: true, data: true })),
  fetchAdminEnquiriesMock: vi.fn(),
  fetchAdminOrdersMock: vi.fn(),
  fetchAdminInventoryMock: vi.fn(),
  fetchAdminCatalogMock: vi.fn(),
  fetchAdminCustomersMock: vi.fn(),
  fetchAdminQuotationsMock: vi.fn(),
  fetchAdminPricingLogisticsMock: vi.fn(),
  fetchAdminSettingsMock: vi.fn(),
  fetchAdminAuditLogsMock: vi.fn(),
  saveAdminProductMock: vi.fn(async () => ({ ok: true, data: { id: "prod-new" } })),
  saveAdminSettingsMock: vi.fn(async () => ({ ok: true, data: true })),
  recordStockMovementMock: vi.fn(async () => ({ ok: true, data: true })),
}));

vi.mock("@backend/routes/admin.routes", () => ({
  getAdminAuthState: getAdminAuthStateMock,
  setupInitialSuperAdmin: vi.fn(),
  staffSignIn: vi.fn(),
  ownerKeySignIn: vi.fn(),
  staffSignOut: vi.fn(async () => ({ ok: true, data: true })),
  fetchAdminDashboard: fetchAdminDashboardMock,
  markNotificationsReadFn: markNotificationsReadMock,
  fetchAdminEnquiries: fetchAdminEnquiriesMock,
  fetchAdminEnquiryDetail: vi.fn(async () => ({ ok: false, message: "Not found" })),
  updateAdminEnquiryFn: vi.fn(async () => ({ ok: true, data: true })),
  addEnquiryNoteFn: vi.fn(async () => ({ ok: true, data: {} })),
  scheduleFollowUpFn: vi.fn(async () => ({ ok: true, data: {} })),
  updateFollowUpStatusFn: vi.fn(async () => ({ ok: true, data: true })),
  confirmDirectWholesaleOrderFn: vi.fn(async () => ({ ok: true, data: {} })),
  convertEnquiryToCustomerFn: vi.fn(async () => ({ ok: true, data: {} })),
  fetchAdminCustomers: fetchAdminCustomersMock,
  fetchAdminCustomerDetail: vi.fn(async () => ({ ok: false, message: "Not found" })),
  saveAdminCustomerFn: vi.fn(async () => ({ ok: true, data: {} })),
  archiveAdminCustomerFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchAdminQuotations: fetchAdminQuotationsMock,
  createAdminQuotationFn: vi.fn(async () => ({ ok: true, data: {} })),
  updateQuotationStatusFn: vi.fn(async () => ({ ok: true, data: true })),
  downloadQuotationPdfFn: vi.fn(async () => ({
    ok: true,
    data: { base64: "", fileName: "q.pdf" },
  })),
  fetchAdminOrders: fetchAdminOrdersMock,
  convertQuotationToOrderFn: vi.fn(async () => ({ ok: true, data: {} })),
  createManualOrderFn: vi.fn(async () => ({ ok: true, data: {} })),
  reviewAdminOrderFn: vi.fn(async () => ({ ok: true, data: true })),
  updateAdminOrderFn: vi.fn(async () => ({ ok: true, data: {} })),
  updateAdminOrderPricingFn: vi.fn(async () => ({ ok: true, data: { totalPaise: 0 } })),
  sendAdminOrderQuotationFn: vi.fn(async () => ({ ok: true, data: {} })),
  addAdminOrderMessageFn: vi.fn(async () => ({ ok: true, data: {} })),
  fetchNotificationProviderStatusFn: vi.fn(async () => ({ ok: true, data: {} })),
  fetchAdminCatalog: fetchAdminCatalogMock,
  saveAdminProductFn: saveAdminProductMock,
  deleteAdminProductFn: vi.fn(async () => ({ ok: true, data: true })),
  toggleAdminProductFn: vi.fn(async () => ({ ok: true, data: true })),
  saveAdminCategoryFn: vi.fn(async () => ({ ok: true, data: {} })),
  deleteAdminCategoryFn: vi.fn(async () => ({ ok: true, data: true })),
  saveAdminPackagingFn: vi.fn(async () => ({ ok: true, data: { id: "pk-1" } })),
  deleteAdminPackagingFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchAdminInventory: fetchAdminInventoryMock,
  recordStockMovementFn: recordStockMovementMock,
  fetchAdminDispatches: vi.fn(async () => ({ ok: true, data: [] })),
  saveAdminDispatchFn: vi.fn(async () => ({ ok: true, data: { stockDeductedCount: 0 } })),
  fetchAdminCms: vi.fn(async () => ({
    ok: true,
    data: { homepage: {}, pages: [], media: [], testimonials: [], faqs: [] },
  })),
  saveAdminHomepageFn: vi.fn(async () => ({ ok: true, data: true })),
  saveAdminWebsitePageFn: vi.fn(async () => ({ ok: true, data: true })),
  uploadMediaFileFn: vi.fn(async () => ({
    ok: true,
    data: { url: "/x.jpg", originalName: "x.jpg" },
  })),
  deleteMediaAssetFn: vi.fn(async () => ({ ok: true, data: true })),
  saveTestimonialFn: vi.fn(async () => ({ ok: true, data: true })),
  deleteTestimonialFn: vi.fn(async () => ({ ok: true, data: true })),
  saveFaqFn: vi.fn(async () => ({ ok: true, data: true })),
  deleteFaqFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchAdminDocuments: vi.fn(async () => ({ ok: true, data: [] })),
  uploadDocumentFn: vi.fn(async () => ({ ok: true, data: { fileName: "doc.pdf" } })),
  downloadDocumentFn: vi.fn(async () => ({
    ok: true,
    data: { base64: "", fileName: "d.pdf", mimeType: "application/pdf" },
  })),
  deleteDocumentFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchAdminReports: vi.fn(async () => ({
    ok: true,
    data: { conversionSummary: { rate: 50 }, salesByCustomer: [] },
  })),
  fetchAdminStaff: vi.fn(async () => ({
    ok: true,
    data: { roles: [], profiles: [], permissions: [], rolePerms: [] },
  })),
  createStaffMemberFn: vi.fn(async () => ({ ok: true, data: {} })),
  updateStaffMemberFn: vi.fn(async () => ({ ok: true, data: {} })),
  resetStaffPasswordFn: vi.fn(async () => ({ ok: true, data: true })),
  updateRolePermissionsFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchAdminSettings: fetchAdminSettingsMock,
  saveAdminSettingsFn: saveAdminSettingsMock,
  fetchAdminPricingLogisticsFn: fetchAdminPricingLogisticsMock,
  saveAdminPricingLogisticsFn: vi.fn(async () => ({ ok: true, data: {} })),
  fetchAdminAuditLogs: fetchAdminAuditLogsMock,
}));

vi.mock("@backend/routes/factory-money.routes", () => ({
  downloadProformaInvoicePdfFn: vi.fn(async () => ({
    ok: true,
    data: { base64: "", fileName: "pi.pdf" },
  })),
  downloadOrderConfirmationPdfFn: vi.fn(async () => ({
    ok: true,
    data: { base64: "", fileName: "oc.pdf" },
  })),
  downloadDeliveryChallanPdfFn: vi.fn(async () => ({
    ok: true,
    data: { base64: "", fileName: "dc.pdf" },
  })),
  fetchSuppliersFn: vi.fn(async () => ({ ok: true, data: { schemaPending: false, rows: [] } })),
  saveSupplierFn: vi.fn(async () => ({ ok: true, data: {} })),
  deleteSupplierFn: vi.fn(async () => ({ ok: true, data: { archived: false } })),
  fetchPurchasesFn: vi.fn(async () => ({ ok: true, data: { schemaPending: false, rows: [] } })),
  createPurchaseFn: vi.fn(async () => ({ ok: true, data: {} })),
  deletePurchaseFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchProductionBatchesFn: vi.fn(async () => ({
    ok: true,
    data: { schemaPending: false, rows: [] },
  })),
  createProductionBatchFn: vi.fn(async () => ({ ok: true, data: {} })),
  deleteProductionBatchFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchPaymentTransactionsFn: vi.fn(async () => ({
    ok: true,
    data: { schemaPending: false, rows: [] },
  })),
  recordPaymentTransactionFn: vi.fn(async () => ({ ok: true, data: {} })),
  fetchExpensesFn: vi.fn(async () => ({ ok: true, data: { schemaPending: false, rows: [] } })),
  createExpenseFn: vi.fn(async () => ({ ok: true, data: {} })),
  deleteExpenseFn: vi.fn(async () => ({ ok: true, data: true })),
  fetchInvoicesFn: vi.fn(async () => ({ ok: true, data: { schemaPending: false, rows: [] } })),
  createInvoiceFromOrderFn: vi.fn(async () => ({ ok: true, data: {} })),
  downloadInvoicePdfFn: vi.fn(async () => ({
    ok: true,
    data: { base64: "", fileName: "inv.pdf" },
  })),
}));

import { AdminPage } from "@frontend/pages/AdminPage";
import { ProductsModule } from "@frontend/components/admin/products-module";
import { SystemModule } from "@frontend/components/admin/system-module";

const OWNER_PRINCIPAL: StaffPrincipal = {
  id: "staff-1",
  fullName: "Puneet Garg",
  email: "owner@primefreshoilmill.com",
  roleId: "role-1",
  roleName: "Super Admin",
  permissions: ALL_PERMISSIONS.map((p) => p.code),
};

const SAMPLE_ORDERS = [
  {
    id: "ord-1",
    order_number: "PF-ORD-2026-0001",
    quotation_id: null,
    quotation_number: null,
    customer_id: "cust-1",
    customer_name: "Marwar Agro Traders",
    customer_contact: "Ramesh Jain",
    customer_phone: "9829011122",
    customer_email: "ramesh@marwar.in",
    customer_gstin: "08ABCDE1234F1Z5",
    status: "Request Received" as OrderStatus,
    intake_decision: null,
    reviewed_by: null,
    reviewed_at: null,
    pricing_confirmed: false,
    current_quotation_version: 0,
    customer_confirmed_at: null,
    payment_status: "Unpaid",
    subtotal_paise: 0,
    discount_paise: 0,
    tax_paise: 0,
    freight_paise: 0,
    total_paise: 0,
    paid_paise: 0,
    delivery_address: "Sitapura, Jaipur",
    billing_address: "Sitapura, Jaipur",
    expected_delivery_date: null,
    notes: "",
    created_at: "2026-12-18T10:00:00Z",
    updated_at: "2026-12-18T10:00:00Z",
    items: [
      {
        id: "item-1",
        order_id: "ord-1",
        product_id: "prod-1",
        product_name: "Yellow Mustard Oil",
        packaging: "15 Litre Tin",
        quantity: 150,
        unit: "litres",
        unit_price_paise: 0,
        gst_rate_bps: 500,
        line_total_paise: 0,
      },
    ],
    revisions: [],
    dispatches: [],
    messages: [],
    notifications: [],
    history: [],
  },
  {
    id: "ord-2",
    order_number: "PF-ORD-2026-0002",
    quotation_id: null,
    quotation_number: null,
    customer_id: "cust-2",
    customer_name: "Jaipur Foods LLP",
    customer_contact: "Anita Sharma",
    customer_phone: "9829033344",
    customer_email: "anita@jaipurfoods.in",
    customer_gstin: "",
    status: "Delivered" as OrderStatus,
    intake_decision: "Accepted",
    reviewed_by: "Puneet Garg",
    reviewed_at: "2026-12-15T10:00:00Z",
    pricing_confirmed: true,
    current_quotation_version: 1,
    customer_confirmed_at: "2026-12-15T12:00:00Z",
    payment_status: "Partial",
    subtotal_paise: 3000000,
    discount_paise: 0,
    tax_paise: 150000,
    freight_paise: 50000,
    total_paise: 3200000,
    paid_paise: 2000000,
    delivery_address: "VKI Area, Jaipur",
    billing_address: "VKI Area, Jaipur",
    expected_delivery_date: "2026-12-17",
    notes: "",
    created_at: "2026-12-14T10:00:00Z",
    updated_at: "2026-12-17T10:00:00Z",
    items: [
      {
        id: "item-2",
        order_id: "ord-2",
        product_id: "prod-1",
        product_name: "Yellow Mustard Oil",
        packaging: "15 Litre Tin",
        quantity: 120,
        unit: "litres",
        unit_price_paise: 25000,
        gst_rate_bps: 500,
        line_total_paise: 3150000,
      },
    ],
    revisions: [],
    dispatches: [],
    messages: [],
    notifications: [],
    history: [
      {
        id: "h-1",
        action: "order_created",
        status: "Request Received",
        created_at: "2026-12-14T10:00:00Z",
      },
    ],
  },
];

const SAMPLE_CATALOG = {
  categories: [
    {
      id: "cat-1",
      name: "Edible Oils",
      slug: "edible-oils",
      description: "Cold-pressed oils",
      image_url: "",
      sort_order: 1,
      is_active: 1,
      product_count: 1,
    },
  ],
  products: [
    {
      id: "prod-1",
      slug: "yellow-mustard-oil",
      name: "Yellow Mustard Oil",
      category_id: "cat-1",
      category_name: "Edible Oils",
      category_slug: "edible-oils",
      short_description: "Cold-pressed yellow mustard oil",
      description: "Full product description for commercial buyers.",
      main_image_url: "/images/yellow-mustard-oil.jpg",
      moq: "100 litres",
      applications: ["Cooking", "Pickles"],
      datasheet_url: "/docs/ymo.pdf",
      is_active: 1,
      is_featured: 1,
      archived_at: null,
      created_at: "2026-12-01",
      updated_at: "2026-12-01",
      images: [],
      packaging: [],
      specifications: [],
    },
  ],
  packagingVariants: [],
};

describe("Prime Fresh Admin Panel — Mobile-First Redesign UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn();

    getAdminAuthStateMock.mockResolvedValue({
      authenticated: true,
      principal: OWNER_PRINCIPAL,
      needsBootstrap: false,
      ownerKeyEnabled: true,
      configError: "",
    });

    fetchAdminDashboardMock.mockResolvedValue({
      ok: true,
      data: {
        notifications: [
          {
            id: "notif-1",
            title: "New Order PF-ORD-2026-0001",
            body: "Marwar Agro Traders requested 150 litres Yellow Mustard Oil.",
            kind: "order",
            entity_type: "order",
            entity_id: "ord-1",
            is_read: 0,
            created_at: "2026-12-18T10:00:00Z",
          },
        ],
        unreadNotifications: 1,
      },
    });

    fetchAdminEnquiriesMock.mockResolvedValue({
      ok: true,
      data: {
        rows: [
          {
            id: "enq-1",
            enquiry_code: "PF-ENQ-2026-0010",
            company_name: "Bikaner Sweets",
            full_name: "Suresh Agarwal",
            email: "suresh@bikanersweets.in",
            phone: "9829055566",
            gstin: "",
            buyer_category: "FMCG / Food Manufacturer",
            product_name: "Yellow Mustard Oil",
            quantity: 500,
            unit: "litres",
            packaging_preference: "15 Litre Tin",
            delivery_location: "Bikaner, Rajasthan",
            requirements: "Monthly supply",
            status: "New",
            lost_reason: "",
            assigned_to: null,
            assigned_name: null,
            customer_id: null,
            created_at: "2026-12-18T09:00:00Z",
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
        staffOptions: [{ id: "staff-1", full_name: "Puneet Garg" }],
      },
    });

    fetchAdminOrdersMock.mockResolvedValue({
      ok: true,
      data: SAMPLE_ORDERS,
    });

    fetchAdminInventoryMock.mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: "inv-1",
            warehouse: "Jaipur Main Mill",
            product_name: "Yellow Mustard Oil",
            item_type: "product",
            quantity: 200,
            reservedQuantity: 50,
            netAvailableQuantity: 150,
            unit: "litres",
            reorderLevel: 300,
            isLowStock: true,
          },
        ],
        movements: [],
      },
    });

    fetchAdminCatalogMock.mockResolvedValue({ ok: true, data: SAMPLE_CATALOG });
    fetchAdminCustomersMock.mockResolvedValue({ ok: true, data: [] });
    fetchAdminQuotationsMock.mockResolvedValue({ ok: true, data: [] });
    fetchAdminPricingLogisticsMock.mockResolvedValue({
      ok: true,
      data: {
        defaultDeliveryDays: 7,
        defaultDeliveryNote: "Within 7 days",
        defaultGstRateBps: 500,
        productPricing: {},
        deliveryZones: [],
        otherCharges: [],
        pricingChangeLog: [],
      },
    });
    fetchAdminSettingsMock.mockResolvedValue({
      ok: true,
      data: {
        business: {
          legalName: "PRIME FRESH OIL MILLS",
          tradeName: "Prime Fresh Oil Mills",
          addressLine1: "Jaipur",
          addressLine2: "",
          city: "Jaipur",
          state: "Rajasthan",
          country: "India",
          gstin: "08ABKFP4312R1ZN",
          fssai: "22226067009835",
          phone: "9057292529",
          email: "owner@primefreshoilmill.com",
          whatsappNumber: "919057292529",
          quotationPrefix: "PF-QTN",
          orderPrefix: "PF-ORD",
          enquiryPrefix: "PF-ENQ",
          dispatchPrefix: "PF-DSP",
          defaultGstRatePercent: 5,
          defaultPaymentTerms: "50% advance",
          inventoryWorkflowNote: "",
          businessHours: "Mon-Sat 9am-7pm",
          bankAccountName: "PRIME FRESH OIL MILLS",
          bankName: "HDFC Bank",
          bankAccountNumber: "1234567890",
          bankIfsc: "HDFC0001234",
          bankBranch: "Jaipur",
          upiId: "primefresh@upi",
        },
        integrations: {
          email: {
            enabled: false,
            provider: "SMTP",
            fromAddress: "",
            notifyAdminEmail: "",
            statusNote: "Not set",
          },
          whatsapp: {
            enabled: false,
            phoneNumber: "919057292529",
            apiProvider: "None",
            statusNote: "Direct link",
          },
          maps: {
            enabled: true,
            embedUrl: "",
            searchUrl: "https://maps.google.com",
            statusNote: "OK",
          },
          analytics: { enabled: false, provider: "None", measurementId: "", statusNote: "Off" },
        },
        envStatus: {
          emailCredentialsPresent: false,
          whatsappCredentialsPresent: false,
          supabaseStatus: {
            connected: false,
            projectHost: "",
            schemaReady: false,
            message: "Local SQLite",
          },
        },
      },
    });
    fetchAdminAuditLogsMock.mockResolvedValue({
      ok: true,
      data: {
        notificationLogs: [
          {
            id: "nl-1",
            orderId: "ord-1",
            customerId: "cust-1",
            eventType: "order_received",
            channel: "email",
            recipient: "buyer@marwar.in",
            subject: "Order received",
            body: "Order received",
            status: "sent",
            providerName: "Resend",
            errorMessage: "",
            createdAt: "2026-12-18T10:00:00Z",
          },
        ],
        auditLogs: [
          {
            id: "al-1",
            actor_name: "Owner",
            action: "order_accepted",
            entity_type: "order",
            entity_id: "ord-1",
            details_json: "{}",
            created_at: "2026-12-18T10:05:00Z",
          },
        ],
        loginHistory: [
          {
            id: "lh-1",
            email: "owner@primefreshoilmill.com",
            success: 1,
            ip_address: "127.0.0.1",
            reason: "",
            created_at: "2026-12-18T09:00:00Z",
          },
        ],
      },
    });
  });

  it("renders 5-tab mobile nav, immediate attention feed, unified Products+Stock tabs, Order History, and Notifications inbox", async () => {
    render(<AdminPage />);

    // Home dashboard answers core owner questions immediately
    await waitFor(() => {
      expect(screen.getByText("Needs Attention")).toBeInTheDocument();
    });
    expect(screen.getByText("New Enquiries")).toBeInTheDocument();
    expect(screen.getByText("Active Orders")).toBeInTheDocument();
    expect(screen.getByText("Available Stock")).toBeInTheDocument();
    expect(screen.getByText("Pending Payments")).toBeInTheDocument();
    expect(screen.getByText("₹12,000")).toBeInTheDocument();
    expect(screen.getAllByText("Marwar Agro Traders").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Bikaner Sweets")).toBeInTheDocument();

    // Fixed 5-tab bottom navigation
    const mobileNav = screen.getByRole("navigation", { name: "Primary mobile navigation" });
    for (const label of ["Home", "Orders", "Enquiries", "Products", "More"]) {
      expect(
        within(mobileNav).getByRole("button", { name: new RegExp(label, "i") }),
      ).toBeInTheDocument();
    }

    // Unified Products tab includes Products, Stock, Rates & Delivery, Categories & Packs
    fireEvent.click(within(mobileNav).getByRole("button", { name: /Products/i }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "Stock" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("tab", { name: "Stock" }));
    await waitFor(() => {
      expect(screen.getByText(/Low Stock \(1\)/i)).toBeInTheDocument();
    });

    // Clicking Restock pre-fills Stock Update form in 1 tap
    fireEvent.click(screen.getByRole("button", { name: "Restock" }));
    const productInput = screen.getByLabelText(/Product \/ Item \*/i) as HTMLInputElement;
    expect(productInput.value).toBe("Yellow Mustard Oil");

    // More hub -> Order History shows Delivered/Cancelled orders
    fireEvent.click(within(mobileNav).getByRole("button", { name: /More/i }));
    fireEvent.click(screen.getByRole("button", { name: /Completed & cancelled orders/i }));
    await waitFor(() => {
      expect(screen.getByText("Jaipur Foods LLP")).toBeInTheDocument();
    });

    // Tapping a card opens focused Order Detail with 5-step stepper
    fireEvent.click(screen.getByText("Jaipur Foods LLP"));
    await waitFor(() => {
      expect(screen.getByLabelText("Order progress")).toBeInTheDocument();
      expect(screen.getByText("Balance Due")).toBeInTheDocument();
    });

    // Bell icon opens Notifications inbox & automatically marks unread notifications as read
    fireEvent.click(screen.getAllByRole("button", { name: /Notifications \(1 unread\)/i })[0]!);
    await waitFor(() => {
      expect(screen.getByText("New Order PF-ORD-2026-0001")).toBeInTheDocument();
      expect(markNotificationsReadMock).toHaveBeenCalledTimes(1);
    });
    // Notification remains accessible in history after being marked read
    expect(screen.getByText("New Order PF-ORD-2026-0001")).toBeInTheDocument();

    // Viewing Sent Alerts, Activity, and Sign-Ins clears their unseen counts to 0
    const alertsTab = screen.getByRole("tab", { name: /Sent Alerts/i });
    expect(alertsTab).toHaveTextContent("1");
    fireEvent.click(alertsTab);
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /^Sent Alerts$/i })).toBeInTheDocument();
    });

    const activityTab = screen.getByRole("tab", { name: /Activity/i });
    expect(activityTab).toHaveTextContent("1");
    fireEvent.click(activityTab);
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /^Activity$/i })).toBeInTheDocument();
    });

    const loginsTab = screen.getByRole("tab", { name: /Sign-Ins/i });
    expect(loginsTab).toHaveTextContent("1");
    fireEvent.click(loginsTab);
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /^Sign-Ins$/i })).toBeInTheDocument();
    });
  });

  it("enforces valid order status transitions and humanizes activity labels", () => {
    // Request Received cannot jump to Delivered or Confirmed without buyer approval
    const preConfirmNoApproval = getValidNextOrderStatuses("Request Received", false);
    expect(preConfirmNoApproval).not.toContain("Delivered");
    expect(preConfirmNoApproval).not.toContain("Confirmed");
    expect(preConfirmNoApproval).toContain("Cancelled");

    // With customer approval, Confirmed becomes allowed
    const preConfirmApproved = getValidNextOrderStatuses("Awaiting Customer Confirmation", true);
    expect(preConfirmApproved).toContain("Confirmed");
    expect(preConfirmApproved).not.toContain("Dispatched");

    // Terminal orders cannot change status
    expect(getValidNextOrderStatuses("Delivered", true)).toEqual([]);
    expect(getValidNextOrderStatuses("Cancelled", true)).toEqual([]);

    expect(humanizeActionLabel("quotation_sent")).toBe("Price quote sent");
    expect(humanizeActionLabel("order_created")).toBe("Order received");
  });

  it("keeps collapsed FormData fields mounted in ProductsModule and SystemModule settings", async () => {
    // 1. ProductsModule: collapsed AdminExpandable keeps description/datasheetUrl in FormData
    const { unmount } = render(<ProductsModule principal={OWNER_PRINCIPAL} section="products" />);
    await waitFor(() => {
      expect(screen.getByText("Yellow Mustard Oil")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Product" }));

    await waitFor(() => {
      expect(saveAdminProductMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: "Yellow Mustard Oil",
            description: "Full product description for commercial buyers.",
            datasheetUrl: "/docs/ymo.pdf",
          }),
        }),
      );
    });
    unmount();

    // 2. SystemModule settings: collapsed AdminExpandable preserves prefixes & integration config
    render(<SystemModule section="settings" principal={OWNER_PRINCIPAL} />);
    await waitFor(() => {
      expect(screen.getByText("Business & GST Details")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Business Details" }));

    await waitFor(() => {
      expect(saveAdminSettingsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            business: expect.objectContaining({
              quotationPrefix: "PF-QTN",
              orderPrefix: "PF-ORD",
              whatsappNumber: "919057292529",
            }),
          }),
        }),
      );
    });
  });
});
