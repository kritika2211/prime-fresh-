// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAllDbConnections } from "@backend/config/sqlite-driver.server";
import { withB2BDb } from "@backend/config/database.server";
import {
  getPublicQuoteByRef,
  getPublicSiteData,
  respondToPublicQuote,
  submitPublicEnquiry,
} from "@backend/services/b2b-store.server";
import { submitPublicBulkOrder } from "@backend/services/customer-portal.server";
import {
  downloadGuestOrderPdf,
  getGuestTrackedOrders,
  issueGuestTrackSessionCookie,
  linkVerifiedGuestSessionToCustomer,
  requestLinkGuestOrdersOtp,
} from "@backend/services/order-workflow.server";
import { escapeLikePattern, toSafeSearchTerm } from "@backend/utils/query";

const tempDir = mkdtempSync(join(tmpdir(), "prime-fresh-security-"));

beforeAll(() => {
  process.env["PRIME_FRESH_DB_PATH"] = join(tempDir, "security.sqlite");
});

afterAll(async () => {
  await closeAllDbConnections();
  delete process.env["PRIME_FRESH_DB_PATH"];
  rmSync(tempDir, { recursive: true, force: true });
});

const PHONE = "9829012345";

async function placeOrder(email: string, businessName: string) {
  const site = await getPublicSiteData();
  const oil = site.products.find((p) => p.name === "Yellow Mustard Oil")!;
  return submitPublicBulkOrder(
    {
      requestId: crypto.randomUUID(),
      businessName,
      contactPerson: "Buyer",
      phone: PHONE,
      email,
      gstin: "",
      billingSameAsDelivery: true,
      deliveryLocation: "Jaipur, Rajasthan",
      deliveryAddress: "MI Road, Jaipur",
      deliveryState: "Rajasthan",
      deliveryPincode: "302001",
      notes: "",
      items: [
        {
          productId: oil.id,
          productName: oil.name,
          packaging: "15 Litre Tin",
          packCount: 10,
          packSize: 15,
          quantity: 150,
          unit: "litres",
        },
      ],
      createAccountPassword: "",
      websiteHoneypot: "",
    },
    { setSessionCookie: false },
  );
}

/** The session a browser receives after submitting the given order. */
const submissionSession = (email: string, orderId: string) =>
  issueGuestTrackSessionCookie(PHONE, { email, orderId, setSessionCookie: false })!;

describe("public access controls", () => {
  it("limits an order submission session to the order just placed", async () => {
    const victim = await placeOrder("victim@example.com", "Victim Traders");
    const intruder = await placeOrder("victim@example.com", "Intruder Traders");
    const token = submissionSession("victim@example.com", intruder.orderId);

    const tracked = await getGuestTrackedOrders(token);
    expect(tracked.orders.map((o) => o.id)).toEqual([intruder.orderId]);
    await expect(downloadGuestOrderPdf(victim.orderId, token)).rejects.toThrow(/verify/i);
    await expect(linkVerifiedGuestSessionToCustomer("some-customer", token)).rejects.toThrow(
      /verify/i,
    );
  });

  it("never rewrites a buyer record from an anonymous submission with the same phone", async () => {
    await placeOrder("owner@example.com", "Owner Mills");
    await placeOrder("attacker@example.com", "Owner Mills");
    const emails = await withB2BDb((db) =>
      db.all<{ email: string }>(
        "SELECT email FROM customers WHERE business_name = 'Owner Mills' ORDER BY email",
      ),
    );
    expect(emails.map((r) => r.email)).toEqual(["attacker@example.com", "owner@example.com"]);
  });

  it("does not link guest orders on the strength of a phone number", async () => {
    await expect(requestLinkGuestOrdersOtp({ phone: PHONE })).rejects.toThrow(/email/i);
  });

  it("serves a quote by its random id only, not by reference code or wildcard", async () => {
    const enquiry = await submitPublicEnquiry({
      requestId: crypto.randomUUID(),
      requestType: "rfq",
      companyName: "Private Buyer",
      fullName: "Buyer",
      phone: "+91 98290 88899",
      email: "private@example.com",
      gstin: "",
      buyerCategory: "Wholesaler",
      productName: "Yellow Mustard Oil",
      productId: "",
      quantity: 5,
      unit: "tonnes",
      packagingPreference: "Tins",
      deliveryLocation: "Jaipur, Rajasthan",
      requirements: "",
      websiteHoneypot: "",
    });
    expect(await getPublicQuoteByRef(enquiry.enquiryId)).not.toBeNull();
    for (const guess of [enquiry.enquiryCode, "%", "PF-ENQ-%"]) {
      expect(await getPublicQuoteByRef(guess)).toBeNull();
      await expect(respondToPublicQuote(guess, "accepted")).rejects.toThrow(/No active/);
    }
  });

  it("neutralises filter syntax in searches and LIKE values", () => {
    expect(toSafeSearchTerm("a%,id.neq.0)")).not.toMatch(/[%,()]/);
    expect(escapeLikePattern("a_b%c")).toBe("a\\_b\\%c");
  });
});
