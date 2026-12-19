// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAllDbConnections } from "@backend/config/sqlite-driver.server";
import { withB2BDb } from "@backend/config/database.server";
import { bootstrapSuperAdmin, signInStaff } from "@backend/middlewares/auth.middleware";
import {
  getAdminInventory,
  getPublicSiteData,
  listAdminOrders,
  recordAdminStockMovement,
  saveAdminDispatch,
  saveAdminPackagingVariant,
  updateAdminOrder,
  updateAdminOrderPricing,
} from "@backend/services/b2b-store.server";
import { savePricingLogisticsConfig } from "@backend/services/pricing-logistics.server";
import {
  confirmMyOrder,
  customerSignIn,
  customerSignOut,
  customerSignUp,
  getCurrentCustomer,
  listMyOrders,
  submitPublicBulkOrder,
  syncCustomerCart,
} from "@backend/services/customer-portal.server";

const tempDir = mkdtempSync(join(tmpdir(), "prime-fresh-ordering-e2e-"));
const dbPath = join(tempDir, "test-ordering.sqlite");

beforeAll(() => {
  process.env["PRIME_FRESH_DB_PATH"] = dbPath;
});

afterAll(async () => {
  await closeAllDbConnections();
  delete process.env["PRIME_FRESH_DB_PATH"];
  rmSync(tempDir, { recursive: true, force: true });
});

