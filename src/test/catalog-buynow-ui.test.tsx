import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductDetail } from "@backend/models/types";
import { buildVendorSeedPricingConfig } from "@backend/models/pricing";

const { submitBulkOrderMock } = vi.hoisted(() => ({
  submitBulkOrderMock: vi.fn(),
}));

vi.mock("@backend/routes/public.routes", () => ({
  fetchPublicSite: vi.fn(async () => ({ products: [] })),
  submitPublicRfq: vi.fn(),
}));

vi.mock("@backend/routes/customer.routes", () => ({
  getCustomerAuthStateFn: vi.fn(async () => ({ authenticated: false, customer: null })),
  syncCustomerCartFn: vi.fn(async () => ({ ok: true, data: { synced: true } })),
  submitPublicBulkOrderFn: submitBulkOrderMock,
  fetchMyOrdersFn: vi.fn(async () => ({ ok: true, data: [] })),
  fetchMyAddressesFn: vi.fn(async () => ({ ok: true, data: [] })),
  confirmMyOrderFn: vi.fn(),
  customerSignInFn: vi.fn(),
  customerSignUpFn: vi.fn(),
  customerSignOutFn: vi.fn(),
}));

import { HomePage } from "@frontend/pages/HomePage";

const CATALOG_PRODUCTS: ProductDetail[] = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    slug: "yellow-mustard-oil",
    name: "Yellow Mustard Oil",
    category_id: "c1",
    category_name: "Edible Oils",
    category_slug: "edible-oils",
    short_description: "Our bestselling oil.",
    description: "Cold-pressed yellow mustard oil.",
    main_image_url: "",
    moq: "100 litres",
    applications: [],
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
        name: "15 Litre Tin",
        pack_size: "15",
        unit: "litres",
        material: "Sealed Tin",
        notes: "",
        is_active: 1,
      },
      {
        id: "22222222-2222-4222-8222-222222222202",
        product_id: "11111111-1111-4111-8111-111111111101",
        name: "5 Litre Jar",
        pack_size: "5",
        unit: "litres",
        material: "HDPE Jar",
        notes: "",
        is_active: 1,
      },
    ],
    specifications: [],
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    slug: "yellow-mustard-seeds",
    name: "Yellow Mustard Seeds",
    category_id: "c2",
    category_name: "Edible Seeds",
    category_slug: "edible-seeds",
    short_description: "Raw yellow mustard seeds.",
    description: "Raw yellow mustard seeds.",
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
    packaging: [
      {
        id: "22222222-2222-4222-8222-222222222203",
        product_id: "11111111-1111-4111-8111-111111111102",
        name: "25 kg Bag",
        pack_size: "25",
        unit: "kg",
        material: "PP Woven Bag",
        notes: "",
        is_active: 1,
      },
    ],
    specifications: [],
  },
];

const PRICING = buildVendorSeedPricingConfig([
  { id: CATALOG_PRODUCTS[0]!.id, name: CATALOG_PRODUCTS[0]!.name, family: "Oils" },
  { id: CATALOG_PRODUCTS[1]!.id, name: CATALOG_PRODUCTS[1]!.name, family: "Seeds" },
]);

describe("Product Catalogue Cards — Inline Packaging, Quantity, Add to Cart & Buy Now", () => {
  beforeEach(() => {
    window.localStorage.clear();
    submitBulkOrderMock.mockReset();
  });

  it("supports inline Add to Cart (continue shopping) with 100L edible oil MOQ enforcement and no minimum for seeds", async () => {
    render(
      <HomePage initialProducts={CATALOG_PRODUCTS} initialPricingLogistics={PRICING} />,
    );

    // Confirmed ex-factory prices displayed clearly on cards
    expect(screen.getByText(/₹240(\.00)? \/ litre · Ex-factory/i)).toBeInTheDocument();
    expect(screen.getByText(/₹107(\.00)? \/ kg · Ex-factory/i)).toBeInTheDocument();

    // Oil card rejects < 100L inline
    const oilQtyInput = screen.getByLabelText("Quantity for Yellow Mustard Oil");
    fireEvent.change(oilQtyInput, { target: { value: "2" } }); // 2 × 15L = 30L < 100L
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart — Yellow Mustard Oil" }));
    expect(
      screen.getByText("Minimum order quantity for edible oils is 100 litres."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Order Basket (0 items)" })).toBeInTheDocument();

    // Set oil to 10 tins (150L >= 100L) -> Add to Cart adds cleanly and stays on catalogue
    fireEvent.change(oilQtyInput, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart — Yellow Mustard Oil" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Order Basket (1 items)" })).toBeInTheDocument();

    // Seeds card allows 1 × 25 kg bag with NO minimum restriction
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart — Yellow Mustard Seeds" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Order Basket (2 items)" })).toBeInTheDocument();
  });

  it("Buy Now adds product and opens Guest Checkout directly without requiring login or email", async () => {
    submitBulkOrderMock.mockResolvedValueOnce({
      ok: true,
      data: {
        orderId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        orderNumber: "PF-ORD-2026-0077",
        status: "Request Received",
        duplicate: false,
        signedIn: false,
        isGuestOrder: true,
      },
    });

    render(
      <HomePage initialProducts={CATALOG_PRODUCTS} initialPricingLogistics={PRICING} />,
    );

    // Click Buy Now directly on Yellow Mustard Seeds card (1 × 25 kg bag)
    fireEvent.click(screen.getByRole("button", { name: "Buy Now — Yellow Mustard Seeds" }));

    // Checkout drawer opens IMMEDIATELY on the checkout step (not basket!) as Guest Checkout
    const drawer = screen.getByRole("dialog");
    expect(within(drawer).getByText("Submit Bulk Order Request")).toBeInTheDocument();
    expect(
      within(drawer).getByText(/Guest Checkout — No account or password required/i),
    ).toBeInTheDocument();

    // Fill guest details WITHOUT email or password
    fireEvent.change(within(drawer).getByLabelText(/Business \/ Company Name/i), {
      target: { value: "Pink City Oils" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Contact Person/i), {
      target: { value: "Vikram Singh" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Phone Number/i), {
      target: { value: "9829012345" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Delivery Location \/ Complete Address/i), {
      target: { value: "MI Road, Jaipur" },
    });

    fireEvent.click(within(drawer).getByRole("button", { name: "Request Bulk Order" }));

    await waitFor(() => {
      expect(within(drawer).getByText("Reference PF-ORD-2026-0077")).toBeInTheDocument();
      expect(within(drawer).getByRole("link", { name: /Track My Order/i })).toHaveAttribute(
        "href",
        "/track?ref=PF-ORD-2026-0077",
      );
    });
    expect(submitBulkOrderMock).toHaveBeenCalledTimes(1);
  });
});
