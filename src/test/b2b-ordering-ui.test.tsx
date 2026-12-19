import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductDetail } from "@backend/models/types";
import type { PricingLogisticsConfig } from "@backend/models/pricing";
import { CART_STORAGE_KEY, buildPackCartItem, summarizeCartByUnit } from "@frontend/services/cart";

const {
  submitBulkOrderMock,
  getCustomerAuthMock,
  syncCartMock,
  fetchMyOrdersMock,
  confirmMyOrderMock,
  customerSignInMock,
  customerSignUpMock,
  customerSignOutMock,
} = vi.hoisted(() => ({
  submitBulkOrderMock: vi.fn(),
  getCustomerAuthMock: vi.fn(async (): Promise<{ authenticated: boolean; customer: unknown }> => ({
    authenticated: false,
    customer: null,
  })),
  syncCartMock: vi.fn(async () => ({ ok: true, data: { synced: true } })),
  fetchMyOrdersMock: vi.fn(
    async (): Promise<{ ok: boolean; data: unknown[]; message?: string }> => ({
      ok: true,
      data: [],
    }),
  ),
  confirmMyOrderMock: vi.fn(async () => ({
    ok: true,
    data: { confirmed: true, confirmedAt: "2026-12-12T10:00:00Z" },
  })),
  customerSignInMock: vi.fn(),
  customerSignUpMock: vi.fn(),
  customerSignOutMock: vi.fn(async () => ({ ok: true, data: true })),
}));

vi.mock("@backend/routes/public.routes", () => ({
  fetchPublicSite: vi.fn(async () => ({ products: [] })),
  submitPublicRfq: vi.fn(),
}));

vi.mock("@backend/routes/customer.routes", () => ({
  getCustomerAuthStateFn: getCustomerAuthMock,
  syncCustomerCartFn: syncCartMock,
  submitPublicBulkOrderFn: submitBulkOrderMock,
  fetchMyOrdersFn: fetchMyOrdersMock,
  confirmMyOrderFn: confirmMyOrderMock,
  cancelMyOrderFn: vi.fn(async () => ({ ok: true, data: { cancelled: true } })),
  customerSignInFn: customerSignInMock,
  customerSignUpFn: customerSignUpMock,
  customerSignOutFn: customerSignOutMock,
  fetchMyAddressesFn: vi.fn(async () => ({ ok: true, data: [] })),
  fetchMyNotificationsFn: vi.fn(async () => ({
    ok: true,
    data: { authenticated: true, notifications: [], unreadCount: 0 },
  })),
  markMyNotificationsReadFn: vi.fn(async () => ({ ok: true, data: { markedCount: 0 } })),
  saveMyAddressFn: vi.fn(async () => ({ ok: true, data: {} })),
  deleteMyAddressFn: vi.fn(async () => ({ ok: true, data: true })),
  updateMyProfileFn: vi.fn(async () => ({ ok: true, data: {} })),
  respondMyOrderQuotationFn: vi.fn(async () => ({ ok: true, data: {} })),
  addMyOrderMessageFn: vi.fn(async () => ({ ok: true, data: {} })),
  requestBuyerAuthOtpFn: vi.fn(async () => ({ ok: true, data: {} })),
  verifyBuyerLoginOtpFn: vi.fn(async () => ({ ok: true, data: {} })),
  verifyBuyerSignUpOtpFn: vi.fn(async () => ({ ok: true, data: {} })),
  requestLinkGuestOrdersOtpFn: vi.fn(async () => ({ ok: true, data: {} })),
  verifyAndLinkGuestOrdersFn: vi.fn(async () => ({ ok: true, data: {} })),
}));

import { HomePage } from "@frontend/pages/HomePage";

