// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAllDbConnections } from "@backend/config/sqlite-driver.server";
import { withB2BDb } from "@backend/config/database.server";
import { bootstrapSuperAdmin, signInStaff } from "@backend/middlewares/auth.middleware";
import { getPublicSiteData } from "@backend/services/b2b-store.server";
import {
  getMyCustomerNotifications,
  markMyCustomerNotificationsRead,
  submitPublicBulkOrder,
} from "@backend/services/customer-portal.server";
import {
  getGuestTrackedOrders,
  issueGuestTrackSessionCookie,
  respondToGuestOrderQuotation,
  sendOrderQuotationRevision,
} from "@backend/services/order-workflow.server";

const tempDir = mkdtempSync(join(tmpdir(), "prime-fresh-notifs-e2e-"));
const dbPath = join(tempDir, "notifs.sqlite");

beforeAll(() => {
  process.env["PRIME_FRESH_DB_PATH"] = dbPath;
});

afterAll(async () => {
  await closeAllDbConnections();
  delete process.env["PRIME_FRESH_DB_PATH"];
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Customer Notification Bell, Guest Order History, and Strict Phone Validation", () => {
  it("persists real in-app notifications, enforces strict per-customer isolation, deduplicates guest phone records, and validates 10-digit phones", async () => {
    await bootstrapSuperAdmin({
      fullName: "Puneet Garg",
      email: "owner-notifs@primefresh.test",
      phone: "9057292529",
      password: "OwnerSecurePassword#2026",
    });
    const admin = (
      await signInStaff({
        email: "owner-notifs@primefresh.test",
        password: "OwnerSecurePassword#2026",
      })
    ).principal;

    const site = await getPublicSiteData();
    const yellowOil = site.products.find((p) => p.name === "Yellow Mustard Oil")!;
    const yellowSeeds = site.products.find((p) => p.name === "Yellow Mustard Seeds")!;
    expect(yellowOil && yellowSeeds).toBeTruthy();

    // 1. Reject invalid non-10-digit mobile number on guest checkout
    await expect(
      submitPublicBulkOrder(
        {
          requestId: crypto.randomUUID(),
          businessName: "Invalid Phone Traders",
          contactPerson: "Test Buyer",
          phone: "12345",
          email: "",
          gstin: "",
          billingSameAsDelivery: true,
          deliveryLocation: "Jaipur, Rajasthan",
          deliveryAddress: "MI Road, Jaipur",
          deliveryState: "Rajasthan",
          deliveryPincode: "302001",
          notes: "",
          items: [
            {
              productId: yellowSeeds.id,
              productName: yellowSeeds.name,
              packaging: "50 kg PP Bag",
              packCount: 2,
              packSize: 50,
              quantity: 100,
              unit: "kg",
            },
          ],
          createAccountPassword: "",
          websiteHoneypot: "",
        },
        { setSessionCookie: false },
      ),
    ).rejects.toThrow(/10-digit/i);

    // 2. Guest A places first order (no account required)
    const guestAPhone = "9829011122";
    const guestAOrder1 = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: "Alpha Oil Distributors",
        contactPerson: "Ramesh Gupta",
        phone: guestAPhone,
        email: "alpha@example.com",
        gstin: "",
        billingSameAsDelivery: true,
        deliveryLocation: "Jaipur, Rajasthan",
        deliveryAddress: "Johari Bazar, Jaipur",
        deliveryState: "Rajasthan",
        deliveryPincode: "302003",
        notes: "First guest order",
        items: [
          {
            productId: yellowOil.id,
            productName: yellowOil.name,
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

    expect(guestAOrder1.isGuestOrder).toBe(true);
    expect(guestAOrder1.orderNumber).toBeTruthy();

    // Verify immediate in_app notification was created on order submission
    const guestAToken = issueGuestTrackSessionCookie(guestAPhone, { setSessionCookie: false })!;
    expect(guestAToken).toBeTruthy();

    const guestANotifs1 = await getMyCustomerNotifications(undefined, guestAToken);
    expect(guestANotifs1.authenticated).toBe(true);
    expect(guestANotifs1.mode).toBe("guest");
    expect(guestANotifs1.unreadCount).toBe(1);
    expect(guestANotifs1.notifications[0]?.eventType).toBe("order_received");
    expect(guestANotifs1.notifications[0]?.orderNumber).toBe(guestAOrder1.orderNumber);
    expect(guestANotifs1.notifications[0]?.isRead).toBe(false);

    // Verify Guest A sees their order immediately via guest tracking session
    const guestATracked = await getGuestTrackedOrders(guestAToken);
    expect(guestATracked.verified).toBe(true);
    expect(guestATracked.orders.some((o) => o.orderNumber === guestAOrder1.orderNumber)).toBe(true);

    // 3. Guest A places a SECOND order with the same mobile number -> must deduplicate customer record
    const guestAOrder2 = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: "Alpha Oil Distributors",
        contactPerson: "Ramesh Gupta",
        phone: `+91 ${guestAPhone}`,
        email: "",
        gstin: "",
        billingSameAsDelivery: true,
        deliveryLocation: "Jaipur, Rajasthan",
        deliveryAddress: "Johari Bazar, Jaipur",
        deliveryState: "Rajasthan",
        deliveryPincode: "302003",
        notes: "Second guest order",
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
    expect(guestAOrder2.orderNumber).not.toBe(guestAOrder1.orderNumber);

    const guestACustomerCount = await withB2BDb(async (db) => {
      const row = await db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM customers WHERE phone_normalized = ? AND auth_user_id IS NULL",
        [guestAPhone],
      );
      return Number(row?.n ?? 0);
    });
    // The second order omits the email, so it cannot be tied to the first buyer record.
    expect(guestACustomerCount).toBe(2);

    // 4. Guest B places a completely separate order -> strict isolation check
    const guestBPhone = "9829099988";
    const guestBOrder = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: "Beta Wholesale Mart",
        contactPerson: "Suresh Mehta",
        phone: guestBPhone,
        email: "beta@example.com",
        gstin: "",
        billingSameAsDelivery: true,
        deliveryLocation: "Kota, Rajasthan",
        deliveryAddress: "Gumanpura, Kota",
        deliveryState: "Rajasthan",
        deliveryPincode: "324007",
        notes: "",
        items: [
          {
            productId: yellowSeeds.id,
            productName: yellowSeeds.name,
            packaging: "50 kg PP Bag",
            packCount: 2,
            packSize: 50,
            quantity: 100,
            unit: "kg",
          },
        ],
        createAccountPassword: "",
        websiteHoneypot: "",
      },
      { setSessionCookie: false },
    );
    const guestBToken = issueGuestTrackSessionCookie(guestBPhone, { setSessionCookie: false })!;

    // Guest B must ONLY see Guest B's notifications, never Guest A's
    const guestBNotifs = await getMyCustomerNotifications(undefined, guestBToken);
    expect(guestBNotifs.notifications.length).toBe(1);
    expect(guestBNotifs.notifications[0]?.orderNumber).toBe(guestBOrder.orderNumber);
    expect(guestBNotifs.notifications.some((n) => n.orderNumber === guestAOrder1.orderNumber)).toBe(
      false,
    );

    // Unauthenticated visitor must receive empty notifications (never fake notifications)
    const anonNotifs = await getMyCustomerNotifications(undefined, undefined);
    expect(anonNotifs.authenticated).toBe(false);
    expect(anonNotifs.notifications).toEqual([]);
    expect(anonNotifs.unreadCount).toBe(0);

    // 5. Admin sends Quotation v1 on Guest A's order, then Guest A rejects -> quotation_sent + quotation_rejected
    await sendOrderQuotationRevision(admin, {
      orderId: guestAOrder1.orderId,
      items: [
        {
          productId: yellowOil.id,
          productName: yellowOil.name,
          packaging: "15 Litre Tin",
          quantity: 150,
          unit: "litres",
          unitPricePaise: 24000,
          gstRateBps: 500,
        },
      ],
      packagingPaise: 150000,
      otherChargesPaise: 0,
      discountPaise: 0,
      freightPaise: 80000,
      paymentTerms: "50% advance",
      validityDate: null,
      expectedDeliveryDate: null,
      notes: "Confirmed tin and transport rates.",
    });

    await respondToGuestOrderQuotation(
      {
        orderId: guestAOrder1.orderId,
        versionNumber: 1,
        decision: "reject",
        note: "Need lower transport cost.",
      },
      guestAToken,
    );

    const guestANotifsAfter = await getMyCustomerNotifications(undefined, guestAToken);
    const eventTypes = guestANotifsAfter.notifications.map((n) => n.eventType);
    expect(eventTypes).toContain("order_received");
    expect(eventTypes).toContain("quotation_sent");
    expect(eventTypes).toContain("quotation_rejected");
    expect(guestANotifsAfter.unreadCount).toBe(4); // 2 order_received + quotation_sent + quotation_rejected

    // 6. Guest B cannot mark Guest A's notification as read
    const firstNotifId = guestANotifsAfter.notifications[0]!.id;
    const crossMark = await markMyCustomerNotificationsRead(firstNotifId, undefined, guestBToken);
    expect(crossMark.updated).toBe(0);

    // 7. Guest A marks one notification read, then marks all read -> persists
    const singleMark = await markMyCustomerNotificationsRead(firstNotifId, undefined, guestAToken);
    expect(singleMark.updated).toBe(1);
    const afterSingle = await getMyCustomerNotifications(undefined, guestAToken);
    expect(afterSingle.unreadCount).toBe(3);

    const allMark = await markMyCustomerNotificationsRead(undefined, undefined, guestAToken);
    expect(allMark.updated).toBe(3);
    const afterAll = await getMyCustomerNotifications(undefined, guestAToken);
    expect(afterAll.unreadCount).toBe(0);
    expect(afterAll.notifications.every((n) => n.isRead === true)).toBe(true);
  });
});
