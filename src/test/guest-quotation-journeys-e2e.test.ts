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
  saveAdminDispatch,
  updateAdminOrder,
} from "@backend/services/b2b-store.server";
import {
  addMyOrderMessage,
  customerSignUp,
  deleteMyAddress,
  listMyAddresses,
  listMyOrders,
  requestLinkMyGuestOrdersOtp,
  respondMyOrderQuotation,
  saveMyAddress,
  submitPublicBulkOrder,
  updateMyProfile,
  verifyAndLinkMyGuestOrders,
} from "@backend/services/customer-portal.server";
import {
  addGuestOrderMessage,
  addOrderMessage,
  getGuestTrackedOrders,
  getNotificationProviderStatus,
  requestGuestOrderOtp,
  respondToGuestOrderQuotation,
  sendOrderQuotationRevision,
  verifyGuestOrderOtp,
} from "@backend/services/order-workflow.server";
import { buildPackCartItem, upsertCartItem, type CartItem } from "@frontend/services/cart";

const tempDir = mkdtempSync(join(tmpdir(), "prime-fresh-journeys-e2e-"));
const dbPath = join(tempDir, "journeys.sqlite");

beforeAll(() => {
  process.env["PRIME_FRESH_DB_PATH"] = dbPath;
});

afterAll(async () => {
  await closeAllDbConnections();
  delete process.env["PRIME_FRESH_DB_PATH"];
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Prime Fresh Complete B2B Journeys A–E (Guest Checkout, OTP Tracking, Versioned Quotations, Buyer Dashboard & Admin)", () => {
  it("executes Journeys A, B, C, D and E end-to-end with strict security and honest notifications", async () => {
    // Bootstrap Super Admin for Journeys B, C & E
    await bootstrapSuperAdmin({
      fullName: "Puneet Garg",
      email: "owner@primefresh.test",
      phone: "+91 90572 92529",
      password: "OwnerSecurePassword#2026",
    });
    const admin = (
      await signInStaff({
        email: "owner@primefresh.test",
        password: "OwnerSecurePassword#2026",
      })
    ).principal;

    const site = await getPublicSiteData();
    const yellowOil = site.products.find((p) => p.name === "Yellow Mustard Oil")!;
    const groundnutOil = site.products.find((p) => p.name === "Groundnut Oil")!;
    const yellowSeeds = site.products.find((p) => p.name === "Yellow Mustard Seeds")!;
    expect(yellowOil && groundnutOil && yellowSeeds).toBeTruthy();

    // Verify confirmed vendor rates & units
    expect(site.pricingLogistics.productPricing[yellowOil.id]?.ratePerUnitPaise).toBe(24000);
    expect(site.pricingLogistics.productPricing[yellowOil.id]?.rateUnit).toBe("litres");
    expect(site.pricingLogistics.productPricing[yellowOil.id]?.rateUnitConfirmed).toBe(true);
    expect(site.pricingLogistics.productPricing[yellowOil.id]?.minOrderQty).toBe(100);
    expect(site.pricingLogistics.productPricing[yellowSeeds.id]?.ratePerUnitPaise).toBe(10700);
    expect(site.pricingLogistics.productPricing[yellowSeeds.id]?.rateUnit).toBe("kg");
    expect(site.pricingLogistics.productPricing[yellowSeeds.id]?.rateUnitConfirmed).toBe(true);
    expect(site.pricingLogistics.productPricing[yellowSeeds.id]?.minOrderQty).toBeNull();

    // =========================================================================
    // JOURNEY A — Guest Customer: Browse -> Packaging -> Cart -> Guest Checkout
    //             (NO account, NO email required) -> Order Ref -> OTP Tracking
    // =========================================================================
    const guestOrder1 = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: "Jaipur Spice & Oil Traders",
        contactPerson: "Ramesh Agarwal",
        phone: "+91 98290 55511",
        email: "ramesh@jaipurspice.test",
        gstin: "08ABCDE1234F1Z5",
        billingSameAsDelivery: false,
        billingAddress: "Head Office 12, Johari Bazar, Jaipur, Rajasthan 302003",
        deliveryLocation: "Warehouse 9, Sitapura Industrial Area, Jaipur, Rajasthan, PIN 302022",
        deliveryAddress: "Warehouse 9, Sitapura Industrial Area, Jaipur",
        deliveryState: "Rajasthan",
        deliveryPincode: "302022",
        specialInstructions: "Unload between 10 AM and 5 PM",
        notes: "Prefer 15L sealed tins",
        createAccountPassword: "",
        websiteHoneypot: "",
        items: [
          {
            productId: yellowOil.id,
            productName: yellowOil.name,
            categoryFamily: "Oils",
            packaging: "10 tins × 15 litres",
            packCount: 10,
            packSize: 15,
            quantity: 150,
            unit: "litres",
          },
          {
            productId: yellowSeeds.id,
            productName: yellowSeeds.name,
            categoryFamily: "Seeds",
            packaging: "2 bags × 25 kg",
            packCount: 2,
            packSize: 25,
            quantity: 50,
            unit: "kg",
          },
        ],
      },
      { setSessionCookie: false },
    );

    expect(guestOrder1.orderNumber).toMatch(/^PF-ORD-/);
    expect(guestOrder1.status).toBe("Request Received");
    expect(guestOrder1.signedIn).toBe(false);
    expect(guestOrder1.isGuestOrder).toBe(true);
    expect(guestOrder1.billingAddress).toContain("Johari Bazar");

    // Verify notification provider honesty (none configured in test -> skipped_not_configured, NEVER faked as sent)
    const providerStatus = getNotificationProviderStatus();
    expect(providerStatus.whatsapp.configured).toBe(false);
    expect(providerStatus.sms.configured).toBe(false);
    expect(providerStatus.email.configured).toBe(false);

    // Privacy check: wrong phone MUST be rejected when requesting OTP
    await expect(
      requestGuestOrderOtp({
        orderNumber: guestOrder1.orderNumber,
        phone: "+91 99999 00000",
      }),
    ).rejects.toThrow(/could not match/i);

    // Request OTP with matching phone (different formatting: 10 digits without +91)
    const otpReq = await requestGuestOrderOtp({
      orderNumber: guestOrder1.orderNumber,
      phone: "9829055511",
    });
    expect(otpReq.deliveredViaProvider).toBe(false);
    expect(otpReq.devPreviewOtp).toMatch(/^\d{6}$/);

    // Wrong OTP MUST fail
    await expect(
      verifyGuestOrderOtp(
        { orderNumber: guestOrder1.orderNumber, phone: "9829055511", otp: "000000" },
        { setSessionCookie: false },
      ),
    ).rejects.toThrow(/incorrect otp/i);

    // Valid OTP unlocks guest tracking session
    const verifiedTrack = await verifyGuestOrderOtp(
      {
        orderNumber: guestOrder1.orderNumber,
        phone: "9829055511",
        otp: otpReq.devPreviewOtp!,
      },
      { setSessionCookie: false },
    );
    expect(verifiedTrack.verified).toBe(true);
    expect(verifiedTrack.orders).toHaveLength(1);
    expect(verifiedTrack.orders[0]!.orderNumber).toBe(guestOrder1.orderNumber);
    expect(verifiedTrack.orders[0]!.billingAddress).toContain("Johari Bazar");
    expect(verifiedTrack.orders[0]!.deliveryAddress).toContain("Sitapura");

    const guestToken = verifiedTrack.token;

    // Guest can message the mill desk
    const gMsg = await addGuestOrderMessage(
      { orderId: guestOrder1.orderId, body: "Please include FSSAI copy with dispatch." },
      guestToken,
    );
    expect(gMsg.senderRole).toBe("customer");

    // =========================================================================
    // JOURNEY B — Guest Quotation Approval: Admin reviews -> Sends v1 Quotation
    //             -> Guest notified -> Guest accepts v1 -> Order Confirmed
    // =========================================================================
    const adminOrdersBefore = await listAdminOrders();
    const order1Row = adminOrdersBefore.find((o) => o.id === guestOrder1.orderId)!;
    expect(order1Row.is_guest_order).toBe(true);
    expect(order1Row.status).toBe("Request Received");
    expect(order1Row.billing_address).toContain("Johari Bazar");
    // order_received in-app notification is sent while unconfigured external channels are honestly logged as skipped_not_configured
    expect(
      order1Row.notifications.some(
        (n) => n.eventType === "order_received" && n.channel === "in_app" && n.status === "sent",
      ),
    ).toBe(true);
    const externalNotifs = order1Row.notifications.filter((n) => n.channel !== "in_app");
    expect(externalNotifs.length).toBeGreaterThan(0);
    expect(externalNotifs.every((n) => n.status === "skipped_not_configured")).toBe(true);

    // Admin sends formal Quotation v1 with packaging, freight, GST, discount, notes
    const qv1 = await sendOrderQuotationRevision(admin, {
      orderId: guestOrder1.orderId,
      items: [
        {
          id: order1Row.items[0]!.id,
          productId: yellowOil.id,
          productName: yellowOil.name,
          packaging: "10 × 15L Sealed Tin",
          quantity: 150,
          unit: "litres",
          unitPricePaise: 24000, // ₹240/L => ₹36,000
          gstRateBps: 500, // 5%
        },
        {
          id: order1Row.items[1]!.id,
          productId: yellowSeeds.id,
          productName: yellowSeeds.name,
          packaging: "2 × 25kg PP Bag",
          quantity: 50,
          unit: "kg",
          unitPricePaise: 10700, // ₹107/kg => ₹5,350
          gstRateBps: 0, // 0%
        },
      ],
      packagingPaise: 120000, // ₹1,200
      otherChargesPaise: 0,
      discountPaise: 35000, // ₹350
      freightPaise: 150000, // ₹1,500
      paymentTerms: "50% advance, 50% prior to dispatch",
      validityDate: "2026-12-31",
      expectedDeliveryDate: "2026-12-20",
      notes: "Confirmed ex-factory rates plus 15L tin packing and Jaipur transport.",
    });

    expect(qv1.revision.versionNumber).toBe(1);
    expect(qv1.orderStatus).toBe("Awaiting Customer Confirmation");
    expect(qv1.notifications.some((n) => n.eventType === "quotation_sent")).toBe(true);

    // Guest checks tracked order and accepts v1
    const trackedAfterV1 = await getGuestTrackedOrders(guestToken);
    expect(trackedAfterV1.verified).toBe(true);
    expect(trackedAfterV1.orders[0]!.status).toBe("Awaiting Customer Confirmation");
    expect(trackedAfterV1.orders[0]!.revisions).toHaveLength(1);
    expect(trackedAfterV1.orders[0]!.revisions[0]!.versionNumber).toBe(1);

    const acceptV1 = await respondToGuestOrderQuotation(
      {
        orderId: guestOrder1.orderId,
        versionNumber: 1,
        decision: "accept",
        note: "Rates approved, please proceed.",
      },
      guestToken,
    );
    expect(acceptV1.status).toBe("Confirmed");
    expect(acceptV1.revisionStatus).toBe("Accepted");

    const trackedConfirmed = await getGuestTrackedOrders(guestToken);
    expect(trackedConfirmed.orders[0]!.status).toBe("Confirmed");
    expect(trackedConfirmed.orders[0]!.approvedQuotationVersion).toBe(1);
    expect(trackedConfirmed.orders[0]!.customerConfirmedAt).toBeTruthy();

    // =========================================================================
    // JOURNEY C — Revised Quotation: Admin revises -> v1 Superseded & prior
    //             approval cleared -> stale v1 approval REJECTED -> guest
    //             requests changes on v2 -> Admin sends v3 -> guest accepts v3
    // =========================================================================
    const qv2 = await sendOrderQuotationRevision(admin, {
      orderId: guestOrder1.orderId,
      items: [
        {
          id: "",
          productId: yellowOil.id,
          productName: yellowOil.name,
          packaging: "10 × 15L Sealed Tin",
          quantity: 150,
          unit: "litres",
          unitPricePaise: 24500, // revised rate ₹245/L
          gstRateBps: 500,
        },
        {
          id: "",
          productId: yellowSeeds.id,
          productName: yellowSeeds.name,
          packaging: "2 × 25kg PP Bag",
          quantity: 50,
          unit: "kg",
          unitPricePaise: 10700,
          gstRateBps: 0,
        },
      ],
      packagingPaise: 120000,
      otherChargesPaise: 0,
      discountPaise: 0,
      freightPaise: 160000,
      paymentTerms: "50% advance",
      validityDate: "2026-12-31",
      expectedDeliveryDate: "2026-12-22",
      notes: "Revised freight due to highway toll update.",
    });

    expect(qv2.revision.versionNumber).toBe(2);
    expect(qv2.notifications.some((n) => n.eventType === "quotation_revised")).toBe(true);

    // Prior v1 approval MUST have been cleared & status returned to Awaiting Customer Confirmation
    const trackedAfterV2 = await getGuestTrackedOrders(guestToken);
    expect(trackedAfterV2.orders[0]!.status).toBe("Awaiting Customer Confirmation");
    expect(trackedAfterV2.orders[0]!.approvedQuotationVersion).toBeNull();
    expect(trackedAfterV2.orders[0]!.customerConfirmedAt).toBeNull();
    expect(trackedAfterV2.orders[0]!.revisions.map((r) => [r.versionNumber, r.status])).toEqual([
      [2, "Sent"],
      [1, "Superseded"],
    ]);

    // Attempting to accept outdated v1 MUST BE REJECTED!
    await expect(
      respondToGuestOrderQuotation(
        { orderId: guestOrder1.orderId, versionNumber: 1, decision: "accept", note: "" },
        guestToken,
      ),
    ).rejects.toThrow(/outdated.*v2/i);

    // Guest requests changes on v2 -> status becomes Under Review
    const changeReqV2 = await respondToGuestOrderQuotation(
      {
        orderId: guestOrder1.orderId,
        versionNumber: 2,
        decision: "request_changes",
        note: "Please hold oil rate at ₹240/L as earlier agreed.",
      },
      guestToken,
    );
    expect(changeReqV2.status).toBe("Under Review");
    expect(changeReqV2.revisionStatus).toBe("Changes Requested");

    // Admin issues v3 honoring ₹240/L
    const qv3 = await sendOrderQuotationRevision(admin, {
      orderId: guestOrder1.orderId,
      items: [
        {
          id: "",
          productId: yellowOil.id,
          productName: yellowOil.name,
          packaging: "10 × 15L Sealed Tin",
          quantity: 150,
          unit: "litres",
          unitPricePaise: 24000,
          gstRateBps: 500,
        },
        {
          id: "",
          productId: yellowSeeds.id,
          productName: yellowSeeds.name,
          packaging: "2 × 25kg PP Bag",
          quantity: 50,
          unit: "kg",
          unitPricePaise: 10700,
          gstRateBps: 0,
        },
      ],
      packagingPaise: 120000,
      otherChargesPaise: 0,
      discountPaise: 0,
      freightPaise: 150000,
      paymentTerms: "50% advance",
      validityDate: "2026-12-31",
      expectedDeliveryDate: "2026-12-22",
      notes: "Honored ₹240/L oil rate.",
    });
    expect(qv3.revision.versionNumber).toBe(3);

    // Guest accepts latest v3 -> Order Confirmed with approvedQuotationVersion = 3
    const acceptV3 = await respondToGuestOrderQuotation(
      { orderId: guestOrder1.orderId, versionNumber: 3, decision: "accept", note: "Approved!" },
      guestToken,
    );
    expect(acceptV3.status).toBe("Confirmed");

    const trackedFinal = await getGuestTrackedOrders(guestToken);
    expect(trackedFinal.orders[0]!.approvedQuotationVersion).toBe(3);
    expect(trackedFinal.orders[0]!.revisions).toHaveLength(3);

    // =========================================================================
    // JOURNEY D — Registered Buyer (Voluntary): Register -> Link Guest Orders
    //             via OTP -> Manage Profile & Saved Addresses -> Place Order
    //             -> Approve Quote -> Reorder into Cart
    // =========================================================================
    const buyer = await customerSignUp(
      {
        businessName: "Jaipur Spice & Oil Traders Pvt Ltd",
        contactPerson: "Ramesh Agarwal",
        phone: "+91 98290 55511",
        email: "ramesh@jaipurspice.test",
        gstin: "08ABCDE1234F1Z5",
        password: "RameshBuyerPassword#2026",
      },
      { setSessionCookie: false },
    );

    // Before OTP linking, guest order is NOT auto-hijacked into the new account!
    const ordersBeforeLink = await listMyOrders(buyer.token);
    expect(ordersBeforeLink).toHaveLength(0);

    // OTP-verified guest order linking
    const linkOtpReq = await requestLinkMyGuestOrdersOtp(
      { email: "ramesh@jaipurspice.test" },
      buyer.token,
    );
    expect(linkOtpReq.linkableCount).toBe(1);
    expect(linkOtpReq.devPreviewOtp).toMatch(/^\d{6}$/);

    const linkResult = await verifyAndLinkMyGuestOrders(
      { email: "ramesh@jaipurspice.test" },
      linkOtpReq.devPreviewOtp!,
      buyer.token,
    );
    expect(linkResult.linkedOrderCount).toBe(1);
    expect(linkResult.linkedOrderNumbers).toContain(guestOrder1.orderNumber);

    // Manage profile & saved billing/delivery addresses
    const updatedProfile = await updateMyProfile(
      {
        businessName: "Jaipur Spice & Oil Traders LLP",
        contactPerson: "Ramesh K. Agarwal",
        phone: "+91 98290 55511",
        gstin: "08ABCDE1234F1Z5",
      },
      buyer.token,
    );
    expect(updatedProfile.businessName).toBe("Jaipur Spice & Oil Traders LLP");

    const savedBill = await saveMyAddress(
      {
        addressType: "billing",
        line1: "12 Johari Bazar",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        postalCode: "302003",
        country: "India",
        isDefault: true,
      },
      buyer.token,
    );
    const savedShip = await saveMyAddress(
      {
        addressType: "shipping",
        line1: "Plot 9, Sitapura",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        postalCode: "302022",
        country: "India",
        isDefault: true,
      },
      buyer.token,
    );
    expect((await listMyAddresses(buyer.token)).length).toBe(2);
    await deleteMyAddress(savedBill.id, buyer.token);
    expect((await listMyAddresses(buyer.token)).map((a) => a.id)).toEqual([savedShip.id]);

    // Registered buyer places a new order
    const buyerOrder = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: updatedProfile.businessName,
        contactPerson: updatedProfile.contactPerson,
        phone: updatedProfile.phone,
        email: buyer.customer.email,
        gstin: updatedProfile.gstin,
        billingSameAsDelivery: true,
        deliveryLocation: "Plot 9, Sitapura, Jaipur, Rajasthan, PIN 302022",
        deliveryAddress: "Plot 9, Sitapura, Jaipur",
        deliveryState: "Rajasthan",
        deliveryPincode: "302022",
        notes: "Urgent repeat lot",
        createAccountPassword: "",
        websiteHoneypot: "",
        items: [
          {
            productId: groundnutOil.id,
            productName: groundnutOil.name,
            categoryFamily: "Oils",
            packaging: "Bulk (litres)",
            quantity: 200,
            unit: "litres",
          },
        ],
      },
      { explicitToken: buyer.token, setSessionCookie: false },
    );
    expect(buyerOrder.signedIn).toBe(true);
    expect(buyerOrder.isGuestOrder).toBe(false);

    // Registered buyer history now has BOTH the linked guest order and the new order!
    const myOrders = await listMyOrders(buyer.token);
    expect(myOrders).toHaveLength(2);

    // Reorder logic builds clean cart lines from past order
    const registeredOrderRec = myOrders.find((o) => o.id === buyerOrder.orderId)!;
    expect(registeredOrderRec).toBeTruthy();
    let reorderCart: CartItem[] = [];
    for (const item of registeredOrderRec.items) {
      reorderCart = upsertCartItem(
        reorderCart,
        buildPackCartItem({
          productId: item.productId ?? "",
          productName: item.productName,
          categoryFamily: "Oils",
          packagingMode: "bulk",
          baseUnit: "litres",
          directQuantity: item.quantity,
        }),
      );
    }
    expect(reorderCart).toHaveLength(1);
    expect(reorderCart[0]!.totalQuantity).toBe(200);

    // Buyer messaging + quotation approval on registered order
    await addMyOrderMessage(
      { orderId: buyerOrder.orderId, body: "Please share best rate for 200L." },
      buyer.token,
    );
    await addOrderMessage({
      orderId: buyerOrder.orderId,
      body: "Sending v1 quotation shortly.",
      actor: { type: "admin", staff: admin },
    });

    await sendOrderQuotationRevision(admin, {
      orderId: buyerOrder.orderId,
      items: [
        {
          id: "",
          productId: groundnutOil.id,
          productName: groundnutOil.name,
          packaging: "Bulk Tanker",
          quantity: 200,
          unit: "litres",
          unitPricePaise: 23000,
          gstRateBps: 500,
        },
      ],
      packagingPaise: 0,
      otherChargesPaise: 0,
      discountPaise: 0,
      freightPaise: 100000,
      paymentTerms: "Advance",
      validityDate: "2026-12-31",
      expectedDeliveryDate: "2026-12-25",
      notes: "Best ex-factory rate.",
    });

    const buyerAccept = await respondMyOrderQuotation(
      { orderId: buyerOrder.orderId, versionNumber: 1, decision: "accept", note: "Confirmed!" },
      buyer.token,
    );
    expect(buyerAccept.status).toBe("Confirmed");

    // =========================================================================
    // JOURNEY E — Admin: View All Orders -> Update Order Statuses (Processing)
    //             -> Dispatch (In Transit -> Delivered) -> Full Notification Log
    // =========================================================================
    await updateAdminOrder(admin, { id: guestOrder1.orderId, status: "Processing" });
    await saveAdminDispatch(admin, {
      orderId: guestOrder1.orderId,
      warehouse: "Jaipur Main Mill",
      transporterName: "Jaipur Golden Transport",
      vehicleNumber: "RJ14-GC-8842",
      lrNumber: "LR-2026-991",
      dispatchDate: "2026-12-15",
      expectedArrival: "2026-12-17",
      deliveryNotes: "10 tins + 2 bags loaded",
      documentUrl: "",
      status: "In Transit",
    });
    const adminAfterDispatch = (await listAdminOrders()).find((o) => o.id === guestOrder1.orderId)!;
    expect(adminAfterDispatch.status).toBe("Dispatched");

    const dispatchId = adminAfterDispatch.dispatches[0]!.id;
    await saveAdminDispatch(admin, {
      id: dispatchId,
      orderId: guestOrder1.orderId,
      warehouse: "Jaipur Main Mill",
      transporterName: "Jaipur Golden Transport",
      vehicleNumber: "RJ14-GC-8842",
      lrNumber: "LR-2026-991",
      dispatchDate: "2026-12-15",
      expectedArrival: "2026-12-17",
      deliveryNotes: "Delivered & signed",
      documentUrl: "",
      status: "Delivered",
    });

    const adminFinal = (await listAdminOrders()).find((o) => o.id === guestOrder1.orderId)!;
    expect(adminFinal.status).toBe("Delivered");
    expect(adminFinal.revisions).toHaveLength(3);
    expect(adminFinal.messages.length).toBeGreaterThanOrEqual(4);

    // Verify ALL 9 notification lifecycle events were logged across Journeys A–E!
    const loggedEvents = new Set(adminFinal.notifications.map((n) => n.eventType));
    for (const expectedEvent of [
      "order_received",
      "quotation_sent",
      "quotation_revised",
      "quotation_accepted",
      "changes_requested",
      "order_confirmed",
      "processing_started",
      "order_dispatched",
      "order_delivered",
    ] as const) {
      expect(loggedEvents.has(expectedEvent)).toBe(true);
    }
  });
});
