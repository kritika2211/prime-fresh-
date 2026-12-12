import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { submitMock } = vi.hoisted(() => ({
  submitMock: vi.fn(),
}));

vi.mock("@backend/routes/public.routes", () => ({
  fetchPublicSite: vi.fn(async () => ({ products: [] })),
  submitPublicRfq: submitMock,
}));

import { HomePage } from "@frontend/pages/HomePage";

function fillValidQuoteForm() {
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Rajesh Sharma" } });
  fireEvent.change(screen.getByLabelText("Company"), { target: { value: "Jaipur Agro Foods" } });
  fireEvent.change(screen.getByLabelText("Business email"), {
    target: { value: "rajesh@jaipuragro.in" },
  });
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "+91 98765 43210" } });
  fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "500 litres" } });
  fireEvent.change(screen.getByLabelText("Additional requirements (optional)"), {
    target: { value: "15 kg tins preferred" },
  });
}

describe("Public Request a Quote form", () => {
  beforeEach(() => {
    submitMock.mockReset();
  });

  it("disables submit with 'Sending...', submits once, shows success message, and clears all fields", async () => {
    let resolveRequest!: (value: unknown) => void;
    submitMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        }),
    );

    render(<HomePage />);
    fillValidQuoteForm();

    const submitBtn = screen.getByRole("button", { name: "Request a Quote" });
    fireEvent.click(submitBtn);
    // Attempt rapid double-click while in flight
    fireEvent.click(submitBtn);

    expect(submitMock).toHaveBeenCalledTimes(1);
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

    // All user-editable inputs & textarea must be cleared
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Business email") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Phone") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("");
    expect(
      (screen.getByLabelText("Additional requirements (optional)") as HTMLTextAreaElement).value,
    ).toBe("");
    // Read-only product stays at default
    expect((screen.getByLabelText("Product") as HTMLInputElement).value).toBe("Yellow Mustard Oil");
    // Button re-enabled
    expect(screen.getByRole("button", { name: "Request a Quote" })).not.toBeDisabled();
  });

  it("shows clear error and preserves all entered fields when submission fails", async () => {
    submitMock.mockResolvedValueOnce({
      ok: false,
      message: "Database connection timed out. Please retry.",
    });

    render(<HomePage />);
    fillValidQuoteForm();

    fireEvent.click(screen.getByRole("button", { name: "Request a Quote" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Database connection timed out. Please retry.",
      );
    });

    // Every entered value must remain intact so customer can retry
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Rajesh Sharma");
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe("Jaipur Agro Foods");
    expect((screen.getByLabelText("Business email") as HTMLInputElement).value).toBe(
      "rajesh@jaipuragro.in",
    );
    expect((screen.getByLabelText("Phone") as HTMLInputElement).value).toBe("+91 98765 43210");
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("500 litres");
    expect(
      (screen.getByLabelText("Additional requirements (optional)") as HTMLTextAreaElement).value,
    ).toBe("15 kg tins preferred");

    const firstRequestId = submitMock.mock.calls[0]?.[0]?.data?.requestId;

    // Retry succeeds with the same idempotent requestId
    submitMock.mockResolvedValueOnce({
      ok: true,
      enquiryId: "22222222-2222-4222-8222-222222222222",
      enquiryCode: "PF-ENQ-2026-0043",
      duplicate: false,
      emailNotified: false,
    });
    fireEvent.click(screen.getByRole("button", { name: "Request a Quote" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          /Your quote request has been sent successfully! Our team will contact you shortly\./,
        ),
      ).toBeInTheDocument();
    });
    expect(submitMock.mock.calls[1]?.[0]?.data?.requestId).toBe(firstRequestId);
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  });

  it("blocks invalid form submissions without calling backend", () => {
    render(<HomePage />);
    fireEvent.click(screen.getByRole("button", { name: "Request a Quote" }));
    expect(submitMock).not.toHaveBeenCalled();
    expect(screen.getByText("Enter your name.")).toBeInTheDocument();
  });
});
