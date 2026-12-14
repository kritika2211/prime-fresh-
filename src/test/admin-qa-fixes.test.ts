// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAllDbConnections } from "@backend/config/sqlite-driver.server";
import { bootstrapSuperAdmin, signInStaff } from "@backend/middlewares/auth.middleware";
import {
  getPublicSiteData,
  listAdminOrders,
  updateAdminOrder,
  updateAdminOrderPricing,
} from "@backend/services/b2b-store.server";
import {
  getMyCustomerNotifications,
  submitPublicBulkOrder,
} from "@backend/services/customer-portal.server";
import {
  issueGuestTrackSessionCookie,
  respondToGuestOrderQuotation,
  sendOrderQuotationRevision,
} from "@backend/services/order-workflow.server";
import { updateOrderPricingSchema, validateOrderStatusTransition } from "@backend/models/types";

const tempDir = mkdtempSync(join(tmpdir(), "prime-fresh-admin-qa-"));
const dbPath = join(tempDir, "admin-qa.sqlite");

beforeAll(() => {
  process.env["PRIME_FRESH_DB_PATH"] = dbPath;
});

afterAll(async () => {
  await closeAllDbConnections();
  delete process.env["PRIME_FRESH_DB_PATH"];
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Admin QA Audit Fixes (BUG-01, BUG-03, BUG-05, BUG-07)", () => {
  it("enforces legal order status transitions, prevents duplicate notifications, and preserves draft packaging/other charges", async () => {
    await bootstrapSuperAdmin({
      fullName: "Puneet Garg",
      email: "owner-qa@primefresh.test",
      phone: "9057292529",
      password: "OwnerSecurePassword#2026",
    });
    const admin = (
      await signInStaff({
        email: "owner-qa@primefresh.test",
        password: "OwnerSecurePassword#2026",
      })
    ).principal;

    const site = await getPublicSiteData();
    const yellowSeeds = site.products.find((p) => p.name === "Yellow Mustard Seeds")!;
    expect(yellowSeeds).toBeTruthy();

    // 1. Create a guest order (starts in "Request Received")
    const guestPhone = "9829077766";
    const created = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: "QA Verification Traders",
        contactPerson: "Anil Verma",
        phone: guestPhone,
        email: "qa@example.com",
        gstin: "",
        billingSameAsDelivery: true,
        deliveryLocation: "Jaipur, Rajasthan",
        deliveryAddress: "Bapu Nagar, Jaipur",
        deliveryState: "Rajasthan",
        deliveryPincode: "302015",
        notes: "",
        items: [
          {
            productId: yellowSeeds.id,
            productName: yellowSeeds.name,
            packaging: "50 kg PP Bag",
            packCount: 4,
            packSize: 50,
            quantity: 200,
            unit: "kg",
          },
        ],
        createAccountPassword: "",
        websiteHoneypot: "",
      },
      { setSessionCookie: false },
    );

    // BUG-01: Jumping directly from Request Received -> Delivered or Confirmed without approval must be blocked
    await expect(
      updateAdminOrder(admin, { id: created.orderId, status: "Delivered" }),
    ).rejects.toThrow(/Cannot move order directly/i);

    await expect(
      updateAdminOrder(admin, { id: created.orderId, status: "Confirmed" }),
    ).rejects.toThrow(/without customer approval/i);

    // BUG-03: Negative prices/charges rejected by Zod schema
    const negParse = updateOrderPricingSchema.safeParse({
      orderId: created.orderId,
      items: [{ id: crypto.randomUUID(), unitPricePaise: -100, gstRateBps: 500 }],
      packagingPaise: 0,
      otherChargesPaise: 0,
      discountPaise: 0,
      freightPaise: 0,
    });
    expect(negParse.success).toBe(false);

    // BUG-03: Draft pricing preserves packagingPaise and otherChargesPaise in total
    const ordersBefore = await listAdminOrders();
    const orderRow = ordersBefore.find((o) => o.id === created.orderId)!;
    const itemId = orderRow.items[0]!.id;
    const draftRes = await updateAdminOrderPricing(admin, {
      orderId: created.orderId,
      items: [
        {
          id: itemId,
          unitPricePaise: 10700, // ₹107 × 200 = ₹21,400 + 5% GST ₹1,070 = ₹22,470
          gstRateBps: 500,
          packaging: "50 kg PP Bag",
          quantity: 200,
        },
      ],
      packagingPaise: 50000, // ₹500
      otherChargesPaise: 25000, // ₹250
      discountPaise: 0,
      freightPaise: 100000, // ₹1,000
      status: "Under Review",
    });
    // Expected total: 21,400 + 1,070 GST + 1,000 freight + 500 packaging + 250 other = ₹24,220 (2,422,000 paise)
    expect(draftRes.totalPaise).toBe(2422000);

    // Send formal quotation & accept as guest -> status becomes Confirmed
    await sendOrderQuotationRevision(admin, {
      orderId: created.orderId,
      items: [
        {
          id: itemId,
          productId: yellowSeeds.id,
          productName: yellowSeeds.name,
          packaging: "50 kg PP Bag",
          quantity: 200,
          unit: "kg",
          unitPricePaise: 10700,
          gstRateBps: 500,
        },
      ],
      packagingPaise: 50000,
      otherChargesPaise: 25000,
      discountPaise: 0,
      freightPaise: 100000,
      paymentTerms: "Advance",
      validityDate: null,
      expectedDeliveryDate: null,
      notes: "Final quote",
    });

    const guestToken = issueGuestTrackSessionCookie(guestPhone, { setSessionCookie: false })!;
    await respondToGuestOrderQuotation(
      { orderId: created.orderId, versionNumber: 1, decision: "accept", note: "" },
      guestToken,
    );

    const notifsAfterAccept = await getMyCustomerNotifications(undefined, guestToken);
    const countBeforeNoOp = notifsAfterAccept.notifications.length;

    // BUG-05: Updating notes while sending the SAME status ("Confirmed") must NOT emit a duplicate notification
    await updateAdminOrder(admin, {
      id: created.orderId,
      status: "Confirmed",
      notes: "Updated warehouse loading note",
    });

    const notifsAfterNoOp = await getMyCustomerNotifications(undefined, guestToken);
    expect(notifsAfterNoOp.notifications.length).toBe(countBeforeNoOp);

    // Valid transition Confirmed -> Delivered works, then terminal Delivered -> Pending is blocked
    await updateAdminOrder(admin, { id: created.orderId, status: "Delivered" });
    await expect(
      updateAdminOrder(admin, { id: created.orderId, status: "Pending" }),
    ).rejects.toThrow(/Terminal orders cannot be reopened/i);

    // Direct unit check on terminal Cancelled status
    expect(() => validateOrderStatusTransition("Cancelled", "Confirmed")).toThrow(
      /Terminal orders cannot be reopened/i,
    );
  });
});