describe("B2B Bulk Ordering, Customer Privacy & Admin Pricing E2E", () => {
  it("enforces unit safety, prevents duplicates, isolates customer orders, and completes admin pricing -> confirmation -> dispatch flow", async () => {
    await bootstrapSuperAdmin({
      fullName: "Factory Owner",
      email: "owner@primefresh.test",
      phone: "+91 90572 92529",
      password: "OwnerSecurePassword#2026",
    });
    const login = await signInStaff({
      email: "owner@primefresh.test",
      password: "OwnerSecurePassword#2026",
    });
    const admin = login.principal;

    const site = await getPublicSiteData();
    const oil = site.products.find((p) => p.name === "Yellow Mustard Oil")!;
    const blackOil = site.products.find((p) => p.name === "Black Mustard Oil")!;
    const groundnutOil = site.products.find((p) => p.name === "Groundnut Oil")!;
    const whiteSesameOil = site.products.find((p) => p.name === "White Sesame Seed Oil")!;
    const seeds = site.products.find((p) => p.name === "Yellow Mustard Seeds")!;
    const blackSeeds = site.products.find((p) => p.name === "Black Mustard Seeds")!;
    const groundnutSeeds = site.products.find((p) => p.name === "Groundnut Seeds")!;
    const whiteSesameSeeds = site.products.find((p) => p.name === "White Sesame Seeds")!;
    const cake = site.products.find((p) => p.name === "Yellow Mustard Cake")!;
    const blackCake = site.products.find((p) => p.name === "Black Mustard Cake")!;
    expect(
      oil &&
        blackOil &&
        groundnutOil &&
        whiteSesameOil &&
        seeds &&
        blackSeeds &&
        groundnutSeeds &&
        whiteSesameSeeds &&
        cake &&
        blackCake,
    ).toBeTruthy();

    // Verify confirmed vendor base rates seeded with confirmed units (per litre / per kg), fixed 5% GST (500 bps), 100L MOQ for oils & null MOQ for seeds/cakes
    expect(site.pricingLogistics.productPricing[oil.id]?.ratePerUnitPaise).toBe(24000);
    expect(site.pricingLogistics.productPricing[oil.id]?.rateUnit).toBe("litres");
    expect(site.pricingLogistics.productPricing[oil.id]?.rateUnitConfirmed).toBe(true);
    expect(site.pricingLogistics.productPricing[oil.id]?.gstRateBps).toBe(500);
    expect(site.pricingLogistics.productPricing[oil.id]?.minOrderQty).toBe(100);
    expect(site.pricingLogistics.productPricing[blackOil.id]?.ratePerUnitPaise).toBe(21000);
    expect(site.pricingLogistics.productPricing[groundnutOil.id]?.ratePerUnitPaise).toBe(23000);
    expect(site.pricingLogistics.productPricing[whiteSesameOil.id]?.ratePerUnitPaise).toBe(35500);
    expect(site.pricingLogistics.productPricing[seeds.id]?.ratePerUnitPaise).toBe(10700);
    expect(site.pricingLogistics.productPricing[seeds.id]?.rateUnit).toBe("kg");
    expect(site.pricingLogistics.productPricing[seeds.id]?.rateUnitConfirmed).toBe(true);
    expect(site.pricingLogistics.productPricing[seeds.id]?.minOrderQty).toBeNull();
    expect(site.pricingLogistics.productPricing[blackSeeds.id]?.ratePerUnitPaise).toBe(9600);
    expect(site.pricingLogistics.productPricing[groundnutSeeds.id]?.ratePerUnitPaise).toBe(11500);
    expect(site.pricingLogistics.productPricing[whiteSesameSeeds.id]?.ratePerUnitPaise).toBe(17000);
    expect(site.pricingLogistics.productPricing[cake.id]?.ratePerUnitPaise).toBe(3700);
    expect(site.pricingLogistics.productPricing[cake.id]?.rateUnit).toBe("kg");
    expect(site.pricingLogistics.productPricing[blackCake.id]?.ratePerUnitPaise).toBe(4000);
    expect(site.pricingLogistics.productPricing[blackCake.id]?.rateUnit).toBe("kg");

    // 1. Customer A and Customer B create separate verified buyer accounts
    const custA = await customerSignUp(
      {
        businessName: "Alpha Oil Distributors",
        contactPerson: "Amit Jain",
        phone: "+91 98290 11111",
        email: "amit@alpha.test",
        gstin: "08AAAAA1111A1Z1",
        password: "AlphaPassword#2026",
      },
      { setSessionCookie: false },
    );
    const custB = await customerSignUp(
      {
        businessName: "Beta Feed Mills",
        contactPerson: "Bhavna Singh",
        phone: "+91 98290 22222",
        email: "bhavna@beta.test",
        gstin: "",
        password: "BetaPassword#2026",
      },
      { setSessionCookie: false },
    );

    // 2. Cart persistence sync for Customer A
    await syncCustomerCart([{ lineKey: "k1", productName: oil.name }], custA.token);
    const reloadedA = await getCurrentCustomer(custA.token);
    expect(reloadedA?.cartJson).toHaveLength(1);

    // 3. Reject incompatible units on server (Oil with kg, Seeds with litres)
    await expect(
      submitPublicBulkOrder(
        {
          requestId: crypto.randomUUID(),
          businessName: "Alpha Oil Distributors",
          contactPerson: "Amit Jain",
          phone: "+91 98290 11111",
          email: "amit@alpha.test",
          gstin: "",
          deliveryLocation: "Jaipur, Rajasthan",
          notes: "",
          createAccountPassword: "",
          websiteHoneypot: "",
          items: [
            {
              productId: oil.id,
              productName: oil.name,
              packaging: "Bulk",
              packagingVariantId: "",
              quantity: 100,
              unit: "kg",
            },
          ],
        },
        { explicitToken: custA.token, setSessionCookie: false },
      ),
    ).rejects.toThrow(/Incompatible unit/);

    await expect(
      submitPublicBulkOrder(
        {
          requestId: crypto.randomUUID(),
          businessName: "Alpha Oil Distributors",
          contactPerson: "Amit Jain",
          phone: "+91 98290 11111",
          email: "amit@alpha.test",
          gstin: "",
          deliveryLocation: "Jaipur, Rajasthan",
          notes: "",
          createAccountPassword: "",
          websiteHoneypot: "",
          items: [
            {
              productId: seeds.id,
              productName: seeds.name,
              packaging: "Bulk",
              packagingVariantId: "",
              quantity: 100,
              unit: "litres",
            },
          ],
        },
        { explicitToken: custA.token, setSessionCookie: false },
      ),
    ).rejects.toThrow(/Incompatible unit/);

    // 4. Customer A submits a multi-category bulk order (Oils + Seeds + Cakes)
    const reqIdA = crypto.randomUUID();
    const orderA = await submitPublicBulkOrder(
      {
        requestId: reqIdA,
        businessName: "Alpha Oil Distributors",
        contactPerson: "Amit Jain",
        phone: "+91 98290 11111",
        email: "amit@alpha.test",
        gstin: "08AAAAA1111A1Z1",
        deliveryLocation: "VKI Area, Jaipur, Rajasthan",
        notes: "Need dispatch within 5 working days.",
        createAccountPassword: "",
        websiteHoneypot: "",
        items: [
          {
            productId: oil.id,
            productName: oil.name,
            packaging: "10 tins × 15 litres",
            packagingVariantId: "",
            packCount: 10,
            packSize: 15,
            quantity: 150,
            unit: "litres",
          },
          {
            productId: seeds.id,
            productName: seeds.name,
            packaging: "20 bags × 50 kg",
            packagingVariantId: "",
            packCount: 20,
            packSize: 50,
            quantity: 1000,
            unit: "kg",
          },
          {
            productId: cake.id,
            productName: cake.name,
            packaging: "Bulk (kg)",
            packagingVariantId: "",
            quantity: 500,
            unit: "kg",
          },
        ],
      },
      { explicitToken: custA.token, setSessionCookie: false },
    );
    expect(orderA.orderNumber).toMatch(/^PF-ORD-\d{4}-\d{4}$/);
    expect(orderA.status).toBe("Request Received");
    expect(orderA.duplicate).toBe(false);

    // Duplicate retry returns same order ID without creating a second order
    const orderADup = await submitPublicBulkOrder(
      {
        requestId: reqIdA,
        businessName: "Alpha Oil Distributors",
        contactPerson: "Amit Jain",
        phone: "+91 98290 11111",
        email: "amit@alpha.test",
        gstin: "08AAAAA1111A1Z1",
        deliveryLocation: "VKI Area, Jaipur, Rajasthan",
        notes: "",
        createAccountPassword: "",
        websiteHoneypot: "",
        items: [
          {
            productId: seeds.id,
            productName: seeds.name,
            packaging: "20 bags × 50 kg",
            packagingVariantId: "",
            packCount: 20,
            packSize: 50,
            quantity: 1000,
            unit: "kg",
          },
        ],
      },
      { explicitToken: custA.token, setSessionCookie: false },
    );
    expect(orderADup.duplicate).toBe(true);
    expect(orderADup.orderId).toBe(orderA.orderId);

    // Customer B submits their own separate order
    const orderB = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: "Beta Feed Mills",
        contactPerson: "Bhavna Singh",
        phone: "+91 98290 22222",
        email: "bhavna@beta.test",
        gstin: "",
        deliveryLocation: "Alwar, Rajasthan",
        notes: "",
        createAccountPassword: "",
        websiteHoneypot: "",
        items: [
          {
            productId: cake.id,
            productName: cake.name,
            packaging: "10 bags × 50 kg",
            packagingVariantId: "",
            packCount: 10,
            packSize: 50,
            quantity: 500,
            unit: "kg",
          },
        ],
      },
      { explicitToken: custB.token, setSessionCookie: false },
    );

    // 5. Strict Customer Data Privacy Verification
    await expect(listMyOrders()).rejects.toThrow("Please sign in");

    const ordersOfA = await listMyOrders(custA.token);
    expect(ordersOfA).toHaveLength(1);
    expect(ordersOfA[0]!.orderNumber).toBe(orderA.orderNumber);
    expect(ordersOfA[0]!.pricingConfirmed).toBe(false);
    expect(ordersOfA[0]!.items).toHaveLength(3);
    expect(ordersOfA[0]!.items.find((i) => i.productName === seeds.name)?.quantity).toBe(1000);

    const ordersOfB = await listMyOrders(custB.token);
    expect(ordersOfB).toHaveLength(1);
    expect(ordersOfB[0]!.orderNumber).toBe(orderB.orderNumber);
    expect(ordersOfB.some((o) => o.id === orderA.orderId)).toBe(false);

    // 6. Admin views incoming orders, sets commercial pricing, moves to Awaiting Customer Confirmation
    const adminOrders = await listAdminOrders();
    const adminOrderA = adminOrders.find((o) => o.id === orderA.orderId)!;
    expect(adminOrderA).toBeDefined();
    expect(adminOrderA.source).toBe("Website Bulk Order");
    expect(adminOrderA.customer_email).toBe("amit@alpha.test");
    expect(adminOrderA.pricing_confirmed).toBe(false);

    const oilItem = adminOrderA.items.find((i) => i.product_name === oil.name)!;
    const seedsItem = adminOrderA.items.find((i) => i.product_name === seeds.name)!;
    const cakeItem = adminOrderA.items.find((i) => i.product_name === cake.name)!;

    const priced = await updateAdminOrderPricing(admin, {
      orderId: orderA.orderId,
      items: [
        { id: oilItem.id, unitPricePaise: 16000, gstRateBps: 500 }, // 150 * ₹160 = ₹24,000 + 5%
        { id: seedsItem.id, unitPricePaise: 7500, gstRateBps: 500 }, // 1000 * ₹75 = ₹75,000 + 5%
        { id: cakeItem.id, unitPricePaise: 3200, gstRateBps: 0 }, // 500 * ₹32 = ₹16,000 + 0%
      ],
      discountPaise: 0,
      freightPaise: 300000, // ₹3,000 freight
      expectedDeliveryDate: "2026-12-20",
      notes: "Ex-Jaipur rates confirmed.",
      status: "Awaiting Customer Confirmation",
    });
    // Subtotal: 24,000 + 75,000 + 16,000 = 115,000; Tax: 1,200 + 3,750 = 4,950; Freight: 3,000 => ₹1,22,950
    expect(priced.totalPaise).toBe(12295000);

    // Customer B CANNOT confirm Customer A's order!
    await expect(confirmMyOrder(orderA.orderId, custB.token)).rejects.toThrow("Order not found");

    // Customer A sees confirmed pricing and confirms order
    const ordersOfAPriced = await listMyOrders(custA.token);
    expect(ordersOfAPriced[0]!.pricingConfirmed).toBe(true);
    expect(ordersOfAPriced[0]!.totalPaise).toBe(12295000);
    expect(ordersOfAPriced[0]!.status).toBe("Awaiting Customer Confirmation");

    await confirmMyOrder(orderA.orderId, custA.token);

    // Admin sees Confirmed + customer_confirmed_at, updates delivery & dispatch
    const adminAfterConfirm = (await listAdminOrders()).find((o) => o.id === orderA.orderId)!;
    expect(adminAfterConfirm.status).toBe("Confirmed");
    expect(adminAfterConfirm.customer_confirmed_at).toBeTruthy();

    // Seed available oil stock before dispatch to verify single-deduction without double-counting
    await recordAdminStockMovement(admin, {
      warehouse: "Jaipur Main Mill",
      productId: oil.id,
      productName: oil.name,
      itemType: "product",
      unit: "litres",
      quantityDelta: 500,
      movementType: "receipt",
      reorderLevel: 100,
      reference: "INIT-OIL",
      notes: "Available oil stock",
    });

    await updateAdminOrder(admin, { id: orderA.orderId, status: "Processing" });
    const dsp = await saveAdminDispatch(admin, {
      orderId: orderA.orderId,
      warehouse: "Jaipur Main Mill",
      transporterName: "Rajasthan Freight",
      vehicleNumber: "RJ14AB1234",
      lrNumber: "LR-7741",
      dispatchDate: "2026-12-16",
      deliveryNotes: "Sealed lots dispatched",
      documentUrl: "",
      status: "In Transit",
    });
    expect(dsp.stockDeductedCount).toBe(1);

    // Oil stock should now be 500 - 150 = 350 litres
    const invAfterDispatch = await getAdminInventory();
    const oilStock1 = invAfterDispatch.items.find(
      (i) => i.product_name === oil.name && i.unit === "litres",
    );
    expect(oilStock1?.quantity).toBe(350);

    // Updating the same dispatch to Delivered MUST NOT deduct stock a second time!
    const dspDelivered = await saveAdminDispatch(admin, {
      id: dsp.id,
      orderId: orderA.orderId,
      warehouse: "Jaipur Main Mill",
      transporterName: "Rajasthan Freight",
      vehicleNumber: "RJ14AB1234",
      lrNumber: "LR-7741",
      dispatchDate: "2026-12-16",
      deliveryNotes: "Delivered & signed",
      documentUrl: "",
      status: "Delivered",
    });
    expect(dspDelivered.stockDeductedCount).toBe(0);
    const invAfterDeliver = await getAdminInventory();
    const oilStock2 = invAfterDeliver.items.find(
      (i) => i.product_name === oil.name && i.unit === "litres",
    );
    expect(oilStock2?.quantity).toBe(350);

    const ordersOfADispatched = await listMyOrders(custA.token);
    expect(ordersOfADispatched[0]!.status).toBe("Delivered");
    expect(ordersOfADispatched[0]!.dispatches).toHaveLength(1);
    expect(ordersOfADispatched[0]!.dispatches[0]!.lrNumber).toBe("LR-7741");

    // Customer sign-out revokes session; re-sign-in works cleanly
    await customerSignOut(custA.token);
    expect(await getCurrentCustomer(custA.token)).toBeNull();

    const relogin = await customerSignIn(
      { email: "amit@alpha.test", password: "AlphaPassword#2026" },
      { setSessionCookie: false },
    );
    expect(relogin.customer.businessName).toBe("Alpha Oil Distributors");
    expect(await listMyOrders(relogin.token)).toHaveLength(1);

    // 5. Dynamic Pricing, Packaging Charges, Zone Transport, MOQ & Stock-Aware Delivery Timeline E2E
    const packTin = await saveAdminPackagingVariant(admin, {
      productId: oil.id,
      name: "15 Litre Tin",
      packSize: "15",
      unit: "litres",
      material: "Tinplate",
      notes: "",
      isActive: true,
    });

    const packagingOrder = {
      requestId: crypto.randomUUID(),
      businessName: "Alpha Oil Distributors",
      contactPerson: "Amit Jain",
      phone: "9829011111",
      email: "amit@alpha.test",
      gstin: "",
      deliveryLocation: "Jaipur, Rajasthan",
      notes: "",
      createAccountPassword: "",
      websiteHoneypot: "",
      items: [
        {
          productId: oil.id,
          productName: oil.name,
          packaging: "10 tins × 15 litres",
          packagingVariantId: packTin.id,
          packCount: 10,
          packSize: 15,
          quantity: 150,
          unit: "litres" as const,
        },
      ],
    };
    const options = { explicitToken: relogin.token, setSessionCookie: false };
    await expect(
      submitPublicBulkOrder(
        {
          ...packagingOrder,
          items: [{ ...packagingOrder.items[0]!, productId: seeds.id, productName: seeds.name }],
        },
        options,
      ),
    ).rejects.toThrow(/packaging.*unavailable/i);
    await expect(
      submitPublicBulkOrder(
        {
          ...packagingOrder,
          items: [{ ...packagingOrder.items[0]!, packSize: 20, quantity: 200 }],
        },
        options,
      ),
    ).rejects.toThrow(/packaging size.*changed/i);
    await expect(
      submitPublicBulkOrder(
        {
          ...packagingOrder,
          items: [{ ...packagingOrder.items[0]!, quantity: 999 }],
        },
        options,
      ),
    ).rejects.toThrow(/quantity.*does not match/i);

    await syncCustomerCart([{ lineKey: "kept", productName: oil.name }], relogin.token);
    await withB2BDb((db) =>
      db.run(
        "CREATE TRIGGER test_order_item_failure BEFORE INSERT ON order_items BEGIN SELECT RAISE(ABORT, 'simulated order item failure'); END",
      ),
    );
    try {
      await expect(submitPublicBulkOrder(packagingOrder, options)).rejects.toThrow(
        /simulated order item failure/,
      );
      expect((await getCurrentCustomer(relogin.token))?.cartJson).toEqual([
        { lineKey: "kept", productName: oil.name },
      ]);
    } finally {
      await withB2BDb((db) => db.run("DROP TRIGGER test_order_item_failure"));
    }

    await savePricingLogisticsConfig(admin, {
      defaultDeliveryDays: 7,
      defaultDeliveryNote: "Within 7 days",
      defaultGstRateBps: 500,
      productPricing: {
        [oil.id]: {
          ratePerUnitPaise: 20000, // ₹200 / litre
          rateUnit: "litres",
          rateUnitConfirmed: true,
          gstRateBps: 500, // 5%
          minOrderQty: 100, // min 100 litres
          availability: "available",
          deliveryDaysOverride: null,
          restrictedStates: ["Ladakh"],
          packagingChargesPaise: {
            [packTin.id]: 10000, // ₹100 / tin
          },
        },
      },
      deliveryZones: [
        {
          id: "zone-jaipur",
          name: "Jaipur Local",
          states: ["Rajasthan"],
          pincodePrefixes: ["302"],
          pricingMode: "per_unit",
          baseChargePaise: 0,
          ratePerUnitPaise: 200, // ₹2 / litre
          ratePerPackPaise: 0,
          freeDeliveryThresholdPaise: null,
          estimatedDays: 3,
          isServiceable: true,
          isActive: true,
        },
      ],
      otherCharges: [
        {
          id: "chg-load",
          label: "Loading Charge",
          mode: "flat",
          amountPaise: 50000, // ₹500
          enabled: true,
        },
      ],
      pricingChangeLog: [],
    });

    // Public site immediately reflects updated admin pricing config AND records pricing change history
    const liveSite = await getPublicSiteData();
    expect(liveSite.pricingLogistics.productPricing[oil.id]?.ratePerUnitPaise).toBe(20000);
    expect(liveSite.pricingLogistics.pricingChangeLog.length).toBeGreaterThanOrEqual(1);

    // Reject below MOQ (2 tins × 15L = 30L < 100L MOQ) with exact vendor message
    await expect(
      submitPublicBulkOrder(
        {
          requestId: crypto.randomUUID(),
          businessName: "Alpha Oil Distributors",
          contactPerson: "Amit Jain",
          phone: "+91 98290 11111",
          email: "amit@alpha.test",
          gstin: "",
          deliveryLocation: "Jaipur, Rajasthan",
          deliveryState: "Rajasthan",
          deliveryPincode: "302013",
          notes: "",
          createAccountPassword: "",
          websiteHoneypot: "",
          items: [
            {
              productId: oil.id,
              productName: oil.name,
              packaging: "2 × 15 Litre Tin",
              packagingVariantId: packTin.id,
              packCount: 2,
              packSize: 15,
              quantity: 30,
              unit: "litres",
            },
          ],
        },
        { explicitToken: relogin.token, setSessionCookie: false },
      ),
    ).rejects.toThrow("Minimum order quantity for edible oils is 100 litres.");

    // Reject restricted state (Ladakh)
    await expect(
      submitPublicBulkOrder(
        {
          requestId: crypto.randomUUID(),
          businessName: "Alpha Oil Distributors",
          contactPerson: "Amit Jain",
          phone: "+91 98290 11111",
          email: "amit@alpha.test",
          gstin: "",
          deliveryLocation: "Leh, Ladakh",
          deliveryState: "Ladakh",
          deliveryPincode: "194101",
          notes: "",
          createAccountPassword: "",
          websiteHoneypot: "",
          items: [
            {
              productId: oil.id,
              productName: oil.name,
              packaging: "10 × 15 Litre Tin",
              packagingVariantId: packTin.id,
              packCount: 10,
              packSize: 15,
              quantity: 150,
              unit: "litres",
            },
          ],
        },
        { explicitToken: relogin.token, setSessionCookie: false },
      ),
    ).rejects.toThrow(/restricted for delivery/i);

    // Valid order: 10 × 15L Tin = 150 litres ->
    // Oil: ₹30,000 (3,000,000p) + Pack: ₹1,000 (100,000p) + Loading: ₹500 (50,000p) + Transport: ₹300 (30,000p) + GST 5% on ₹31,000 = ₹1,550 (155,000p)
    // Grand Total = ₹33,350 (3,335,000 paise), Delivery: Within 3 days (stock 350L >= 150L)
    const pricedOrder = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: "Alpha Oil Distributors",
        contactPerson: "Amit Jain",
        phone: "+91 98290 11111",
        email: "amit@alpha.test",
        gstin: "08AAAAA1111A1Z1",
        deliveryLocation: "VKI Area, Jaipur",
        deliveryAddress: "Plot 12, VKI Area, Jaipur",
        deliveryState: "Rajasthan",
        deliveryPincode: "302013",
        specialInstructions: "Deliver before 5 PM",
        notes: "",
        createAccountPassword: "",
        websiteHoneypot: "",
        items: [
          {
            productId: oil.id,
            productName: oil.name,
            packaging: "10 × 15 Litre Tin",
            packagingVariantId: packTin.id,
            packCount: 10,
            packSize: 15,
            quantity: 150,
            unit: "litres",
          },
        ],
      },
      { explicitToken: relogin.token, setSessionCookie: false },
    );

    expect(pricedOrder.pricingEstimate?.totalOilAndGoodsPaise).toBe(3000000);
    expect(pricedOrder.pricingEstimate?.totalPackagingPaise).toBe(100000);
    expect(pricedOrder.pricingEstimate?.transportChargePaise).toBe(30000);
    expect(pricedOrder.pricingEstimate?.totalOtherChargesPaise).toBe(50000);
    expect(pricedOrder.pricingEstimate?.totalGstPaise).toBe(155000);
    expect(pricedOrder.pricingEstimate?.estimatedGrandTotalPaise).toBe(3335000);
    expect(pricedOrder.deliveryTimeline?.canPromiseWindow).toBe(true);
    expect(pricedOrder.deliveryTimeline?.label).toBe("Within 3 days");

    // Verify order saved in DB with authoritative server-calculated totals & expected_delivery_date
    const savedPriced = (await listAdminOrders()).find((o) => o.id === pricedOrder.orderId)!;
    expect(savedPriced.total_paise).toBe(3335000);
    expect(savedPriced.freight_paise).toBe(30000);
    expect(savedPriced.tax_paise).toBe(155000);
    expect(savedPriced.expected_delivery_date).toBeTruthy();

    // Order exceeding ready stock (500L > 350L available) MUST NOT promise 3-day/7-day window!
    const largeOrder = await submitPublicBulkOrder(
      {
        requestId: crypto.randomUUID(),
        businessName: "Alpha Oil Distributors",
        contactPerson: "Amit Jain",
        phone: "+91 98290 11111",
        email: "amit@alpha.test",
        gstin: "",
        deliveryLocation: "VKI Area, Jaipur",
        deliveryState: "Rajasthan",
        deliveryPincode: "302013",
        notes: "",
        createAccountPassword: "",
        websiteHoneypot: "",
        items: [
          {
            productId: oil.id,
            productName: oil.name,
            packaging: "40 × 15 Litre Tin",
            packagingVariantId: packTin.id,
            packCount: 40,
            packSize: 15,
            quantity: 600,
            unit: "litres",
          },
        ],
      },
      { explicitToken: relogin.token, setSessionCookie: false },
    );
    expect(largeOrder.deliveryTimeline?.canPromiseWindow).toBe(false);
    expect(largeOrder.deliveryTimeline?.hasStockConstraint).toBe(true);
    expect(largeOrder.deliveryTimeline?.label).toBe("Delivery timeline to be confirmed");
  });
});
