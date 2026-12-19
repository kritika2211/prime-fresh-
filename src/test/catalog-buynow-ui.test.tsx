import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductDetail } from "@backend/models/types";
import { buildVendorSeedPricingConfig, EX_FACTORY_PRICING_NOTE } from "@backend/models/pricing";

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

describe("Product Catalogue Cards — Clean First Sight, Product Images, Know More, Add to Cart & Buy Now", () => {
  beforeEach(() => {
    window.localStorage.clear();
    submitBulkOrderMock.mockReset();
  });

  it("keeps FAQ answers collapsed until the matching question is toggled", () => {
    const faqs = [
      { question: "First question?", answer: "The first answer." },
      { question: "Second question?", answer: "The second answer." },
    ];
    const { container } = render(<HomePage faqs={faqs} />);
    const pairs = container.querySelectorAll("#faqs details");
    expect(pairs).toHaveLength(faqs.length);
    faqs.forEach(({ question, answer }, index) => {
      const pair = within(pairs[index] as HTMLElement);
      const button = pair.getByText(question);
      expect(pairs[index]).not.toHaveAttribute("open");
      expect(pair.getByText(answer)).not.toBeVisible();
      fireEvent.click(button);
      expect(pairs[index]).toHaveAttribute("open");
      expect(pair.getByText(answer)).toBeVisible();
      fireEvent.click(button);
      expect(pair.getByText(answer)).not.toBeVisible();
    });
  });

  it("keeps pricing and the result count visible when filtering without a catalogue download", () => {
    render(<HomePage initialProducts={CATALOG_PRODUCTS} initialPricingLogistics={PRICING} />);
    expect(screen.queryByText(/download catalogue/i)).not.toBeInTheDocument();
    for (const [name, result] of [
      ["Edible Oils", "1 product shown"],
      ["Raw Seeds", "1 product shown"],
      ["De-oiled Cakes", "0 products shown"],
      ["All products", "2 products shown"],
    ] as const) {
      const filter = screen.getByRole("button", { name });
      fireEvent.click(filter);
      expect(filter).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText(EX_FACTORY_PRICING_NOTE)).toBeVisible();
      expect(screen.getByText(result)).toBeVisible();
    }
  });

  it("shows product images and only Know More, Add to Cart, and Buy Now on first sight, revealing full details on click", async () => {
    render(<HomePage initialProducts={CATALOG_PRODUCTS} initialPricingLogistics={PRICING} />);

    // Real product images rendered (including fallback image for Yellow Mustard Oil when DB URL is empty)
    const oilImg = screen.getByAltText("Yellow Mustard Oil") as HTMLImageElement;
    expect(oilImg.getAttribute("src")).toBe("/images/yellow-mustard-oil.jpg");
    const seedImg = screen.getByAltText("Yellow Mustard Seeds") as HTMLImageElement;
    expect(seedImg.getAttribute("src")).toBe("/images/yellow-mustard-seeds.jpg");

    // No extra information cluttered on first sight (no inline packaging dropdown, quantity input, MOQ, or description on card)
    expect(screen.queryByLabelText("Packaging for Yellow Mustard Oil")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Quantity for Yellow Mustard Oil")).not.toBeInTheDocument();
    expect(screen.queryByText("Our bestselling oil.")).not.toBeInTheDocument();
    expect(screen.queryByText(/MOQ: 100 litres/i)).not.toBeInTheDocument();

    // Only Know More, Add to Cart, and Buy Now buttons appear on each card
    expect(
      screen.getByRole("button", { name: "Know More — Yellow Mustard Oil" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add to Cart — Yellow Mustard Oil" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Buy Now — Yellow Mustard Oil" }),
    ).toBeInTheDocument();

    // Clicking Know More opens the full product details modal with confirmed rate, MOQ, packaging & quantity
    fireEvent.click(screen.getByRole("button", { name: "Know More — Yellow Mustard Oil" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByText("₹240.00").length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText("Cold-pressed yellow mustard oil.")).toBeInTheDocument();
    expect(within(dialog).getByText("100 litres")).toBeInTheDocument();

    // Enforce 100L MOQ inside modal
    fireEvent.change(within(dialog).getByLabelText("Number of packs"), { target: { value: "2" } });
    expect(
      within(dialog).getByText("Minimum order quantity for edible oils is 100 litres."),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close product details" }));

    // Direct Add to Cart from card adds valid MOQ-compliant default packs without leaving catalogue
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart — Yellow Mustard Oil" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Order Basket (1 items)" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add to Cart — Yellow Mustard Seeds" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Order Basket (2 items)" })).toBeInTheDocument();
  });

  it("Buy Now adds product and opens Guest Checkout directly without requiring login or password", async () => {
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

    render(<HomePage initialProducts={CATALOG_PRODUCTS} initialPricingLogistics={PRICING} />);

    // Click Buy Now directly on Yellow Mustard Seeds card (1 × 25 kg bag)
    fireEvent.click(screen.getByRole("button", { name: "Buy Now — Yellow Mustard Seeds" }));

    // Checkout drawer opens IMMEDIATELY on the checkout step (not basket!) as Guest Checkout
    const drawer = screen.getByRole("dialog");
    expect(within(drawer).getByText("Submit Bulk Order Request")).toBeInTheDocument();
    expect(
      within(drawer).getByText(/Guest Checkout — No account or password required/i),
    ).toBeInTheDocument();

    // Fill guest details with email for order confirmations (no login or password required)
    fireEvent.change(within(drawer).getByLabelText(/Business \/ Company Name/i), {
      target: { value: "Pink City Oils" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Contact Person/i), {
      target: { value: "Vikram Singh" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Phone Number/i), {
      target: { value: "9829012345" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Email Address/i), {
      target: { value: "vikram@pinkcityoils.in" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Delivery Location \/ Complete Address/i), {
      target: { value: "MI Road, Jaipur" },
    });

    const agreement = within(drawer).getByRole("checkbox", {
      name: /I confirm these B2B order details/i,
    });
    expect(agreement).not.toBeChecked();
    fireEvent.click(within(drawer).getByRole("button", { name: "Request Bulk Order" }));
    expect(submitBulkOrderMock).not.toHaveBeenCalled();
    fireEvent.click(agreement);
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