const SAMPLE_PRODUCTS: ProductDetail[] = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    slug: "yellow-mustard-oil",
    name: "Yellow Mustard Oil",
    category_id: "c1",
    category_name: "Edible Oils",
    category_slug: "edible-oils",
    short_description: "Our bestselling oil.",
    description: "Cold-pressed yellow mustard oil for bulk brands.",
    main_image_url: "",
    moq: "200 litres",
    applications: ["Private Label", "Food Processing"],
    datasheet_url: "",
    is_active: 1,
    is_featured: 1,
    archived_at: null,
    created_at: "2026-12-01",
    updated_at: "2026-12-01",
    images: [],
    packaging: [
      {
        id: "22222222-2222-4222-8222-222222222201",
        product_id: "11111111-1111-4111-8111-111111111101",
        name: "15 L Sealed Tin",
        pack_size: "15",
        unit: "litres",
        material: "Tinplate",
        notes: "",
        is_active: 1,
      },
    ],
    specifications: [
      {
        id: "s1",
        product_id: "11111111-1111-4111-8111-111111111101",
        spec_key: "Grade",
        spec_value: "Commercial Bulk Grade",
        unit: "",
        sort_order: 1,
      },
    ],
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    slug: "yellow-mustard-seeds",
    name: "Yellow Mustard Seeds",
    category_id: "c2",
    category_name: "Edible Seeds",
    category_slug: "edible-seeds",
    short_description: "Available for bulk supply enquiries.",
    description: "Cleaned yellow mustard seeds for mills and spice processors.",
    main_image_url: "/images/yellow-mustard-seeds.jpg",
    moq: "",
    applications: [],
    datasheet_url: "",
    is_active: 1,
    is_featured: 0,
    archived_at: null,
    created_at: "2026-12-01",
    updated_at: "2026-12-01",
    images: [],
    packaging: [],
    specifications: [],
  },
  {
    id: "11111111-1111-4111-8111-111111111103",
    slug: "yellow-mustard-cake",
    name: "Yellow Mustard Cake",
    category_id: "c3",
    category_name: "De-oiled Cakes",
    category_slug: "de-oiled-cakes",
    short_description: "De-oiled cake, available for bulk enquiries.",
    description: "De-oiled yellow mustard cake for commercial feed supply.",
    main_image_url: "/images/yellow-mustard-cake.jpg",
    moq: "",
    applications: [],
    datasheet_url: "",
    is_active: 1,
    is_featured: 0,
    archived_at: null,
    created_at: "2026-12-01",
    updated_at: "2026-12-01",
    images: [],
    packaging: [],
    specifications: [],
  },
];

