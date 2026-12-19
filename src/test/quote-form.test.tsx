import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { submitMock } = vi.hoisted(() => ({
  submitMock: vi.fn(),
}));

vi.mock("@backend/routes/public.routes", () => ({
  fetchPublicSite: vi.fn(async () => ({ products: [] })),
  submitPublicRfq: submitMock,
}));

vi.mock("@backend/routes/customer.routes", () => ({
  getCustomerAuthStateFn: vi.fn(async () => ({ authenticated: false, customer: null })),
  syncCustomerCartFn: vi.fn(async () => ({ ok: true, data: { synced: true } })),
  submitPublicBulkOrderFn: vi.fn(),
  fetchMyOrdersFn: vi.fn(async () => ({ ok: true, data: [] })),
  fetchMyAddressesFn: vi.fn(async () => ({ ok: true, data: [] })),
  confirmMyOrderFn: vi.fn(),
  customerSignInFn: vi.fn(),
  customerSignUpFn: vi.fn(),
  customerSignOutFn: vi.fn(),
}));

import { HomePage } from "@frontend/pages/HomePage";

function fillValidBulkQuoteForm() {
  fireEvent.change(screen.getByLabelText("Company name"), {
    target: { value: "Jaipur Agro Foods" },
  });
  fireEvent.change(screen.getByLabelText("Contact person"), {
    target: { value: "Rajesh Sharma" },
  });
  fireEvent.change(screen.getByLabelText("Mobile number"), {
    target: { value: "9876543210" },
  });
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "rajesh@jaipuragro.in" },
  });
  fireEvent.change(screen.getByLabelText("Product required"), {
    target: { value: "Groundnut Oil" },
  });
  fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "500 litres" } });
  fireEvent.change(screen.getByLabelText("Packaging preference"), {
    target: { value: "15 Litre Tin" },
  });
  fireEvent.change(screen.getByLabelText("Delivery location"), {
    target: { value: "Sitapura, Jaipur, Rajasthan" },
  });
  fireEvent.change(screen.getByLabelText("Additional requirements"), {
    target: { value: "Private label printing preferred" },
  });
}