describe("Prime Fresh B2B Storefront Ordering UI", () => {
  beforeEach(() => {
    window.localStorage.clear();
    submitBulkOrderMock.mockReset();
    getCustomerAuthMock.mockResolvedValue({ authenticated: false, customer: null });
    fetchMyOrdersMock.mockResolvedValue({ ok: true, data: [] });
    confirmMyOrderMock.mockClear();
  });

  it("opens product details, adds all 3 categories with exact pack math, never mixes units, edits/removes, and persists across refresh", async () => {
    const { unmount } = render(<HomePage initialProducts={SAMPLE_PRODUCTS} />);

    // 1. Open Edible Oil product details & verify configured MOQ, spec & packaging variant
    fireEvent.click(screen.getByRole("button", { name: "Yellow Mustard Oil" }));
    let dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("200 litres")).toBeInTheDocument();
    expect(within(dialog).getByText("Commercial Bulk Grade")).toBeInTheDocument();
    // 10 packs × 15 L Sealed Tin = 150 litres
    expect(within(dialog).getAllByText(/150 litres/).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(within(dialog).getByRole("button", { name: /Add to Cart/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close product details" }));

    // 2. Open Edible Seeds product -> select 20 bags × 50 kg = 1,000 kg
    fireEvent.click(screen.getByRole("button", { name: "Yellow Mustard Seeds" }));
    dialog = screen.getByRole("dialog");
    const bagsInput = within(dialog).getByLabelText(/Number of bags/i);
    fireEvent.change(bagsInput, { target: { value: "20" } });
    expect(within(dialog).getAllByText(/1,000 kg/).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(within(dialog).getByRole("button", { name: /Add to Cart/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close product details" }));

    // 3. Open De-oiled Cakes product -> select Bulk Kilograms (250 kg)
    fireEvent.click(screen.getByRole("button", { name: "Yellow Mustard Cake" }));
    dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Packaging or unit format/i), {
      target: { value: "bulk:kg" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Quantity \(kg\)/i), {
      target: { value: "250" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Add to Cart/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close product details" }));

    // Open Basket -> verify 3 items & separated unit summary (150 litres AND 1,250 kg — NEVER mixed!)
    fireEvent.click(screen.getByRole("button", { name: /Order Basket \(3 items\)/i }));
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Order Basket (3)")).toBeInTheDocument();
    expect(within(dialog).getAllByText("150 litres").length).toBeGreaterThanOrEqual(2);
    expect(within(dialog).getByText("1,250 kg")).toBeInTheDocument();

    // Edit quantity of Yellow Mustard Seeds from 20 bags to 25 bags -> 1,250 kg + 250 kg = 1,500 kg
    fireEvent.change(within(dialog).getByLabelText("Quantity for Yellow Mustard Seeds"), {
      target: { value: "25" },
    });
    expect(within(dialog).getByText("1,500 kg")).toBeInTheDocument();

    // Remove Yellow Mustard Cake -> 2 items remain (150 litres and 1,250 kg)
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove Yellow Mustard Cake" }));
    expect(within(dialog).getByText("Order Basket (2)")).toBeInTheDocument();
    expect(within(dialog).getAllByText("1,250 kg").length).toBeGreaterThanOrEqual(2);

    // 6. Simulate page refresh (unmount & re-render) -> cart persists from localStorage!
    expect(window.localStorage.getItem(CART_STORAGE_KEY)).toBeTruthy();
    unmount();

    render(<HomePage initialProducts={SAMPLE_PRODUCTS} />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Order Basket \(2 items\)/i })).toBeInTheDocument();
    });
  });

  it("handles failed bulk order submission without losing data, then succeeds cleanly on retry", async () => {
    // Pre-seed cart with 20 bags × 50 kg Yellow Mustard Seeds
    const seedItem = buildPackCartItem({
      productId: SAMPLE_PRODUCTS[1]!.id,
      productName: "Yellow Mustard Seeds",
      categoryFamily: "Seeds",
      packagingMode: "pack",
      packUnitLabel: "bags",
      packCount: 20,
      packSize: 50,
      baseUnit: "kg",
    });
    expect(seedItem.totalQuantity).toBe(1000);
    expect(summarizeCartByUnit([seedItem])).toEqual([{ unit: "kg", total: 1000, lineCount: 1 }]);
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([seedItem]));

    submitBulkOrderMock.mockResolvedValueOnce({
      ok: false,
      message: "Temporary server error. Please retry.",
    });

    render(<HomePage initialProducts={SAMPLE_PRODUCTS} />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Order Basket \(1 items\)/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Order Basket \(1 items\)/i }));
    const drawer = screen.getByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: /Proceed to Order Request/i }));

    fireEvent.change(within(drawer).getByLabelText(/Business \/ Company Name/i), {
      target: { value: "Marwar Spice Co." },
    });
    fireEvent.change(within(drawer).getByLabelText(/Contact Person/i), {
      target: { value: "Suresh Agarwal" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Phone Number/i), {
      target: { value: "+91 98290 88888" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Email Address/i), {
      target: { value: "suresh@marwarspice.in" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Delivery Location/i), {
      target: { value: "Jodhpur, Rajasthan" },
    });

    fireEvent.click(
      within(drawer).getByRole("checkbox", { name: /I confirm these B2B order details/i }),
    );
    fireEvent.click(within(drawer).getByRole("button", { name: "Request Bulk Order" }));

    await waitFor(() => {
      expect(within(drawer).getByRole("alert")).toHaveTextContent(
        "Temporary server error. Please retry.",
      );
    });

    // Data preserved after failure!
    expect(
      (within(drawer).getByLabelText(/Business \/ Company Name/i) as HTMLInputElement).value,
    ).toBe("Marwar Spice Co.");
    expect((within(drawer).getByLabelText(/Delivery Location/i) as HTMLInputElement).value).toBe(
      "Jodhpur, Rajasthan",
    );

    const firstReqId = submitBulkOrderMock.mock.calls[0]?.[0]?.data?.requestId;

    // Retry succeeds with same requestId
    let resolveReq!: (v: unknown) => void;
    submitBulkOrderMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveReq = resolve;
        }),
    );

    const submitBtn = screen.getByRole("button", { name: "Request Bulk Order" });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn); // Double-click guard
    expect(submitBulkOrderMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Submitting..." })).toBeDisabled();

    await act(async () => {
      resolveReq({
        ok: true,
        data: {
          orderId: "33333333-3333-4333-8333-333333333333",
          orderNumber: "PF-ORD-2026-0009",
          status: "Request Received",
          duplicate: false,
          signedIn: false,
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/Reference PF-ORD-2026-0009/i)).toBeInTheDocument();
    });
    expect(submitBulkOrderMock.mock.calls[1]?.[0]?.data?.requestId).toBe(firstReqId);
    expect(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY) || "[]")).toHaveLength(0);
  });

  it("displays private customer order history with pricing, dispatch info, and Confirm Order action", async () => {
    getCustomerAuthMock.mockResolvedValue({
      authenticated: true,
      customer: {
        id: "cust-1",
        customerCode: "PF-CUST-2026-0001",
        businessName: "Jaipur Foods LLP",
        contactPerson: "Anita Verma",
        email: "anita@jaipurfoods.in",
        phone: "+91 98290 77777",
        gstin: "08ABCDE1234F1Z5",
        cartJson: [],
      },
    });
    fetchMyOrdersMock.mockResolvedValue({
      ok: true,
      data: [
        {
          id: "44444444-4444-4444-8444-444444444444",
          orderNumber: "PF-ORD-2026-0011",
          status: "Awaiting Customer Confirmation",
          paymentStatus: "Unpaid",
          pricingConfirmed: true,
          customerConfirmedAt: null,
          subtotalPaise: 15000000,
          discountPaise: 0,
          taxPaise: 750000,
          freightPaise: 500000,
          totalPaise: 16250000,
          paidPaise: 0,
          deliveryAddress: "Sitapura Industrial Area, Jaipur",
          expectedDeliveryDate: "2026-12-20",
          notes: "",
          createdAt: "2026-12-12T10:00:00Z",
          updatedAt: "2026-12-12T11:00:00Z",
          items: [
            {
              id: "oi-1",
              productId: SAMPLE_PRODUCTS[1]!.id,
              productName: "Yellow Mustard Seeds",
              packaging: "20 bags × 50 kg",
              quantity: 1000,
              unit: "kg",
              unitPricePaise: 15000,
              gstRateBps: 500,
              lineTotalPaise: 15750000,
            },
          ],
          dispatches: [
            {
              id: "d-1",
              dispatchNumber: "PF-DSP-2026-0001",
              transporterName: "Jaipur Roadlines",
              vehicleNumber: "RJ14GB1122",
              lrNumber: "LR-901",
              dispatchDate: "2026-12-15",
              expectedArrival: "2026-12-16",
              deliveryConfirmedAt: null,
              status: "Scheduled",
            },
          ],
        },
      ],
    });

    render(<HomePage initialProducts={SAMPLE_PRODUCTS} />);
    fireEvent.click(screen.getByRole("button", { name: "My Orders" }));

    await waitFor(() => {
      expect(screen.getByText("PF-ORD-2026-0011")).toBeInTheDocument();
    });
    expect(screen.getByText("Awaiting Customer Confirmation")).toBeInTheDocument();
    expect(screen.getByText("20 bags × 50 kg")).toBeInTheDocument();
    expect(screen.getByText("PF-DSP-2026-0001")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirm Order" }));
    await waitFor(() => {
      expect(confirmMyOrderMock).toHaveBeenCalledWith({
        data: { orderId: "44444444-4444-4444-8444-444444444444" },
      });
    });
  });

  it("dynamically calculates oil cost, packaging charges, zone transport, GST, and delivery window across Product Modal, Cart packaging switch, and Checkout", async () => {
    const oilWithTwoPacks: ProductDetail = {
      ...SAMPLE_PRODUCTS[0]!,
      packaging: [
        SAMPLE_PRODUCTS[0]!.packaging[0]!,
        {
          id: "22222222-2222-4222-8222-222222222202",
          product_id: SAMPLE_PRODUCTS[0]!.id,
          name: "5 L Jar",
          pack_size: "5",
          unit: "litres",
          material: "HDPE Jar",
          notes: "",
          is_active: 1,
        },
      ],
    };

    const pricingConfig: PricingLogisticsConfig = {
      defaultDeliveryDays: 7,
      defaultDeliveryNote: "Within 7 days",
      defaultGstRateBps: 500,
      productPricing: {
        [oilWithTwoPacks.id]: {
          ratePerUnitPaise: 21000, // ₹210 / litre
          rateUnit: "litres",
          rateUnitConfirmed: true,
          gstRateBps: 500, // 5%
          minOrderQty: 50,
          availability: "available",
          deliveryDaysOverride: null,
          restrictedStates: [],
          packagingChargesPaise: {
            "22222222-2222-4222-8222-222222222201": 8500, // ₹85 per 15L Tin
            "22222222-2222-4222-8222-222222222202": 3500, // ₹35 per 5L Jar
          },
        },
      },
      deliveryZones: [
        {
          id: "z-jpr",
          name: "Jaipur Local",
          states: ["Rajasthan"],
          pincodePrefixes: ["302"],
          pricingMode: "per_unit",
          baseChargePaise: 0,
          ratePerUnitPaise: 200, // ₹2 / litre
          ratePerPackPaise: 0,
          freeDeliveryThresholdPaise: 10_000_000,
          estimatedDays: 3,
          isServiceable: true,
          isActive: true,
        },
      ],
      otherCharges: [],
      pricingChangeLog: [],
    };

    submitBulkOrderMock.mockResolvedValueOnce({
      ok: true,
      data: {
        orderId: "55555555-5555-4555-8555-555555555555",
        orderNumber: "PF-ORD-2026-0099",
        status: "Request Received",
        duplicate: false,
        signedIn: false,
      },
    });

    render(
      <HomePage
        initialProducts={[oilWithTwoPacks, SAMPLE_PRODUCTS[1]!, SAMPLE_PRODUCTS[2]!]}
        initialPricingLogistics={pricingConfig}
      />,
    );

    // 1. Open Yellow Mustard Oil -> default 10 × 15L Tin = 150 litres
    // Oil Cost = ₹31,500.00, Pack = ₹850.00, GST (5% of ₹32,350) = ₹1,617.50, Total (no location yet) = ₹33,967.50
    fireEvent.click(screen.getByRole("button", { name: "Yellow Mustard Oil" }));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Within 7 days/i)).toBeInTheDocument();
    expect(within(dialog).getByText("₹31,500.00")).toBeInTheDocument();
    expect(within(dialog).getByText("₹850.00")).toBeInTheDocument();
    expect(within(dialog).getByText("To be confirmed")).toBeInTheDocument();

    // 2. Enter Rajasthan + PIN 302013 -> Jaipur Local zone activates (₹2/L × 150L = ₹300.00, Within 3 days)
    fireEvent.change(within(dialog).getByLabelText("Delivery state"), {
      target: { value: "Rajasthan" },
    });
    fireEvent.change(within(dialog).getByLabelText("Delivery PIN code"), {
      target: { value: "302013" },
    });
    expect(within(dialog).getByText(/Within 3 days/i)).toBeInTheDocument();
    expect(within(dialog).getByText("₹300.00")).toBeInTheDocument();
    expect(within(dialog).getByText("₹34,267.50")).toBeInTheDocument();

    // 3. Switch packaging to 5 L Jar -> 10 × 5L = 50 litres -> Oil = ₹10,500.00, Pack = ₹350.00, Transport = ₹100.00
    fireEvent.change(within(dialog).getByLabelText(/Packaging or unit format/i), {
      target: { value: "variant:22222222-2222-4222-8222-222222222202" },
    });
    expect(within(dialog).getByText("₹10,500.00")).toBeInTheDocument();
    expect(within(dialog).getByText("₹350.00")).toBeInTheDocument();
    expect(within(dialog).getByText("₹100.00")).toBeInTheDocument();

    // 4. Add to Cart, open Cart, switch packaging inline back to 15 L Sealed Tin
    fireEvent.click(within(dialog).getByRole("button", { name: /Add to Cart/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Open Cart/i }));

    dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Packaging for Yellow Mustard Oil"), {
      target: { value: "variant:22222222-2222-4222-8222-222222222201" },
    });
    expect(within(dialog).getByText("₹34,267.50")).toBeInTheDocument();

    // 5. Proceed to Checkout & submit order with structured delivery address + PIN + state
    fireEvent.click(within(dialog).getByRole("button", { name: /Proceed to Order Request/i }));
    fireEvent.change(within(dialog).getByLabelText(/Business \/ Company Name/i), {
      target: { value: "Jaipur Edible Traders" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Contact Person/i), {
      target: { value: "Ramesh Gupta" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Phone Number/i), {
      target: { value: "+91 98290 55555" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Email Address/i), {
      target: { value: "ramesh@jaipurtraders.in" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Delivery Location/i), {
      target: { value: "Road 14, VKI Industrial Area, Jaipur" },
    });
    fireEvent.click(
      within(dialog).getByRole("checkbox", { name: /I confirm these B2B order details/i }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Request Bulk Order" }));

    await waitFor(() => {
      expect(within(dialog).getByText("Bulk order request submitted.")).toBeInTheDocument();
    });
    expect(submitBulkOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          deliveryState: "Rajasthan",
          deliveryPincode: "302013",
          deliveryAddress: "Road 14, VKI Industrial Area, Jaipur",
        }),
      }),
    );
  });

  it("calculates fixed 5% GST, shows pending Packaging & Transportation as 'To be confirmed' (never ₹0), labels GST-inclusive subtotal, and displays the admin confirmation notice in Product Modal & Order Basket", async () => {
    const vendorConfig: PricingLogisticsConfig = {
      defaultDeliveryDays: 7,
      defaultDeliveryNote: "Within 7 days",
      defaultGstRateBps: null,
      productPricing: {
        [SAMPLE_PRODUCTS[0]!.id]: {
          ratePerUnitPaise: 24000, // ₹240 Yellow Mustard Oil
          rateUnit: "litres",
          rateUnitConfirmed: true,
          gstRateBps: null,
          minOrderQty: 100,
          availability: "available",
          deliveryDaysOverride: null,
          restrictedStates: [],
          packagingChargesPaise: {},
        },
        [SAMPLE_PRODUCTS[1]!.id]: {
          ratePerUnitPaise: 10700, // ₹107 Yellow Mustard Seeds
          rateUnit: "kg",
          rateUnitConfirmed: true,
          gstRateBps: null,
          minOrderQty: null,
          availability: "available",
          deliveryDaysOverride: null,
          restrictedStates: [],
          packagingChargesPaise: {},
        },
      },
      deliveryZones: [],
      otherCharges: [],
      pricingChangeLog: [],
    };

    render(<HomePage initialProducts={SAMPLE_PRODUCTS} initialPricingLogistics={vendorConfig} />);

    // Ex-factory notice visible on Catalogue
    expect(
      screen.getByText(
        "Prices mentioned are ex-factory rates. GST, packaging and transportation charges are additional.",
      ),
    ).toBeInTheDocument();

    // Open Edible Oil -> lower pack count to 5 × 15L = 75 litres (< 100L MOQ)
    fireEvent.click(screen.getByRole("button", { name: "Yellow Mustard Oil" }));
    let dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Number of packs"), { target: { value: "5" } });
    expect(
      within(dialog).getByText("Minimum order quantity for edible oils is 100 litres."),
    ).toBeInTheDocument();
    // Attempting to add below 100L does NOT add to cart
    fireEvent.click(within(dialog).getByRole("button", { name: /Add to Cart/i }));
    expect(within(dialog).queryByText(/Added .* to your cart/i)).not.toBeInTheDocument();

    // Raise to 10 × 15L = 150 litres -> Base: ₹36,000.00, GST (5%): ₹1,800.00, Est. Subtotal: ₹37,800.00
    fireEvent.change(within(dialog).getByLabelText("Number of packs"), { target: { value: "10" } });
    expect(within(dialog).getByText("GST (5%)")).toBeInTheDocument();
    expect(within(dialog).getByText("₹36,000.00")).toBeInTheDocument();
    expect(within(dialog).getByText("₹1,800.00")).toBeInTheDocument();
    expect(within(dialog).getByText("₹37,800.00")).toBeInTheDocument();
    expect(within(dialog).getAllByText("To be confirmed")).toHaveLength(2); // Packaging + Transportation
    expect(
      within(dialog).getByText(
        "Final payable amount will be confirmed by the admin after packaging and transportation charges are finalised.",
      ),
    ).toBeInTheDocument();

    // Add to Cart and inspect Order Basket breakdown
    fireEvent.click(within(dialog).getByRole("button", { name: /Add to Cart/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close product details" }));

    // Open Raw Seeds -> 1 × 50 kg = 50 kg is allowed (100L MOQ is NOT applied to seeds!)
    fireEvent.click(screen.getByRole("button", { name: "Yellow Mustard Seeds" }));
    dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Number of bags/i), { target: { value: "1" } });
    expect(within(dialog).getAllByText("₹5,350.00").length).toBeGreaterThanOrEqual(1); // ₹107 × 50
    expect(within(dialog).getByText("₹267.50")).toBeInTheDocument(); // 5% GST on ₹5,350
    fireEvent.click(within(dialog).getByRole("button", { name: /Add to Cart/i }));
    expect(within(dialog).getByText(/Added 50 kg/i)).toBeInTheDocument();

    // Open Order Basket -> Product Subtotal: ₹41,350.00, GST (5%): ₹2,067.50, Packaging & Transportation: Pending Confirmation, Estimated Total: ₹43,417.50
    fireEvent.click(within(dialog).getByRole("button", { name: /Open Cart/i }));
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Product Subtotal")).toBeInTheDocument();
    expect(within(dialog).getByText("GST (5%)")).toBeInTheDocument();
    expect(within(dialog).getByText("Packaging Charges")).toBeInTheDocument();
    expect(within(dialog).getByText("Transportation Charges")).toBeInTheDocument();
    expect(within(dialog).getByText("₹41,350.00")).toBeInTheDocument();
    expect(within(dialog).getByText("₹2,067.50")).toBeInTheDocument();
    expect(within(dialog).getByText("₹43,417.50")).toBeInTheDocument();
    expect(within(dialog).getByText("Estimated Total")).toBeInTheDocument();
    expect(within(dialog).getAllByText("Pending Confirmation").length).toBeGreaterThanOrEqual(2);
    expect(within(dialog).queryByText("₹0.00")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Final payable confirmed on quotation/i)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /Delivery Location/i })).toBeInTheDocument();
  });
});