describe("Ordering in Bulk? — Public Bulk Quote form", () => {
  beforeEach(() => {
    submitMock.mockReset();
  });

  it("renders immediately below the product catalogue with supporting copy, disables submit with 'Sending...', submits once, shows success message, and clears all fields", async () => {
    let resolveRequest!: (value: unknown) => void;
    submitMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        }),
    );

    const { container } = render(<HomePage />);

    // Verify Ordering in Bulk? section is placed immediately after #catalog
    const catalogSection = container.querySelector("section#catalog");
    const bulkSection = container.querySelector("section#quote");
    expect(catalogSection).toBeTruthy();
    expect(bulkSection).toBeTruthy();
    expect(catalogSection?.nextElementSibling).toBe(bulkSection);

    expect(
      screen.getByText(
        /Need larger quantities, customised packaging or special business pricing\? Request a customised quotation from our team\./i,
      ),
    ).toBeInTheDocument();

    fillValidBulkQuoteForm();

    const submitBtn = screen.getByRole("button", { name: "Request a Bulk Quote" });
    fireEvent.click(submitBtn);
    // Attempt rapid double-click while in flight
    fireEvent.click(submitBtn);

    expect(submitMock).toHaveBeenCalledTimes(1);
    expect(submitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companyName: "Jaipur Agro Foods",
          fullName: "Rajesh Sharma",
          phone: "9876543210",
          email: "rajesh@jaipuragro.in",
          productName: "Groundnut Oil",
          quantity: 500,
          unit: "litres",
          packagingPreference: "15 Litre Tin",
          deliveryLocation: "Sitapura, Jaipur, Rajasthan",
          requirements: "Private label printing preferred",
        }),
      }),
    );
    expect(screen.getByRole("button", { name: "Sending..." })).toBeDisabled();

    await act(async () => {
      resolveRequest({
        ok: true,
        enquiryId: "11111111-1111-4111-8111-111111111111",
        enquiryCode: "PF-ENQ-2026-0042",
        duplicate: false,
        emailNotified: false,
      });
    });

    await waitFor(() => {
      expect(
        screen.getByText(
          /Your quote request has been sent successfully! Our team will contact you shortly\./,
        ),
      ).toBeInTheDocument();
    });

    // All user-editable inputs & textarea must be cleared back to default
    expect((screen.getByLabelText("Company name") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Contact person") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Mobile number") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("");
    expect(screen.getByLabelText("Product required")).toHaveValue("");
    expect(screen.getByLabelText("Product required")).toHaveDisplayValue("e.g. Mustard Oil");
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Packaging preference") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Delivery location") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Additional requirements") as HTMLTextAreaElement).value).toBe(
      "",
    );
    expect(screen.getByRole("button", { name: "Request a Bulk Quote" })).not.toBeDisabled();
  });

  it("shows clear error and preserves all entered fields when submission fails", async () => {
    submitMock.mockResolvedValueOnce({
      ok: false,
      message: "Database connection timed out. Please retry.",
    });

    render(<HomePage />);
    fillValidBulkQuoteForm();

    fireEvent.click(screen.getByRole("button", { name: "Request a Bulk Quote" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Database connection timed out. Please retry.",
      );
    });

    // Every entered value must remain intact so customer can retry
    expect((screen.getByLabelText("Company name") as HTMLInputElement).value).toBe(
      "Jaipur Agro Foods",
    );
    expect((screen.getByLabelText("Contact person") as HTMLInputElement).value).toBe(
      "Rajesh Sharma",
    );
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(
      "rajesh@jaipuragro.in",
    );
    expect((screen.getByLabelText("Mobile number") as HTMLInputElement).value).toBe(
      "9876543210",
    );
    expect((screen.getByLabelText("Delivery location") as HTMLInputElement).value).toBe(
      "Sitapura, Jaipur, Rajasthan",
    );

    const firstRequestId = submitMock.mock.calls[0]?.[0]?.data?.requestId;

    // Retry succeeds with the same idempotent requestId
    submitMock.mockResolvedValueOnce({
      ok: true,
      enquiryId: "22222222-2222-4222-8222-222222222222",
      enquiryCode: "PF-ENQ-2026-0043",
      duplicate: false,
      emailNotified: false,
    });
    fireEvent.click(screen.getByRole("button", { name: "Request a Bulk Quote" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          /Your quote request has been sent successfully! Our team will contact you shortly\./,
        ),
      ).toBeInTheDocument();
    });
    expect(submitMock.mock.calls[1]?.[0]?.data?.requestId).toBe(firstRequestId);
    expect((screen.getByLabelText("Contact person") as HTMLInputElement).value).toBe("");
  });

  it("blocks invalid form submissions without calling backend", () => {
    render(<HomePage />);
    expect(screen.getByLabelText("Product required")).toHaveDisplayValue("e.g. Mustard Oil");
    fireEvent.click(screen.getByRole("button", { name: "Request a Bulk Quote" }));
    expect(submitMock).not.toHaveBeenCalled();
    expect(screen.getByText("Enter your name.")).toBeInTheDocument();
    expect(screen.getByText("Select the product required.")).toBeInTheDocument();
  });

  it("strictly restricts the bulk quote mobile number field to numeric digits only and max 10 digits", () => {
    render(<HomePage />);
    const phoneInput = screen.getByLabelText("Mobile number") as HTMLInputElement;

    expect(phoneInput).toHaveAttribute("inputmode", "numeric");
    expect(phoneInput).toHaveAttribute("maxlength", "10");

    // Non-digit keys are blocked on keyDown
    const letterAllowed = fireEvent.keyDown(phoneInput, { key: "a" });
    const plusAllowed = fireEvent.keyDown(phoneInput, { key: "+" });
    const spaceAllowed = fireEvent.keyDown(phoneInput, { key: " " });
    const digitAllowed = fireEvent.keyDown(phoneInput, { key: "9" });
    const backspaceAllowed = fireEvent.keyDown(phoneInput, { key: "Backspace" });

    expect(letterAllowed).toBe(false);
    expect(plusAllowed).toBe(false);
    expect(spaceAllowed).toBe(false);
    expect(digitAllowed).toBe(true);
    expect(backspaceAllowed).toBe(true);

    // Pasting letters, symbols, or >10 digits keeps strictly numeric digits up to 10 characters
    fireEvent.change(phoneInput, { target: { value: "abc+98765-43210999" } });
    expect(phoneInput.value).toBe("9876543210");

    // Fewer than 10 digits fails validation and does not submit
    fillValidBulkQuoteForm();
    fireEvent.change(phoneInput, { target: { value: "98765" } });
    fireEvent.click(screen.getByRole("button", { name: "Request a Bulk Quote" }));
    expect(submitMock).not.toHaveBeenCalled();
    expect(screen.getByText("Enter a valid 10-digit mobile number.")).toBeInTheDocument();
  });

  it("dynamically changes packaging options for oil products vs oil cake products", () => {
    render(<HomePage />);
    const productSelect = screen.getByLabelText("Product required");

    // 1. Select an oil product -> shows oil packaging options (tins/drums/litres), NOT 50 kg bags
    fireEvent.change(productSelect, { target: { value: "Groundnut Oil" } });
    const oilPackSelect = screen.getByLabelText("Packaging preference") as HTMLSelectElement;
    const oilOptions = Array.from(oilPackSelect.options).map((o) => o.value);
    expect(oilOptions).toContain("15 Litre Tin");
    expect(oilOptions).toContain("Drums / Barrels");
    expect(oilOptions).not.toContain("50 kg Bulk Bags");

    // Select an oil packaging option
    fireEvent.change(oilPackSelect, { target: { value: "15 Litre Tin" } });
    expect(oilPackSelect.value).toBe("15 Litre Tin");

    // 2. Switch to an oil cake product -> resets packaging and shows cake options (bags/kg/tonnes), NOT oil tins
    fireEvent.change(productSelect, { target: { value: "Yellow Mustard Cake" } });
    const cakePackSelect = screen.getByLabelText("Packaging preference") as HTMLSelectElement;
    const cakeOptions = Array.from(cakePackSelect.options).map((o) => o.value);
    expect(cakePackSelect.value).toBe("");
    expect(cakeOptions).toContain("50 kg Bulk Bags");
    expect(cakeOptions).toContain("Bulk Quantity (Tonnes)");
    expect(cakeOptions).not.toContain("15 Litre Tin");
    expect(cakeOptions).not.toContain("Drums / Barrels");
  });
});
